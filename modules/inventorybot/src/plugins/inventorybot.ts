/**
 * The `inventorybot` parser plugin: InventoryBot's answers to the owner's turns, on the base of
 * MegaBotTron1999's `@megabottron1999/turns/turn-parser.ts` (its docs/bot-os-api.md §5), read by
 * `src/read.ts` with the grammar.
 *
 * - A drop or the lucky adventure addressed to the owner, in either chat: a gain, then its 15
 *   minutes' rest. The bot does not reply to the command, so it names the player.
 * - Its cooldown names nobody: read in the private chat, with its wait, and in a group when it
 *   answers the owner's send (since 0.11.3).
 * - In private, the first message after a turn that is neither: claimed and unread (drift).
 * - Which of the owner's sends a message answers (`src/pairing.ts`, MegaBotTron1999's D248, since
 *   0.11.1): in private, the first message after the last; in a group, one that names the owner
 *   answers the oldest unanswered send of a command it answers, the turn for a drop; the
 *   adventure's cooldown, the owner's send the adventure's queue paired it with
 *   (`src/adventure-queue.ts`, since 0.11.3: every player's `/avventura` there, in order, which
 *   the plugin hears before the turn parser, the player's sends told through `actions.sent` too).
 *   The turn parser holds a message that answers none a moment, for a send told late, before
 *   reading it: what a message teaches, the owner's guesses it resolves and its own drop's guess
 *   are still learned, told and kept as it is heard; only its turn is published when the parser
 *   reads it.
 *
 * - In a group, a reply of a kind it knows that answers the owner's send (a fixed reply naming
 *   them: the group's restriction, an error) is theirs, published as in private, as the turn
 *   parser reads it (since 0.11.3), its `query` the command it answers; any other reply of a group
 *   stays unpublished.
 * - In private, every other reply of a kind it knows (`src/replies.ts`: a listing, an item's card,
 *   a recipe, a craft, a `/mostra`, a use, a gift or a give, a place, a Pakkomon, an item's
 *   cooldown, one of the bot's fixed replies): published as its own event type,
 *   `inventorybot.<kind>`, the grammar's event read with the owner's last command there, which it
 *   answers, each with its own schema (since 0.6.0; until then all were one `inventorybot.reply`).
 *   The `/esporta` reply is read from the file its message carries, as a whole listing when every
 *   line of it was read; its caption alone tells nothing, and a file that came without its text is
 *   logged with why. A reply read from a message played back is marked `playback: true` (since
 *   0.4.0), as the turn parser marks its turns: a state applies it and announces nothing of it. A
 *   turn's `gain` carries its drop's narrative (`raw`).
 * - A listing of the owner's with lines the grammar could not read (`unreadable`, an item whose
 *   tags it does not know) raises the notice `unreadable`, a warning, once per message and never
 *   for one played back: the command, how many lines it skipped, and the lines in its `detail`.
 * - Its events answer the owner's commands (MegaBotTron1999's command answers, D98, since 0.9.0):
 *   the turn parser's `inventorybot.turn` the adventures, and the replies the other commands, as
 *   `src/answers.ts` declares. The core pairs an event with a command only while it hands the
 *   parser a message, so every reply is published in the message's handler, or a group's as the
 *   turn parser reads it, never later.
 * - The owner's drops whose item it guessed are kept, and resolved by what it learns since, from
 *   any message it reads (any player's, in any chat, played back or not) or a seed: each told as
 *   `inventorybot.resolved` (`src/resolved.ts`, since 0.7.0), before the reply that taught it. A
 *   whole inventory of the owner's forgets the guesses before it, unresolved: it counted them.

 * Each instance keeps what it learns (items and drops' sentences) in its own store
 * (`src/knowledge.ts`), so the base parser is made per instance, with its knowledge, rather than
 * once in the factory. Its action `seed` adds to it what the owner's own export teaches
 * (`scripts/seed-knowledge.ts` of InventoryBotTron makes it), merged with what it knows.
 */
