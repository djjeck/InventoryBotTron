import { TELEGRAM_USER } from '@megabottron1999/connectors/plugins/telegram-user.ts';
import {
  Core,
  FakeConnector,
  fakeConnectorPlugin,
  GraphFile,
  GUARD_AT,
  parseManifest,
  VirtualClock,
} from '@megabottron1999/core';
import { HOLD_MS } from '@megabottron1999/turns/turn-parser.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type z } from 'zod';
import { KNOWLEDGE_DOC } from '#src/knowledge.ts';
import { REPLY_KINDS, replyEvent } from '#src/replies.ts';
import { DM, GROUP, MIN, OWNER, OWNER_ID, runParser, SENDER, T0 } from '#test/run.ts';
import { INVENTORYBOT_PARSER, inventorybotPlugin, plugins } from './inventorybot.ts';

// Invented sentences (CLAUDE.md, "Game content"), with items of scripts/universe.md.
const S = 'mentre conti le nuvole dal tetto del mulino ti cade in mano ';
const COOLDOWN =
  'Troppo presto, devi riposare ancora per 20 minuti prima di poterti avventurare di nuovo. Nelle /faq puoi trovare gruppi per scambiare oggetti e giocare con altri utenti! :P';
/** The bot's fixed reply in a group that bans adventures, inventories and recipe lists. */
const GROUP_RESTRICTED =
  'in questo gruppo non sono consentite avventure, inventari e liste di ricette.';
const flush = () => new Promise((r) => setImmediate(r));

