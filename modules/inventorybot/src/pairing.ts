/**
 * Which of the owner's sends a message of InventoryBot's answers, when it replies to none of them:
 * the `inventorybot` parser's pairing (MegaBotTron1999's `TurnParserSpec.pair`, its D248, since
 * 0.11.1). Pure logic only.
 *
 * - **In private,** where every message is the owner's, the shell's rule, unchanged
 *   (`firstInPrivate`): the first message after the chat's last send answers it, within the answer
 *   window.
 * - **In a group,** the bot answers with plain messages, never Telegram replies, other players'
 *   messages come in between, and the answer names the player (docs/bot-protocol.md §4, §5). So a
 *   message that opens by naming the owner (`m.self`), by one of §4's forms, and is no `[W] `,
 *   `[N] ` or `[BAN] ` message (which answer no command in that group, §5), answers the oldest send
 *   still unanswered there of a command it answers, within the answer window: the turn for a drop
 *   (§6.1, §6.2, as `read.ts` reads it), and for a reply of a kind the parser publishes, the
 *   commands `answers.ts` declares it answers. A message that names nobody (the adventure's
 *   cooldown, §6.3), another player, or the owner when the account does not know their username yet,
 *   answers none.
 */
import { type Event } from '@inventorybottron/grammar';
import {
  ANSWER_WINDOW_MS,
  type BotMessage,
  firstInPrivate,
  type KnownSend,
} from '@megabottron1999/turns/turn-parser.ts';
import { ANSWERS } from './answers.ts';
import { readReply } from './read.ts';
import { isReplyKind, replyEvent } from './replies.ts';
import { TURN_COMMANDS } from './turn.ts';

/** A message that answers no command in a group (docs/bot-protocol.md §5). */
const NOTICE = /^\[(?:W|N|BAN)\] /u;

/**
 * The player a message names first, by the forms of docs/bot-protocol.md §4 that open a reply:
 * `@user, ` or `@user ` (a title or not after it), `Complimenti @user, `, `Avventuriero @user`,
 * `ciao @user, `, `Inventario di @user, `, each with `Sua Maestà ` maybe before the username.
 */
const NAMED = /^(?:(?:Complimenti|Avventuriero|ciao|Inventario di) )?(?:Sua Maestà )?@(\w+)/u;

/**
 * The commands a reply answers, as the parser reads it: the turn for a drop or the adventure's
 * cooldown (docs/bot-protocol.md §6.1 to §6.3), and for a reply of a kind it publishes, those of
 * its declarations in `answers.ts` (a fixed reply by its name); none for any other.
 */
export function answeredCommands(ev: Event): ReadonlySet<string> {
  if (ev.type === 'drop' || ev.type === 'cooldown') return new Set(TURN_COMMANDS);
  if (!isReplyKind(ev.type)) return new Set();
  const event = replyEvent(ev.type);
  return new Set(
    ANSWERS.filter(
      (a) => a.event === event && (ev.type !== 'miss' || a.when?.['reply'] === ev.reply)
    ).flatMap((a) => a.commands)
  );
}

/** The send of the owner's that a message of InventoryBot's answers, of its chat's `sends`. */
export function pairInventoryBot(
  m: BotMessage,
  sends: readonly KnownSend[]
): KnownSend | undefined {
  if (m.private) return firstInPrivate(m, sends);
  // The bot never replies in a group: a reply to a message the parser does not know is no answer.
  if (m.replies || m.self === undefined) return undefined;
  const text = m.text.normalize('NFC').trim();
  if (NOTICE.test(text)) return undefined;
  if (NAMED.exec(text)?.[1]?.toLowerCase() !== m.self.toLowerCase()) return undefined;
  const commands = answeredCommands(readReply(m.text, m.document?.text).ev);
  return sends.find(
    (s) => !s.answered && commands.has(s.command) && m.time - s.t <= ANSWER_WINDOW_MS
  );
}
