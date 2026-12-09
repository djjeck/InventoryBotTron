/**
 * The adventure's cooldown in a group, paired by order (since 0.11.3, issue #3): its "Troppo
 * presto, devi riposare ancora per …" names nobody (docs/bot-protocol.md §6.3), so the pairing by
 * name (`pairing.ts`) cannot say whose it is. Pure logic only, but for what the plugin hands it.
 *
 * The bot answers `/avventura` in the order the commands came, and fast, as a measurement of group
 * exports showed (the issue, "Measurement"): so a queue per group chat keeps every player's
 * `/avventura` the bot may answer (bare, or addressed to it; not one addressed to another bot),
 * with its sender and its time; the owner's from their own messages and from the sends a player
 * tells the parser (`actions.sent`), the others' from the group's messages. A cooldown takes the
 * oldest entry of a known player sent at most `COOLDOWN_WITHIN_MS` before it: the owner's, it
 * answers their send; another's, none of the owner's; none qualifying, it pairs with nothing.
 *
 * - **Known players.** A command that never gets an answer is the risk (other bots share
 *   `/avventura`; some players are banned or not registered), so a sender counts only once the bot
 *   has answered them by name in that chat (a drop, the lucky adventure, an addressed reply). A
 *   known player's `/avventura` that draws no answer, by name or by a cooldown, within the answer
 *   window stops them counting until the bot names them again.
 * - **A drop** (or the lucky adventure) names its player: it takes that player's oldest entry.
 * - **Decided once.** Each cooldown is decided as it is heard, and the decision kept, so that the
 *   parser's pairing gives the same answer each time the shell offers it the message (it holds one
 *   that answers no send up to two seconds for a send told late, MegaBotTron1999's D248). A
 *   cooldown that found nothing is held as long: the owner's send told then, sent before it, takes
 *   it as if it had come first.
 * - **Bounded:** each chat keeps at most `MAX_QUEUED` entries, none older than the answer window,
 *   and `MAX_KNOWN` known players; at most `MAX_DECIDED` decisions and `MAX_HELD` held cooldowns.
 */
import { ANSWER_WINDOW_MS, HOLD_MS } from '@megabottron1999/turns/turn-parser.ts';

/**
 * How long after a command, at most, its cooldown comes: 99.6% of cooldowns came within 2 s of
 * their command in the group exports measured (issue #3).
 */
export const COOLDOWN_WITHIN_MS = 5_000;
/** How many commands each chat keeps waiting, the oldest dropped first. */
export const MAX_QUEUED = 100;
/** How many known players each chat keeps, the least recently named dropped first. */
export const MAX_KNOWN = 1_000;
/** How many cooldowns' decisions are kept, for the shell to offer their messages again. */
export const MAX_DECIDED = 100;
/** How many cooldowns that found no command are held, for the owner's send told late. */
export const MAX_HELD = 20;

/** An `/avventura` heard or told, waiting for its answer. */
export interface Asked {
  /** Its sender, by username without `@`, lowercased; `''` when not known. */
  player: string;
  /** The owner's: from their own message, or a send a player told. */
  owner: boolean;
  /** When it was sent (ms). */
  t: number;
  /** The network's id of its message, if known. */
  id?: string | undefined;
}

/** A cooldown that found no command, held for the owner's send told late. */
interface Held {
  chat: string;
  key: string;
  time: number;
}

/** One group chat's commands waiting, oldest first, and the players the bot named there. */
interface Chat {
  asked: Asked[];
  /** Each known player, by lowercased username, and when the bot last named them. */
  known: Map<string, number>;
}

/**
 * Whether a command sent at `t` may draw a cooldown at `time`: at most `COOLDOWN_WITHIN_MS` before
 * it, and not after it; a message's date is its whole second, so a cooldown in the second of its
 * command is dated before it (as MegaBotTron1999's player reads its answers).
 */
export function mayDraw(t: number, time: number): boolean {
  return time >= Math.floor(t / 1000) * 1000 && time - t <= COOLDOWN_WITHIN_MS;
}

export class AdventureQueue {
  private readonly chats = new Map<string, Chat>();
  /** Each cooldown decided, by its key: the owner's send's time it answers, or null for none. */
  private readonly decided = new Map<string, number | null>();
  private held: Held[] = [];