describe('the inventorybot parser', () => {
  it('is the module’s one plugin, with the id, events and contract the graph names', () => {
    expect(plugins).toEqual([inventorybotPlugin]);
    const m = parseManifest(inventorybotPlugin.manifest);
    expect(m.id).toBe(INVENTORYBOT_PARSER);
    expect(Object.keys(m.events ?? {})).toEqual([
      'inventorybot.sent',
      'inventorybot.turn',
      'inventorybot.reply',
      ...REPLY_KINDS.map(replyEvent),
      'inventorybot.resolved',
    ]);
    // Each kind with its own schema, described for the editor.
    expect(m.events?.['inventorybot.craft']?.description).toBe(
      'A recipe made: the ingredients spent and the item made'
    );
    // Only the send a player hands on (MegaBotTron1999's D141): readiness is the state's.
    expect(m.interface.state).toBeUndefined();
    expect(Object.keys(m.interface.actions ?? {})).toEqual(['sent', 'seed']);
    expect(m.config).toBeUndefined();
  });

  it("reads the owner's drops in either chat, and the cooldown in private, with the rests", async () => {
    const p = await runParser();
    p.bot(`@${OWNER}, ${S}una perla [C]!`, { chat: DM });
    // Answering no send, it is held a moment for one told late, then read (MegaBotTron1999's D248).
    expect(p.events).toEqual([]);
    p.holdOver();
    // Each with the wait it states, which a state's readiness reduces (MegaBotTron1999's D141).
    expect(p.events[0]?.['retryAt']).toBe(T0 + 15 * MIN);
    p.bot(`@${OWNER}, ${S}una chiave di ebano 🔑 [R] [usabile]!`);
    // Others' drops and the group's cooldown are none of its business.
    p.bot(`@lucia_b, ${S}un sasso [R]!`);
    p.bot(COOLDOWN);
    p.kit.runUntil(T0 + MIN);
    p.bot(COOLDOWN, { chat: DM });
    p.holdOver();
    expect(p.outcomes()).toEqual([
      {
        kind: 'gain',
        bot: 'InventoryBot',
        item: 'una perla',
        rarity: 'C',
        tags: [],
        sure: false,
        raw: `${S}una perla`,
      },
      {
        kind: 'gain',
        bot: 'InventoryBot',
        item: 'una chiave di ebano 🔑',
        rarity: 'R',
        tags: ['usabile'],
        sure: false,
        raw: `${S}una chiave di ebano 🔑`,
      },
      { kind: 'nothing', bot: 'InventoryBot', reason: 'cooldown', retryMs: 20 * MIN },
    ]);
    expect(p.events.map((e) => e['chat'])).toEqual([DM, GROUP, DM]);
    expect(p.events[2]?.['retryAt']).toBe(T0 + 21 * MIN);
    expect(p.drift()).toMatchObject({ read: 3, unread: 0 });
  });

  it('claims the first message after a turn in private, and reports it to drift if unread', async () => {
    const p = await runParser();
    p.account.hear({ chat: DM, senderUsername: OWNER, own: true, text: '/avventura', time: T0 });
    p.bot('Qualcosa di nuovo', { chat: DM });
    p.bot('Ancora altro', { chat: DM });
    expect(p.outcomes()).toEqual([
      { kind: 'unknown', bot: 'InventoryBot', text: 'Qualcosa di nuovo' },
    ]);
    expect(p.drift()).toMatchObject({ unread: 1 });
    // The answer to the send, as before MegaBotTron1999's D248.
    expect(p.events[0]?.['answer']).toEqual({ length: 'Qualcosa di nuovo'.length });
  });

  it("pairs the owner's turn in a group with the drop that names them, and the readiness records it", async () => {
    const p = await runParser(undefined, { state: true });
    p.owner('/avventura', { chat: GROUP });
    // Another player's drops come between, the same words: none of the owner's (twice, at once:
    // each learned from and read once).
    p.bot(`@lucia_b, ${S}una perla [C]!`);
    p.bot(`@lucia_b, ${S}una perla [C]!`);
    const drop = `@${OWNER}, ${S}una perla [C]!`;
    p.bot(drop);
    // The messages of a chat are read in order: the other player's once its hold is over.
    p.holdOver();
    expect(p.events).toMatchObject([
      {
        chat: GROUP,
        outcome: { kind: 'gain', item: 'una perla' },
        answer: { length: drop.length },
      },
    ]);
    expect(p.replies.filter((e) => e.type === 'inventorybot.reply')).toEqual([]);
    // It declares its pairing: the shell warns of none.
    expect(p.lines.filter((l) => l.includes('declares no pairing'))).toEqual([]);
    expect(
      p.kit.core.controls.read('inventorybot-state', 'get', {
        path: 'readiness.commands./avventura',
      })
    ).toEqual({
      value: {
        sent: { t: T0, byHand: true },
        answer: { t: T0, length: drop.length },
        readyAt: T0 + 15 * MIN,
        why: 'its rest after a turn',
      },
    });
  });

  it('pairs nothing in a group but a reply naming the owner, a send told late too', async () => {
    const p = await runParser();
    p.owner('/avventura', { chat: GROUP });
    // Another player's, and messages that answer no command in a group (docs/bot-protocol.md §5).
    p.bot(`@lucia_b, ${S}una perla [C]!`);
    p.bot(`[W] @${OWNER}, ${S}un sasso [C]!`);
    p.bot(`[N] @${OWNER}, prendi un biglietto!`);
    p.holdOver();
    // The announced drop is still the owner's gain, as before; it answers nothing.
    expect(p.events).toMatchObject([{ outcome: { item: 'un sasso' } }]);
    expect(p.events[0]).not.toHaveProperty('answer');
    p.bot(`@${OWNER}, ${S}una perla [C]!`);
    expect(p.events[1]).toMatchObject({ outcome: { item: 'una perla' }, answer: {} });
    // The bot's answer heard before the send it answers, a player's told late: paired once told.
    p.kit.runUntil(T0 + 20 * MIN);
    p.bot(`@${OWNER}, ${S}un sasso [C]!`);
    expect(p.events).toHaveLength(2);
    await p.act('sent', { chat: GROUP, t: p.kit.clock.now() - 10 });
    expect(p.events[2]).toMatchObject({ outcome: { item: 'un sasso' }, answer: {} });
    // Answered: a second drop of the owner's pairs with nothing more.
    p.bot(`@${OWNER}, ${S}un sasso [C]!`);
    p.holdOver();
    expect(p.events[3]).not.toHaveProperty('answer');
  });

  it("pairs the owner's turn in a group with the group's restriction naming them, not another's", async () => {
    const p = await runParser(undefined, { state: true });
    const refusal = 'in questo gruppo non sono consentite avventure, inventari e liste di ricette.';
    p.owner('/avventura', { chat: GROUP });
    // Another player's restriction: theirs, held, then read as no answer.
    p.bot(`@lucia_b, ${refusal}`);
    p.holdOver();
    const answers = () => p.replies.filter((e) => e.type === 'inventorybot.reply');
    const misses = () => p.replies.filter((e) => e.type === 'inventorybot.miss');
    expect(answers()).toEqual([]);
    // Answering no send of the owner's, it is not published either.
    expect(misses()).toEqual([]);
    // The owner's: it answers their turn, which it refuses, and the readiness records it.
    const mine = `@${OWNER}, ${refusal}`;
    p.bot(mine);
    expect(answers()).toMatchObject([
      { chat: GROUP, command: '/avventura', answer: { length: mine.length } },
    ]);
    // Theirs, so published as in private (since 0.11.3), its query the command it answers.
    expect(misses()).toEqual([
      {
        type: 'inventorybot.miss',
        t: p.kit.clock.now(),
        instance: 'inventorybot',
        chat: GROUP,
        query: '/avventura',
        self: OWNER,
        selfId: OWNER_ID,
        reply: 'group_restricted',
      },
    ]);
    expect(p.events).toEqual([]);
    expect(
      p.kit.core.controls.read('inventorybot-state', 'get', {
        path: 'readiness.commands./avventura.answer',
      })
    ).toEqual({ value: { t: p.kit.clock.now(), length: mine.length } });
  });

  it("settles the owner's send in a group with the fixed reply that names them: refused, never unanswered", async () => {
    const p = await runParser(undefined, { sender: true, state: true });
    const out = p.kit.core.outbox(`telegram:${OWNER}`).as(SENDER);
    const mine = `@${OWNER}, ${GROUP_RESTRICTED}`;
    for (let i = 0; i < GUARD_AT; i++) {
      // As a shell player plays: sent through the outbox, then told to its state, which tells the
      // parser (MegaBotTron1999's D141).
      const r = await out.deliver(GROUP, '/avventura');
      expect(r.outcome).toBe('sent');
      expect(
        await p.kit.core.controls.act('inventorybot-state', 'sent', {
          chat: GROUP,
          t: p.kit.clock.now(),
          command: '/avventura',
        })
      ).toEqual({ output: undefined });
      p.kit.runUntil(p.kit.clock.now() + 1000);
      p.bot(mine);
      await flush();
      p.kit.runUntil(p.kit.clock.now() + 3 * MIN);
      await flush();
    }
    // Each answered by the reply, published as the owner's; none unanswered.
    expect(p.replies.filter((e) => e.type === 'inventorybot.miss')).toHaveLength(GUARD_AT);
    const notices = p.kit.core.notices();
    expect(notices.filter((n) => n.kind === 'unanswered')).toEqual([]);
    // Refused for the group's restriction, each time: the core's retry-loop guard counts them.
    expect(notices.filter((n) => n.kind === 'backoff')).toMatchObject([
      { node: SENDER, detail: { chat: GROUP, command: '/avventura', reason: 'restricted' } },
    ]);
  });

  it("pairs the owner's cooldown in a group by the order of the known players' /avventura there", async () => {
    const p = await runParser(undefined, { state: true });
    // The bot names both: they count from then on.
    p.owner('/avventura', { chat: GROUP });
    p.bot(`@${OWNER}, ${S}una perla [C]!`);
    p.player('lucia_b', '/avventura');
    p.bot(`@lucia_b, ${S}un sasso [C]!`);
    p.kit.runUntil(T0 + 20 * MIN);
    // A sender the bot never answered first, then a known player, her command to another bot, and
    // the owner: the first cooldown is hers, the second theirs.
    p.player('gino_x', '/avventura');
    p.player('lucia_b', '/avventura');
    p.player('lucia_b', '/avventura@QuestBot');
    p.owner('/avventura', { chat: GROUP });
    p.bot(COOLDOWN.replace('20 minuti', '11 minuti'));
    p.bot(COOLDOWN);
    p.holdOver();
    expect(p.outcomes()).toEqual([
      expect.objectContaining({ kind: 'gain', item: 'una perla' }),
      { kind: 'nothing', bot: 'InventoryBot', reason: 'cooldown', retryMs: 20 * MIN },
    ]);
    expect(p.events[1]).toMatchObject({ chat: GROUP, answer: { length: COOLDOWN.length } });
    // The readiness records the owner's "too soon", with the wait it states.
    expect(
      p.kit.core.controls.read('inventorybot-state', 'get', {
        path: 'readiness.commands./avventura',
      })
    ).toMatchObject({
      value: {
        answer: { t: T0 + 20 * MIN, length: COOLDOWN.length },
        readyAt: T0 + 40 * MIN,
        why: 'it said too soon',
      },
    });
    // Past 5 s, a cooldown pairs with nothing.
    p.kit.runUntil(T0 + 30 * MIN);
    p.owner('/avventura', { chat: GROUP });
    p.kit.runUntil(T0 + 30 * MIN + 6_000);
    p.bot(COOLDOWN);
    p.holdOver();
    expect(p.events).toHaveLength(2);
  });

  it("pairs a group's cooldown heard before the owner's send it answers, once that is told", async () => {
    const p = await runParser();
    p.owner('/avventura', { chat: GROUP });
    p.bot(`@${OWNER}, ${S}una perla [C]!`);
    p.kit.runUntil(T0 + 5 * MIN);
    p.bot(COOLDOWN);
    // Another message of the group meanwhile: the held cooldown is offered again, still no one's.
    p.player('lucia_b', 'ciao');
    expect(p.events).toHaveLength(1);
    // A player's send, told late: the queue gives it the cooldown, and the parser pairs it so.
    await p.act('sent', { chat: GROUP, t: p.kit.clock.now() - 10 });
    expect(p.events[1]).toMatchObject({
      chat: GROUP,
      outcome: { reason: 'cooldown', retryMs: 20 * MIN },
      answer: { length: COOLDOWN.length },
    });
    // A send to another bot, or in private, is none of the group's queue.
    await p.act('sent', { chat: GROUP, t: p.kit.clock.now(), command: '/avventura@QuestBot' });
    await p.act('sent', { chat: DM, t: p.kit.clock.now() });
    p.bot(COOLDOWN);
    p.holdOver();
    expect(p.events).toHaveLength(2);
  });

  it('learns from what it reads, and is sure once it knows the item or the sentence', async () => {
    const p = await runParser();
    p.bot(`@lucia_b, possiedi:\n- una ghianda [C] x3\n- un sasso [C] x1`);
    p.bot(`@${OWNER}, ${S}una ghianda [C]!`);
    // The sentence is known now: an item never seen is sure too.
    p.bot(`@${OWNER}, ${S}un trifoglio di latta [N]!`);
    p.holdOver();
    expect(p.outcomes().map((o) => [o['item'], o['sure']])).toEqual([
      ['una ghianda', true],
      ['un trifoglio di latta', true],
    ]);
  });

  it('starts from what its store kept, and takes a seed through its action', async () => {
    const kept = { items: ['un sasso'], prefixes: [] };
    const p = await runParser({ [KNOWLEDGE_DOC]: kept });
    // A known item: sure, and its sentence learned.
    p.bot(`@${OWNER}, ${S}un sasso [C]!`);
    const other = 'un vecchio pescatore ti saluta dal molo e ti lancia ';
    expect(await p.act('seed', { items: ['un sasso', 'una perla'], prefixes: [S, other] })).toEqual(
      { output: { items: 1, prefixes: 1 } }
    );
    expect(await p.act('seed', { items: 'un sasso' })).toMatchObject({ error: expect.any(String) });
    p.bot(`@${OWNER}, ${other}un dado di legno [C]!`);
    p.holdOver();
    expect(p.outcomes().map((o) => [o['item'], o['sure']])).toEqual([
      ['un sasso', true],
      ['un dado di legno', true],
    ]);
  });

  it('publishes each private reply as its kind, with the command it answers', async () => {
    const p = await runParser();
    p.owner('/inventario C');
    p.bot(`@${OWNER}, possiedi:\n- una ghianda [C] x3`, { chat: DM });
    // A title after the addressee; a refusal with its count, but not one without.
    p.owner('/inventario');
    p.bot(`@${OWNER} il fornaio, possiedi:\n- un sasso [C] x1`, { chat: DM });
    p.owner('/dai lucia_b 3 ghianda');
    p.bot('non ne hai abbastanza, ne possiedi solo 2.', { chat: DM });
    p.owner('/mostra corda');
    p.bot(`@${OWNER}, non hai niente del genere`, { chat: DM });
    p.owner('/usa perla');
    p.bot('una perla deve raffreddarsi ancora per 2 minuti prima di poterla usare', { chat: DM });
    // Not in the group, nor another sender's, nor a command too old.
    p.bot(`@${OWNER}, possiedi:\n- un sasso [C] x1`);
    p.account.hear({
      chat: DM,
      senderUsername: 'lucia_b',
      time: p.kit.clock.now(),
      text: `@${OWNER}, possiedi:`,
    });
    p.owner('ciao');
    p.kit.runUntil(T0 + 3 * MIN);
    p.bot(`@${OWNER}, possiedi:\n- una perla [R] x1`, { chat: DM });
    expect(p.replies.map((e) => [e['query'], e.type])).toEqual([
      ['/inventario C', 'inventorybot.inventory'],
      ['/inventario', 'inventorybot.inventory'],
      ['/dai lucia_b 3 ghianda', 'inventorybot.miss'],
      ['/mostra corda', 'inventorybot.miss'],
      ['/usa perla', 'inventorybot.itemCooldown'],
      [null, 'inventorybot.inventory'],
    ]);
    // The context, then the grammar's fields, flat.
    expect(p.replies[0]).toEqual({
      type: 'inventorybot.inventory',
      t: T0,
      instance: 'inventorybot',
      chat: DM,
      query: '/inventario C',
      self: OWNER,
      selfId: OWNER_ID,
      filtered: true,
      truncated: false,
      items: [{ name: 'una ghianda', rarity: 'C', usable: false, qty: 3 }],
    });
    expect(p.replies[2]).toMatchObject({ reply: 'dai_not_enough', owned: 2 });
    expect(p.replies[4]).toMatchObject({ item: 'una perla', action: 'use', remaining: 120 });
    // Every one as its kind's schema says, no field more nor fewer.
    const schemas = parseManifest(inventorybotPlugin.manifest).events ?? {};
    for (const e of p.replies) {
      const { type, t: _, instance: __, ...payload } = e;
      expect((schemas[type] as z.ZodObject).strict().safeParse(payload).success, type).toBe(true);
    }
  });

  it('reads the /esporta file its message carries, and logs one that came without its text', async () => {
    const p = await runParser();
    const caption = `Inventario di @${OWNER}, al 2026/11/06 12:00:00`;
    const document = { name: 'file.txt', mime: 'text/plain', size: 30 };
    p.owner('/esporta');
    p.bot(caption, { chat: DM, document: { ...document, skipped: 'size' } });
    p.bot(caption, { chat: DM, document: { ...document, text: '2x\tuna perla\t[C]\r\n' } });
    p.bot(caption, { chat: DM });
    expect(p.replies.map(({ type, chat, query, ...fields }) => [type, query, fields])).toEqual([
      [
        'inventorybot.inventory',
        '/esporta',
        expect.objectContaining({
          filtered: false,
          truncated: false,
          exported: true,
          items: [{ name: 'una perla', rarity: 'C', usable: false, qty: 2 }],
        }),
      ],
    ]);
    expect(p.lines.filter((l) => l.includes('without its text'))).toEqual([
      expect.stringContaining('file.txt, text/plain, 30 bytes) came without its text (size)'),
    ]);
    // What the file listed is known: a drop that ends with it is sure.
    p.bot(`@${OWNER}, ${S}una perla [C]!`, { chat: DM });
    p.holdOver();
    expect(p.outcomes()).toMatchObject([{ item: 'una perla', sure: true }]);
  });

  it('tells the owner of the lines of a listing it could not read, once, and never played back', async () => {
    const p = await runParser();
    const caption = `Inventario di @${OWNER}, al 2026/11/06 12:00:00`;
    const file = '1x\tun sasso\t[C]\r\n1x\tun dado di legno\t[X][?]\r\n2x\tuna perla\t[R]\r\n';
    const document = { name: 'file.txt', mime: 'text/plain', size: 60, text: file };
    p.owner('/esporta');
    p.bot(caption, { chat: DM, document });
    p.owner('/inventario');
    p.bot(`@${OWNER}, possiedi:\n- un sasso [C] x1\n- una perla [R][?] x2`, {
      chat: DM,
      playback: true,
    });
    p.bot(`@${OWNER}, possiedi:\n- un sasso [C] x1`, { chat: DM });
    expect(p.replies.map((e) => [e['query'], e['items'], e['unreadable']])).toEqual([
      [
        '/esporta',
        [
          expect.objectContaining({ name: 'un sasso' }),
          expect.objectContaining({ name: 'una perla' }),
        ],
        1,
      ],
      ['/inventario', [expect.objectContaining({ name: 'un sasso' })], 1],
      ['/inventario', [expect.objectContaining({ name: 'un sasso' })], undefined],
    ]);
    expect(p.kit.core.notices().filter((n) => n.kind === 'unreadable')).toEqual([
      expect.objectContaining({
        level: 'warning',
        node: 'inventorybot',
        text: "/esporta: InventoryBot's reply has 1 line the grammar could not read, skipped",
        detail: { chat: DM, command: '/esporta', lines: ['1x\tun dado di legno\t[X][?]'] },
      }),
    ]);
    // A listing past the answer window of the owner's last command: it answers none.
    p.kit.runUntil(p.kit.clock.now() + 3 * MIN);
    p.bot(`@${OWNER}, possiedi:\n- un sasso [C] [nuovo]\n- una perla [R][?] x2`, { chat: DM });
    expect(p.kit.core.notices().filter((n) => n.kind === 'unreadable')[1]).toMatchObject({
      text: "a listing: InventoryBot's reply has 2 lines the grammar could not read, skipped",
      detail: { command: 'a listing' },
    });
  });

  it('marks a reply read from a message played back, as the turns are marked', async () => {
    const p = await runParser();
    p.owner('/inventario', { playback: true });
    p.bot(`@${OWNER}, possiedi:\n- un sasso [C] x1`, { chat: DM, playback: true });
    p.bot(`@${OWNER}, ${S}una perla [C]!`, { chat: DM, playback: true });
    p.owner('/inventario');
    p.bot(`@${OWNER}, possiedi:\n- un sasso [C] x2`, { chat: DM });
    expect(p.replies.map((e) => [e['query'], e['playback']])).toEqual([
      ['/inventario', true],
      ['/inventario', undefined],
    ]);
    expect(p.replies[1]).not.toHaveProperty('playback');
    expect(p.events.map((e) => e['playback'])).toEqual([true]);
  });

  it("resolves the owner's guesses by what it learns since, from any message it reads", async () => {
    const p = await runParser();
    const S2 = 'sotto il ponte del canale trovi ';
    const STECCO = 'lo stecco di legno di un ghiacciolo';
    p.bot(`@${OWNER}, ${S2}${STECCO} [N] [usabile]!`, { chat: DM });
    // Another player's guess is not the owner's: never resolved for them.
    p.bot(`@lucia_b, ${S}una corda di canapa [C]!`);
    p.kit.runUntil(T0 + MIN);
    // Another player's listing in the group, played back, names the item.
    p.bot(`@lucia_b, possiedi:\n- ${STECCO} [N] x1\n- una corda di canapa [C] x1`, {
      playback: true,
    });
    const resolved = p.replies.filter((e) => e.type === 'inventorybot.resolved');
    expect(resolved).toEqual([
      {
        type: 'inventorybot.resolved',
        t: T0 + MIN,
        instance: 'inventorybot',
        chat: DM,
        guess: 'un ghiacciolo',
        item: STECCO,
        raw: `${S2}${STECCO}`,
        rarity: 'N',
        tags: ['usabile'],
        date: T0,
        playback: true,
      },
    ]);
    // Settled once: nothing more to tell, and the sentence learned from it.
    p.bot(`@${OWNER}, ${S2}un sasso [C]!`, { chat: DM });
    p.holdOver();
    expect(p.replies.filter((e) => e.type === 'inventorybot.resolved')).toHaveLength(1);
    expect(p.outcomes().at(-1)).toMatchObject({ item: 'un sasso', sure: true });
  });

  it('resolves a guess by a seed, and forgets those a whole inventory counted', async () => {
    const p = await runParser();
    const raw = 'un vecchio pescatore ti saluta dal molo e ti lancia una perla';
    p.bot(`@${OWNER}, ${raw} [C]!`, { chat: DM });
    p.kit.runUntil(T0 + MIN);
    expect(await p.act('seed', { items: ['una perla'], prefixes: [] })).toEqual({
      output: { items: 1, prefixes: 0 },
    });
    expect(p.replies.filter((e) => e.type === 'inventorybot.resolved')).toMatchObject([
      { t: T0 + MIN, guess: 'una perla', item: 'una perla', date: T0 },
    ]);
    // Two guesses; a filtered listing forgets neither, a whole one both, unresolved.
    const told = () => p.replies.filter((e) => e.type === 'inventorybot.resolved').length;
    const x = 'mentre conti le nuvole dal tetto del forno ti cade in mano ';
    const y = 'sotto il ponte del canale trovi ';
    p.bot(`@${OWNER}, ${x}lo stecco di legno di un ghiacciolo [R]!`, { chat: DM });
    p.bot(`@${OWNER}, ${y}una spada di legno, piccola ma robusta [R]!`, { chat: DM });
    p.owner('/inventario C');
    p.bot(`@${OWNER}, possiedi:\n- una perla [C] x1`, { chat: DM });
    p.bot(`@lucia_b, ${x}una perla [C]!`);
    expect(told()).toBe(2);
    p.owner('/inventario');
    p.bot(`@${OWNER}, possiedi:\n- una perla [C] x1`, { chat: DM });
    p.bot(`@lucia_b, ${y}una perla [C]!`);
    expect(told()).toBe(2);
  });

  it('runs on a saved graph as the instance runs it, on the node it had in game-bots', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inventorybot-'));
    try {
      const graph = {
        version: 2,
        nodes: [
          { id: TELEGRAM_USER, plugin: TELEGRAM_USER, account: `telegram:${OWNER}` },
          // A node saved while it named its commands: its config is ignored.
          { id: 'inventorybot', plugin: 'inventorybot', config: { commands: ['/avventura'] } },
        ],
        edges: [
          {
            from: `${TELEGRAM_USER}.chat`,
            to: 'inventorybot.chat',
            type: 'chat-in',
            reads: [DM],
            senders: [DM, 'me'],
          },
        ],
      };
      fs.writeFileSync(path.join(dir, 'graph.json'), JSON.stringify(graph));
      const account = new FakeConnector({ account: `telegram:${OWNER}` });
      const turns: unknown[] = [];
      const clock = new VirtualClock(T0);
      const core = new Core({
        clock,
        graphFile: new GraphFile(dir),
        record: (r) => {
          if (r.type === 'inventorybot.turn') turns.push(r['outcome']);
        },
      });
      core.register(fakeConnectorPlugin(TELEGRAM_USER, account), inventorybotPlugin);
      await core.start();
      expect(core.graphProblems()).toEqual([]);
      expect(core.status().every((s) => s.state === 'running')).toBe(true);
      account.open();
      account.hear({
        chat: DM,
        senderUsername: 'InventoryBot',
        time: T0,
        text: `@${OWNER}, ${S}un sasso [C]!`,
      });
      clock.advance(HOLD_MS);
      expect(turns).toMatchObject([{ kind: 'gain', item: 'un sasso', sure: false }]);
      await core.stop();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
