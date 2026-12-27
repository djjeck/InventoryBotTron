/**
 * InventoryBot's messages, read with the grammar (`@inventorybottron/grammar`) as the outcomes of
 * the owner's turns (`turn.ts`), for the `inventorybot` parser.
 *
 * - The grammar classifies a reply; this module tells whose it is. The bot answers in the group
 *   without replying to the command, and names the player: "@mario_r, <sentence><item> [C]!",
 *   maybe with a title after the username ("@mario_r il cartografo, …"), and "[W] " before it when
 *   it announces the adventure to another group; the lucky adventure, "Complimenti @mario_r, …"
 *   (docs/bot-protocol.md §4, §5, §6.1, §6.2). The addressee and its title are taken off before the
 *   grammar reads the reply, and the gain is the owner's only if it names them.
 * - A drop's item is not delimited from its sentence: the parser's knowledge (`knowledge.ts`)
 *   finds it, `sure` when it knew the item or the sentence, else as a guess. Every drop it reads,
 *   whoever's, teaches it, and so do the items the replies list (an inventory, a recipe's
 *   ingredients, a `/mostra`, the lucky prize). The tags are the grammar's: `usabile` or none.
 * - Its cooldown names nobody: read in the private chat, with its wait, and in a group when it
 *   answers the owner's send (since 0.11.3: the adventure's queue paired it, `adventure-queue.ts`).
 * - Whatever else it says to the owner is no adventure's.
 *
 * - Its `/esporta` reply is a text file, every item the owner holds, under a caption that names
 *   them (docs/bot-protocol.md §6.8): read with its file, which MegaBotTron1999's Telegram
 *   connectors download (its D82), as a whole listing when every line of it was read; without it,
 *   the caption tells nothing.
 *
 * The bot writes some accented letters decomposed, so the text is read in its composed form (NFC),
 * and the items are kept in it.
 */
import { classify, type Event, unreadableLines } from '@inventorybottron/grammar';
import { type BotMessage, type TurnReading } from '@megabottron1999/turns/turn-parser.ts';
import { type InventoryKnowledge } from './knowledge.ts';
import { isReplyKind, type ReplyKind } from './replies.ts';
import { INVENTORYBOT, type InventoryOutcome, TURN_REST_MS } from './turn.ts';

/** A drop's addressee: "[W] " for an announced one, "@user", maybe a title, and ", ". */
const ADDRESSED = /^(?:\[W\] )?@(\w+)(?: [^,\n]*)?, /u;
/** The lucky adventure's. */
const LUCKY = /^Complimenti @(\w+), /u;

/**
 * The item names a reply gives delimited (docs/bot-protocol.md §6): an inventory's or a title
 * list's lines, a recipe's ingredients missing and owned, a craft's ingredients and output, a
 * `/mostra`'s item, the items a `/usa` lists, a gift's and a give's item (since 0.7.0, as the player
 * state learned them before), and the lucky adventure's prize. Not `/esamina`'s, whose name follows
 * a title with no comma between (§6.7), which the parser cannot tell apart without knowing the
 * titles.
 */
export function listedItems(ev: Event): string[] {
  switch (ev.type) {
    case 'inventory':
    case 'title':
    case 'use':
      return ev.items.map((i) => i.name);
    case 'recipe_detail':
      return [...ev.missing, ...ev.have].map((i) => i.name);
    case 'craft':
      return [...ev.ingredients.map((i) => i.name), ...(ev.output === null ? [] : [ev.output])];
    case 'show':
    case 'gift':
    case 'give':
      return [ev.item];
    case 'drop':
      return ev.kind === 'lucky' ? [ev.item] : [];
    default:
      return [];
  }
}

/** A reply's text file as the grammar reads it: composed (NFC), its Windows line ends as `\n`. */
function fileText(file: string | null | undefined): string | null {
  return file === undefined || file === null
    ? null
    : file.normalize('NFC').replace(/\r\n?/gu, '\n');
}

/**
 * The reply as the grammar reads it: in its composed form, trimmed, and an addressed one with its
 * "[W] " and the addressee's title taken off; with the addressee, and whether it is the lucky
 * adventure's. `file` is the text file the message carries, if any (the `/esporta` file).
 */
export function readReply(
  text: string,
  file?: string | null
): { ev: Event; to?: string; lucky: boolean } {
  const composed = text.normalize('NFC').trim();
  const lucky = LUCKY.exec(composed);
  const addressed = lucky === null ? ADDRESSED.exec(composed) : null;
  const to = lucky?.[1] ?? addressed?.[1];
  const ev = classify(
    addressed === null ? composed : `@${addressed[1]}, ${composed.slice(addressed[0].length)}`,
    null,
    fileText(file)
  );
  return { ev, ...(to === undefined ? {} : { to }), lucky: lucky !== null };
}