import { isWholeInventory } from '@inventorybottron/state';
import { type Inbound, type Plugin } from '@megabottron1999/core';
import {
  ANSWER_WINDOW_MS,
  type BotMessage,
  commandOf,
  type Pairing,
  type SentCommand,
  type TurnParserInterface,
  turnParserPlugin,
  type TurnParserSpec,
  type TurnReading,
} from '@megabottron1999/turns/turn-parser.ts';
import { z } from 'zod';
import { AdventureQueue } from '#src/adventure-queue.ts';
import { ANSWERS } from '#src/answers.ts';
import { InventoryKnowledge, seedSchema } from '#src/knowledge.ts';
import { namedIn, pairInventoryBot } from '#src/pairing.ts';
import {
  type LearnedMessage,
  learnMessage,
  readStateReply,
  turnReading,
  unreadableOf,
} from '#src/read.ts';
import { answerFields, REPLY_SCHEMAS, replyEvent, replyPayload } from '#src/replies.ts';
import { RESOLVED_EVENT, resolvedPayload, resolvedSchema } from '#src/resolved.ts';
import {
  INVENTORYBOT,
  INVENTORYBOT_PARSER,
  INVENTORYBOT_VOCABULARY,
  type InventoryOutcome,
  TURN_COMMANDS,
} from '#src/turn.ts';

export { INVENTORYBOT_PARSER };

const spec = (read: TurnParserSpec['read'], pair: Pairing = pairInventoryBot): TurnParserSpec => ({
  id: INVENTORYBOT_PARSER,
  ...INVENTORYBOT_VOCABULARY,
  description: "@InventoryBot's answers to the owner's turns: the items, and its rest",
  read,
  // In private, the first message after a send; in a group, one naming the owner (since 0.11.1),
  // or the adventure's cooldown as its queue paired it (since 0.11.3).
  pair,
});

/** A message of the bot's, by what its turn parser is given of it too: its time and text. */
const keyOf = (m: { time: number; text: string }): string => `${m.time}\n${m.text}`;
/** At most this many messages learned from are kept for their other reader to take. */
const MAX_LEARNED = 100;
/** The two readers of a message of the bot's: the turn parser, and the plugin's own handler. */
type Reader = 'read' | 'heard';
/** What a message taught, and which of its readers took it. */
type Learned = { taught: LearnedMessage } & Record<Reader, boolean>;

const base = turnParserPlugin(spec(() => undefined)).manifest;