  private chat(chat: string): Chat {
    let c = this.chats.get(chat);
    if (c === undefined) {
      c = { asked: [], known: new Map() };
      this.chats.set(chat, c);
    }
    return c;
  }

  /**
   * Drops `chat`'s commands older than the answer window at `now`: a known player's that drew no
   * answer stops them counting, unless the bot named them since; and the held cooldowns past their
   * hold.
   */
  private prune(chat: string, now: number): Chat {
    const c = this.chat(chat);
    c.asked = c.asked.filter((a) => {
      if (now - a.t <= ANSWER_WINDOW_MS) return true;
      const named = c.known.get(a.player);
      if (named !== undefined && named < a.t) c.known.delete(a.player);
      return false;
    });
    this.held = this.held.filter((h) => h.chat !== chat || now - h.time <= HOLD_MS);
    return c;
  }

  /** Whether the bot has named `player` in `c`, so that their commands count. */
  private static knows(c: Chat, player: string): boolean {
    return player !== '' && c.known.has(player);
  }

  /**
   * Keeps `key`'s decision, the oldest dropped past the bound. Two cooldowns of a chat alike, in the
   * same second, share a key: the owner's send one of them answers is kept over another's.
   */
  private decide(key: string, t: number | null): void {
    if (t === null && typeof this.decided.get(key) === 'number') return;
    this.decided.delete(key);
    this.decided.set(key, t);
    if (this.decided.size > MAX_DECIDED)
      this.decided.delete(this.decided.keys().next().value as string);
  }

  /**
   * An `/avventura` in `chat`, the owner's or another player's, once (the same message told again,
   * by its id, is not a second command). The owner's, sent before a cooldown that found nothing
   * and is still held, is that cooldown's command: it takes it, and waits no more.
   */
  asked(chat: string, a: Asked): void {
    const c = this.prune(chat, a.t);
    if (a.id !== undefined && c.asked.some((x) => x.id === a.id)) return;
    if (a.owner && AdventureQueue.knows(c, a.player)) {
      const h = this.held.find((x) => x.chat === chat && mayDraw(a.t, x.time));
      if (h !== undefined) {
        this.held = this.held.filter((x) => x !== h);
        this.decide(h.key, a.t);
        return;
      }
    }
    // In the order they were sent: a send told late goes before the commands heard since.
    const at = c.asked.findIndex((x) => x.t > a.t);
    if (at < 0) c.asked.push({ ...a });
    else c.asked.splice(at, 0, { ...a });
    if (c.asked.length > MAX_QUEUED) c.asked.shift();
  }

  /**
   * A message of the bot's in `chat` that names `player` (lowercased) at `time`: they count from
   * now; a drop (`drop`) answers their oldest command.
   */
  named(chat: string, player: string, time: number, drop: boolean): void {
    const c = this.prune(chat, time);
    c.known.delete(player);
    c.known.set(player, time);
    if (c.known.size > MAX_KNOWN) c.known.delete(c.known.keys().next().value as string);
    if (!drop) return;
    const i = c.asked.findIndex((a) => a.player === player);
    if (i >= 0) c.asked.splice(i, 1);
  }

  /**
   * The adventure's cooldown in `chat` at `time`, `key` its message's: it takes the oldest command
   * of a known player that may have drawn it, and is decided so; none qualifying, it is held for
   * the owner's send told late.
   */
  cooldown(chat: string, time: number, key: string): void {
    const c = this.prune(chat, time);
    const i = c.asked.findIndex((a) => AdventureQueue.knows(c, a.player) && mayDraw(a.t, time));
    if (i < 0) {
      this.held.push({ chat, key, time });
      if (this.held.length > MAX_HELD) this.held.shift();
      return;
    }
    const [a] = c.asked.splice(i, 1) as [Asked];
    this.decide(key, a.owner ? a.t : null);
  }

  /** The time of the owner's send the cooldown `key` answers, as decided; none for another's. */
  pairedTo(key: string): number | undefined {
    return this.decided.get(key) ?? undefined;
  }

  /** `chat`'s commands waiting, oldest first (for tests and the log). */
  waiting(chat: string): readonly Asked[] {
    return this.chats.get(chat)?.asked ?? [];
  }
}