/**
 * What one of the bot's messages teaches `known`, and the drop's item if it is one: every reply,
 * whoever it addresses, the owner's or another player's. The seed of an export (`seed.ts`) reads
 * each message with it, as the parser does live.
 */
export function learnFrom(ev: Event, known: InventoryKnowledge): { item: string; sure: boolean } {
  known.learnItems(listedItems(ev));
  if (ev.type !== 'drop') return { item: '', sure: false };
  return ev.kind === 'lucky' ? { item: ev.item, sure: true } : known.resolve(ev.raw);
}

/** A message of the bot, read and learned from (`learnMessage`), not yet read as a turn. */
export interface LearnedMessage {
  ev: Event;
  to?: string;
  lucky: boolean;
  /** Its drop's item, as `known` resolved it when it learned from the message. */
  gain: { item: string; sure: boolean };
}

/**
 * One of the bot's messages (its text and its file's), read and learned from, once: what it
 * teaches `known` is learned as it is heard (since 0.11.1), so that what it resolves is told before
 * the reply that taught it, also when the turn parser holds the message a moment before reading it
 * (MegaBotTron1999's D248).
 */
export function learnMessage(
  text: string,
  file: string | null | undefined,
  known: InventoryKnowledge
): LearnedMessage {
  const { ev, to, lucky } = readReply(text, file);
  return { ev, ...(to === undefined ? {} : { to }), lucky, gain: learnFrom(ev, known) };
}

/**
 * What a message of the bot tells the parser of `known`'s instance: a gain or a cooldown, a
 * message claimed and unread, or nothing. Whatever it reads teaches `known`.
 */
export function readInventoryBot(m: BotMessage, known: InventoryKnowledge): TurnReading {
  return turnReading(learnMessage(m.text, m.document?.text, known), m);
}

/**
 * What a message of the bot, already learned from (`learnMessage`), tells the parser: a gain or a
 * cooldown, a message claimed and unread, or nothing. Pure.
 */
export function turnReading(learned: LearnedMessage, m: BotMessage): TurnReading {
  const { ev, to, lucky, gain } = learned;
  const mine = to !== undefined && to.toLowerCase() === m.self?.toLowerCase();
  if (ev.type === 'drop' && to !== undefined) {
    if (!mine) return undefined;
    const outcome: InventoryOutcome = {
      kind: 'gain',
      bot: INVENTORYBOT,
      item: gain.item,
      rarity: ev.rarity,
      tags: ev.usable ? ['usabile'] : [],
      sure: gain.sure,
      ...(ev.kind === 'adventure' ? { raw: ev.raw } : {}),
    };
    return { outcome, restMs: TURN_REST_MS };
  }
  // A lucky adventure of the owner's it cannot read is theirs, and unread.
  if (lucky && mine) return { unread: true };
  // In a group, only the cooldown paired with the owner's send (since 0.11.3, `pairing.ts`).
  if (!m.private && !(m.answers && ev.type === 'cooldown')) return undefined;
  if (ev.type === 'cooldown') {
    const wait = ev.remaining === undefined ? TURN_REST_MS : ev.remaining * 1000;
    const outcome: InventoryOutcome = {
      kind: 'nothing',
      bot: INVENTORYBOT,
      reason: 'cooldown',
      retryMs: wait,
    };
    return { outcome, restMs: wait };
  }
  return m.answers ? { unread: true } : undefined;
}

/**
 * A reply of the bot's in the private chat, read with the command it answers (`query`, the owner's
 * last command there, or null) and the text file it carries (`file`, the `/esporta` file), if it is
 * of a kind the parser publishes (`REPLY_KINDS` of `replies.ts`). The `/esporta` caption without its
 * file tells nothing.
 */
export function readStateReply(
  text: string,
  query: string | null,
  file?: string | null
): (Event & { type: ReplyKind }) | undefined {
  const composed = text.normalize('NFC').trim();
  const content = fileText(file);
  // As written; else with a title after the addressee taken off.
  let ev = classify(composed, query, content);
  const addressed = ADDRESSED.exec(composed);
  if (ev.type === 'unknown' && addressed !== null)
    ev = classify(`@${addressed[1]}, ${composed.slice(addressed[0].length)}`, query, content);
  // The /esporta caption whose file did not come: nothing is read of it.
  if (ev.type === 'miss' && ev.reply === 'inventory_file') return undefined;
  return isReplyKind(ev.type) ? (ev as Event & { type: ReplyKind }) : undefined;
}

/**
 * The lines of an inventory reply, read as `readStateReply` reads it, that the grammar skipped
 * (its event's `unreadable`), as written: for the owner to report a format it does not know.
 */
export function unreadableOf(text: string, query: string | null, file?: string | null): string[] {
  return unreadableLines(text.normalize('NFC').trim(), query, fileText(file));
}
