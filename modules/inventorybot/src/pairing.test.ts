import { classify } from '@inventorybottron/grammar';
import {
  ANSWER_WINDOW_MS,
  type BotMessage,
  firstInPrivate,
  type KnownSend,
} from '@megabottron1999/turns/turn-parser.ts';
import { describe, expect, it } from 'vitest';
import { GROUP } from '#test/run.ts';
import { answeredCommands, namedIn, pairInventoryBot } from './pairing.ts';

// Invented sentences (CLAUDE.md, "Game content"), with items of scripts/universe.md.
const S = 'mentre conti le nuvole dal tetto del mulino ti cade in mano ';
/** The adventure's cooldown, which names nobody (docs/bot-protocol.md §6.3). */
const COOLDOWN =
  'Troppo presto, devi riposare ancora per 20 minuti prima di poterti avventurare di nuovo.';
const T = 1_000_000;
/** The bot's fixed reply in a group that bans adventures, inventories and recipe lists. */
const GROUP_RESTRICTED =
  'in questo gruppo non sono consentite avventure, inventari e liste di ricette.';

/** A message of the bot's in the group, to mario_r's account, at `T`. */
const msg = (text: string, more: Partial<BotMessage> = {}): BotMessage => ({
  text,
  private: false,
  answers: false,
  replies: false,
  time: T,
  self: 'mario_r',
  selfId: undefined,
  ...more,
});

/** A send of the owner's in the group, `ago` ms before the message. */
const send = (ago: number, more: Partial<KnownSend> = {}): KnownSend => ({
  chat: GROUP,
  t: T - ago,
  command: '/avventura',
  byHand: true,
  answered: false,
  ...more,
});

describe('answeredCommands', () => {
  it('answers the turn by a drop or its cooldown, and the rest as answers.ts declares', () => {
    expect([...answeredCommands(classify(`@mario_r, ${S}una perla [C]!`, null))]).toEqual([
      '/avventura',
    ]);
    expect(
      answeredCommands(
        classify(
          'Troppo presto, devi riposare ancora per 20 minuti prima di poterti avventurare di nuovo.',
          null
        )
      ).has('/avventura')
    ).toBe(true);
    // A fixed reply by its name: one any command gets, and one of some commands only.
    expect(
      answeredCommands(classify('@mario_r, Troppo lungo vecchio...', null)).has('/avventura')
    ).toBe(true);
    expect([...answeredCommands(classify('@mario_r, non hai niente del genere', null))]).toEqual([
      '/mostra',
      '/dai',
      '/preferito',
    ]);
    expect(answeredCommands(classify('@mario_r, possiedi:\n- un sasso [C] x1', null))).toContain(
      '/inventario'
    );
    // A group's restriction: the commands the grammar says it refuses there.
    expect([...answeredCommands(classify(`@mario_r, ${GROUP_RESTRICTED}`, null))]).toEqual([
      '/avventura',
      '/inventario',
      '/ricetta',
    ]);
    // Nobody's command: a lottery's announcement, or what the grammar does not know.
    expect(answeredCommands(classify('APRE LA BIGLIETTERIA!', null)).size).toBe(0);
    expect(answeredCommands(classify('Boh', null)).size).toBe(0);
  });
});