export const inventorybotPlugin: Plugin = {
  manifest: {
    ...base,
    events: { ...base.events, ...REPLY_SCHEMAS, [RESOLVED_EVENT]: resolvedSchema },
    // The turn parser's answers to /avventura, then the replies' (`src/answers.ts`, since 0.9.0).
    answers: [...(base.answers ?? []), ...ANSWERS],
    interface: {
      ...base.interface,
      actions: {
        ...base.interface?.actions,
        seed: {
          help: "Add items and drops' sentences to what it knows: the owner's own, from their export",
          input: seedSchema,
          output: z.object({ items: z.number(), prefixes: z.number() }),
        },
      },
    },
  },
  create: async (ctx) => {
    const known = new InventoryKnowledge(ctx.store);
    /** Every player's `/avventura` in each group, which the adventure's cooldown is paired by. */
    const queue = new AdventureQueue();
    /**
     * What the bot's messages taught, by their time and text, until both the turn parser and the
     * plugin's own hearing have taken it. Each is learned from once, as it is heard, before the
     * turn parser reads it (since 0.11.3: the plugin hears each message first), so that what it
     * teaches is learned and told as it is heard also when the turn parser holds it a moment for a
     * send told late (MegaBotTron1999's D248); the turn parser's reading takes it then.
     */
    const learned = new Map<string, Learned[]>();
    /** What `m` taught, learned now if its other reader did not. */
    const learnedFrom = (m: Pick<BotMessage, 'time' | 'text' | 'document'>, by: Reader) => {
      const key = keyOf(m);
      const all = learned.get(key) ?? [];
      let entry = all.find((e) => !e[by]);
      if (entry === undefined) {
        entry = {
          taught: learnMessage(m.text, m.document?.text, known),
          read: false,
          heard: false,
        };
        learned.set(key, [...all, entry]);
        for (const oldest of learned.keys()) {
          if (learned.size <= MAX_LEARNED) break;
          learned.delete(oldest);
        }
      }
      entry[by] = true;
      if (entry.read && entry.heard) {
        const left = (learned.get(key) ?? []).filter((e) => e !== entry);
        if (left.length === 0) learned.delete(key);
        else learned.set(key, left);
      }
      return entry.taught;
    };
    const chat = ctx.connector('chat');
    /** Tells each of the owner's guesses that what it learned resolves. */
    const tell = (t: number, playback: boolean): void => {
      for (const r of known.settle())
        ctx.bus.publish(RESOLVED_EVENT, resolvedPayload(r, playback), t);
    };
    // The owner's last command in each private chat, which the bot's next reply there answers.
    const last = new Map<string, { text: string; t: number }>();
    /** The message the turn parser reads now, as it was delivered: its chat, and if played back. */
    let reading: Inbound | undefined;
    const within = (m: Inbound, fn: () => void): void => {
      const was = reading;
      reading = m;
      try {
        fn();
      } finally {
        reading = was;
      }
    };
    /**
     * Tells the owner of the lines of their listing the grammar skipped (`unreadable`), once per
     * message, with the lines themselves, so that they can report the format it does not know.
     */
    const tellUnreadable = (m: Inbound, query: string | null, exported: boolean): void => {
      const lines = unreadableOf(m.text, query, m.document?.text);
      const command = query ?? (exported ? '/esporta' : 'a listing');
      const n = lines.length === 1 ? '1 line' : `${lines.length} lines`;
      ctx.notice(
        'unreadable',
        `${command}: InventoryBot's reply has ${n} the grammar could not read, skipped`,
        { chat: m.chat, command, lines },
        { level: 'warning' }
      );
    };
    /**
     * A reply of the bot's of a kind it publishes (`src/replies.ts`), as the owner's, read with the
     * command it answers (`query`), published as its kind: in private, every one; in a group, one
     * that answers the owner's send (since 0.11.3). Published as the core hands the parser the
     * message, so that the core pairs it with the command it answers (MegaBotTron1999's D98).
     */
    const publishReply = (m: Inbound, query: string | null): void => {
      const reply = readStateReply(m.text, query, m.document?.text);
      if (reply === undefined) return;
      if (reply.type === 'inventory' && (reply.unreadable ?? 0) > 0 && !m.playback)
        tellUnreadable(m, query, reply.exported === true);
      // A whole inventory counts every drop before it, as whatever it was: a guess older than it is
      // never corrected after it, or its item would be counted twice (issue #1).
      if (isWholeInventory({ ...reply, query })) known.forget(m.time);
      ctx.bus.publish(
        replyEvent(reply.type),
        {
          ...replyPayload(reply, {
            chat: m.chat,
            query,
            self: chat.self(),
            selfId: chat.selfId(),
            playback: m.playback,
          }),
          ...answerFields(reply, m.text, m.time),
        },
        m.time
      );
    };
    /** Each cooldown's key in the adventure's queue: its chat, time and text. */
    const cooldownKey = (c: string, m: { time: number; text: string }): string =>
      `${c}\n${keyOf(m)}`;
    const read = (m: BotMessage): TurnReading => {
      const taught = learnedFrom(m, 'read');
      // A reply in a group that answers the owner's send is theirs, published as in private, its
      // query the command it answers (since 0.11.3): so the core settles the send with it.
      if (!m.private && m.answers && reading !== undefined)
        publishReply(reading, m.command ?? null);
      return turnReading(taught, m);
    };
    const pair: Pairing = (m, sends) =>
      pairInventoryBot(m, sends, (c, msg) => queue.pairedTo(cooldownKey(c, msg)));
    /** The owner's username, lowercased, as the adventure's queue keys players; `''` unknown. */
    const self = (): string => chat.self()?.toLowerCase() ?? '';
    /**
     * The adventure's queue hears a message of a group: a player's `/avventura` (the owner's by
     * hand too), or the bot's, which names a player (a drop answers their oldest) or is the
     * cooldown, decided now, before the turn parser pairs it.
     */
    const hearAdventure = (m: Inbound, taught: LearnedMessage | undefined): void => {
      if (m.chat.startsWith('@')) return;
      if (taught === undefined) {
        if (commandOf(m.text, TURN_COMMANDS, INVENTORYBOT) === undefined) return;
        queue.asked(m.chat, {
          player: m.own === true ? self() : (m.senderUsername?.toLowerCase() ?? ''),
          owner: m.own === true,
          t: m.time,
          id: m.id,
        });
        return;
      }
      const name = namedIn(m.text);
      if (name !== undefined) queue.named(m.chat, name, m.time, taught.ev.type === 'drop');
      else if (taught.ev.type === 'cooldown')
        queue.cooldown(m.chat, m.time, cooldownKey(m.chat, m));
    };
    /** The bot's, by its username, which never changes (MegaBotTron1999's D167). */
    const isBot = (m: Inbound): boolean =>
      m.own !== true && m.senderUsername?.toLowerCase() === INVENTORYBOT.toLowerCase();
    // The turn parser's chat: the plugin hears each message first (what the bot's teaches, as it is
    // heard; the adventure's queue, so that the turn parser pairs as it decided), then the turn
    // parser, then the plugin's own handler (`heard`); and it knows which message the turn parser
    // reads, as delivered or held a moment (MegaBotTron1999's D248), to publish a group's reply.
    const parser = await turnParserPlugin(spec(read, pair)).create({
      ...ctx,
      connector: (port) =>
        port !== 'chat'
          ? ctx.connector(port)
          : {
              ...chat,
              onMessage: (h) =>
                chat.onMessage((m) => {
                  const taught = isBot(m) ? learnedFrom(m, 'heard') : undefined;
                  hearAdventure(m, taught);
                  within(m, () => h(m));
                  heard(m, taught);
                }),
              readAgain: (m, fn) => chat.readAgain(m, () => within(m, fn)),
            },
    });
    /** The plugin's own reading of a message, after the turn parser's; `taught`, the bot's. */
    function heard(m: Inbound, taught: LearnedMessage | undefined): void {
      if (m.own === true) {
        if (m.chat.startsWith('@') && m.text.trim().startsWith('/'))
          last.set(m.chat, { text: m.text.trim(), t: m.time });
        return;
      }
      if (taught === undefined) return;
      // What the message taught, whoever's and wherever, resolves the guesses before it: told
      // before the reply that taught it, which may count the item itself.
      tell(m.time, m.playback);
      // The owner's drop whose item it guessed, kept as it is heard: its outcome, as the turn
      // parser reads it, depends on neither its chat nor the send it answers.
      const read = turnReading(taught, {
        text: m.text,
        private: m.chat.startsWith('@'),
        answers: false,
        replies: false,
        time: m.time,
        self: chat.self(),
        selfId: chat.selfId(),
      });
      const outcome =
        read !== undefined && 'outcome' in read ? (read.outcome as InventoryOutcome) : undefined;
      if (outcome?.kind === 'gain' && !outcome.sure && outcome.raw !== undefined)
        known.guessed({
          raw: outcome.raw,
          guess: outcome.item,
          rarity: outcome.rarity,
          tags: outcome.tags,
          chat: m.chat,
          t: m.time,
        });
      if (!m.chat.startsWith('@')) return;
      const command = last.get(m.chat);
      const query =
        command !== undefined && m.time - command.t <= ANSWER_WINDOW_MS ? command.text : null;
      // The file it carries (the /esporta file), or why the connector left its text out.
      const doc = m.document;
      if (doc?.skipped !== undefined)
        ctx.log.warn(
          `a file of the bot's (${doc.name || 'unnamed'}, ${doc.mime || 'no type'}, ${doc.size} bytes) came without its text (${doc.skipped}): its caption alone is read`
        );
      publishReply(m, query);
    }
    const turns = parser.interface as unknown as TurnParserInterface;
    return {
      ...parser,
      interface: {
        ...parser.interface,
        actions: {
          // The account never hears its own sends: the adventure's queue learns of the player's
          // here, before the turn parser, which pairs a cooldown held for it as the queue decided.
          sent: (s: SentCommand) => {
            const turn =
              s.command === undefined ||
              commandOf(s.command, TURN_COMMANDS, INVENTORYBOT) !== undefined;
            if (turn && !s.chat.startsWith('@'))
              queue.asked(s.chat, { player: self(), owner: true, t: s.t, id: s.id });
            turns.actions.sent(s);
          },
          seed: (input: z.infer<typeof seedSchema>) => {
            const added = known.seed(input);
            // What the seed taught resolves the guesses too.
            tell(ctx.clock.now(), false);
            return added;
          },
        },
      },
    };
  },
};

/** The module's plugin entry (MegaBotTron1999's docs/bot-os-api.md §7.2). */
export const plugins: Plugin[] = [inventorybotPlugin];
