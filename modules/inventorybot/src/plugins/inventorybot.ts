/**
 * The `inventorybot` parser plugin: InventoryBot's answers to the owner's turns, on the base of
 * MegaBotTron1999's `@megabottron1999/turns/turn-parser.ts` (its docs/bot-os-api.md §5), read by
 * `src/read.ts` with the grammar.
 *
 * - A drop or the lucky adventure addressed to the owner, in either chat: a gain, then its 15
 *   minutes' rest. The bot does not reply to the command, so it names the player.
 * - Its cooldown names nobody: read only in the private chat, with its wait.
 * - In private, the first message after a turn that is neither: claimed and unread (drift).
 * - Which of the owner's sends a message answers (`src/pairing.ts`, MegaBotTron1999's D248, since
 *   0.11.1): in private, the first message after the last; in a group, one that names the owner
 *   answers the oldest unanswered send of a command it answers, the turn for a drop. The turn
 *   parser holds a message that answers none a moment, for a send told late, before reading it:
 *   what a message teaches, the owner's guesses it resolves and its own drop's guess are still
 *   learned, told and kept as it is heard; only its turn is published when the parser reads it.
 *
 * - In private, every other reply of a kind it knows (`src/replies.ts`: a listing, an item's card,
 *   a recipe, a craft, a `/mostra`, a use, a gift or a give, a place, a Pakkomon, an item's
 *   cooldown, one of the bot's fixed replies): published as its own event type,
 *   `inventorybot.<kind>`, the grammar's event read with the owner's last command there, which it
 *   answers, each with its own schema (since 0.6.0; until then all were one `inventorybot.reply`).
 *   The `/esporta` reply is read from the file its message carries, as a whole listing (since
 *   0.4.1); its caption alone tells nothing, and a file that came without its text is logged with
 *   why. A reply read from a message played back is marked `playback: true` (since 0.4.0), as the
 *   turn parser marks its turns: a state applies it and announces nothing of it. A turn's `gain`
 *   carries its drop's narrative (`raw`).
 * - Its events answer the owner's commands (MegaBotTron1999's command answers, D98, since 0.9.0):
 *   the turn parser's `inventorybot.turn` the adventures, and the replies the other commands, as
 *   `src/answers.ts` declares. The core pairs an event with a command only while it hands the
 *   parser a message, so every reply is published in the message's handler, never later.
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
import { type Plugin } from '@megabottron1999/core';
import {
  ANSWER_WINDOW_MS,
  type BotMessage,
  turnParserPlugin,
  type TurnParserSpec,
} from '@megabottron1999/turns/turn-parser.ts';
import { z } from 'zod';
import { ANSWERS } from '#src/answers.ts';
import { InventoryKnowledge, seedSchema } from '#src/knowledge.ts';
import { pairInventoryBot } from '#src/pairing.ts';
import { type LearnedMessage, learnMessage, readStateReply, turnReading } from '#src/read.ts';
import { answerFields, REPLY_SCHEMAS, replyEvent, replyPayload } from '#src/replies.ts';
import { RESOLVED_EVENT, resolvedPayload, resolvedSchema } from '#src/resolved.ts';
import {
  INVENTORYBOT,
  INVENTORYBOT_PARSER,
  INVENTORYBOT_VOCABULARY,
  type InventoryOutcome,
} from '#src/turn.ts';

export { INVENTORYBOT_PARSER };

const spec = (read: TurnParserSpec['read']): TurnParserSpec => ({
  id: INVENTORYBOT_PARSER,
  ...INVENTORYBOT_VOCABULARY,
  description: "@InventoryBot's answers to the owner's turns: the items, and its rest",
  read,
  // In private, the first message after a send; in a group, one naming the owner (since 0.11.1).
  pair: pairInventoryBot,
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
    /**
     * What the bot's messages taught, by their time and text, until both the turn parser and the
     * handler below have taken it. Each is learned from once, by whichever reads it first: the
     * turn parser, as the message is heard, or, when it holds the message a moment for a send told
     * late (MegaBotTron1999's D248), the handler below, so that what it teaches is still learned
     * and told as it is heard.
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
    const parser = await turnParserPlugin(
      spec((m) => turnReading(learnedFrom(m, 'read'), m))
    ).create(ctx);
    /** Tells each of the owner's guesses that what it learned resolves. */
    const tell = (t: number, playback: boolean): void => {
      for (const r of known.settle())
        ctx.bus.publish(RESOLVED_EVENT, resolvedPayload(r, playback), t);
    };
    // The owner's last command in each private chat, which the bot's next reply there answers.
    const last = new Map<string, { text: string; t: number }>();
    const chat = ctx.connector('chat');
    chat.onMessage((m) => {
      if (m.own === true) {
        if (m.chat.startsWith('@') && m.text.trim().startsWith('/'))
          last.set(m.chat, { text: m.text.trim(), t: m.time });
        return;
      }
      // The bot by its username, which never changes (MegaBotTron1999's D167).
      if (m.senderUsername?.toLowerCase() !== INVENTORYBOT.toLowerCase()) return;
      // What it teaches, learned as it is heard, whenever the turn parser reads it.
      const taught = learnedFrom(m, 'heard');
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
      const reply = readStateReply(m.text, query, doc?.text);
      if (reply === undefined) return;
      // A whole inventory counts every drop before it, as whatever it was: a guess older than it is
      // never corrected after it, or its item would be counted twice (issue #1).
      if (isWholeInventory({ ...reply, query })) known.forget(m.time);
      // Published in the handler, as the core hands it the message: so that the core pairs it
      // with the command it answers (MegaBotTron1999's D98), as it does the turns.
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
    });
    const actions = parser.interface?.['actions'] as Record<string, unknown> | undefined;
    return {
      ...parser,
      interface: {
        ...parser.interface,
        actions: {
          ...actions,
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