describe('pairInventoryBot', () => {
  it('pairs in private as the shell did, the first message after the last send', () => {
    const dm = (sends: KnownSend[]) => {
      const m = msg('Boh', { private: true });
      expect(pairInventoryBot(m, sends)).toBe(firstInPrivate(m, sends));
      return pairInventoryBot(m, sends);
    };
    const last = send(1000, { chat: '@InventoryBot' });
    expect(dm([last])).toBe(last);
    expect(dm([last, send(500, { chat: '@InventoryBot', answered: true })])).toBeUndefined();
  });

  it("pairs the owner's drop in a group with their oldest unanswered turn in the window", () => {
    const old = send(ANSWER_WINDOW_MS + 1);
    const answered = send(30_000, { answered: true });
    const first = send(20_000, { byHand: false });
    const second = send(10_000);
    const sends = [old, answered, first, second];
    expect(pairInventoryBot(msg(`@mario_r, ${S}una perla [C]!`), sends)).toBe(first);
    // The addressee in any case, with a title; the lucky adventure.
    expect(pairInventoryBot(msg(`@Mario_R il cartografo, ${S}una perla [C]!`), sends)).toBe(first);
    expect(
      pairInventoryBot(
        msg(
          "Complimenti @mario_r, questa e' l'avventura FORTUNATA del giorno! Hai vinto: un sasso [X]"
        ),
        [second]
      )
    ).toBe(second);
    // A fixed reply any command gets, naming the owner.
    expect(pairInventoryBot(msg('@mario_r, Troppo lungo vecchio...'), sends)).toBe(first);
    expect(pairInventoryBot(msg(`@mario_r, ${S}una perla [C]!`), [old, answered])).toBeUndefined();
  });

  it("pairs a group's restriction naming the owner with their oldest unanswered send it refuses", () => {
    const give = send(30_000, { command: '/dai' });
    const turn = send(20_000);
    const recipes = send(10_000, { command: '/ricetta' });
    const sends = [give, turn, recipes];
    expect(pairInventoryBot(msg(`@mario_r, ${GROUP_RESTRICTED}`), sends)).toBe(turn);
    expect(pairInventoryBot(msg(`@mario_r, ${GROUP_RESTRICTED}`), [give, recipes])).toBe(recipes);
    // Another player's, or nobody's: none of the owner's.
    expect(pairInventoryBot(msg(`@lucia_b, ${GROUP_RESTRICTED}`), sends)).toBeUndefined();
    expect(pairInventoryBot(msg(GROUP_RESTRICTED), sends)).toBeUndefined();
  });

  it('pairs nothing of another player, a notice, a reply, or another command', () => {
    const sends = [send(10_000)];
    const none = (text: string, more: Partial<BotMessage> = {}) =>
      expect(pairInventoryBot(msg(text, more), sends)).toBeUndefined();
    none(`@lucia_b, ${S}una perla [C]!`);
    none(
      `Complimenti @lucia_b, questa e' l'avventura FORTUNATA del giorno! Hai vinto: un sasso [X]`
    );
    // Messages that answer no command in a group (docs/bot-protocol.md §5).
    none(`[W] @mario_r, ${S}una perla [C]!`);
    none('[N] @mario_r, prendi un biglietto!');
    none('[BAN] Sei stato bannato per: 2 ore. Motivazione: prova');
    // Its cooldown names nobody: none but as the adventure's queue paired it (below).
    none(COOLDOWN);
    // The owner's, answering a command that is not the turn.
    none('@mario_r, non hai niente del genere');
    // A reply to a message the parser does not know; the owner's username not known yet.
    none(`@mario_r, ${S}una perla [C]!`, { replies: true });
    none(`@mario_r, ${S}una perla [C]!`, { self: undefined });
  });

  it("pairs a group's cooldown with the owner's turn the adventure's queue paired it with", () => {
    const first = send(4_000);
    const second = send(2_000);
    const give = send(3_000, { command: '/dai', t: T - 2_000 });
    const asked: [string, BotMessage][] = [];
    /** The queue's decision: the second turn's time. */
    const to = (chat: string, m: BotMessage) => {
      asked.push([chat, m]);
      return T - 2_000;
    };
    const m = msg(COOLDOWN);
    expect(pairInventoryBot(m, [first, give, second], to)).toBe(second);
    // Offered again, the same answer; answered, none.
    expect(pairInventoryBot(m, [first, give, second], to)).toBe(second);
    expect(asked).toEqual([
      [GROUP, m],
      [GROUP, m],
    ]);
    expect(pairInventoryBot(m, [first, { ...second, answered: true }], to)).toBeUndefined();
    // No decision, or no send: none.
    expect(pairInventoryBot(m, [first, second], () => undefined)).toBeUndefined();
    expect(pairInventoryBot(m, [], to)).toBeUndefined();
    // Not the cooldown: the queue is not asked.
    asked.length = 0;
    expect(pairInventoryBot(msg('Boh'), [first], to)).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe('namedIn', () => {
  it('names the player a group message answers, lowercased, but in a notice', () => {
    expect(namedIn(`@Mario_R il cartografo, ${S}una perla [C]!`)).toBe('mario_r');
    expect(namedIn("Complimenti @lucia_b, questa e' l'avventura FORTUNATA")).toBe('lucia_b');
    expect(namedIn(`[W] @mario_r, ${S}una perla [C]!`)).toBeUndefined();
    expect(namedIn(COOLDOWN)).toBeUndefined();
  });
});
