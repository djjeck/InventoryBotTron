/**
 * The `inventorybot` parser on the owner's faked Telegram account, in MegaBotTron1999's dev kit:
 * what it publishes, drifts and offers. As MegaBotTron1999's own `test/parser-run.ts`, with an
 * owner of the invented universe (scripts/universe.md), `mario_r`.
 */
import { TELEGRAM_USER } from '@megabottron1999/connectors/plugins/telegram-user.ts';
import {
  type BusEvent,
  definePlugin,
  DevKit,
  FakeConnector,
  fakeConnectorPlugin,
  type Heard,
} from '@megabottron1999/core';
import { HOLD_MS } from '@megabottron1999/turns/turn-parser.ts';
import { inventorybotPlugin } from '#src/plugins/inventorybot.ts';
import { inventorybotStatePlugin } from '#src/plugins/inventorybot-state.ts';

export const T0 = Date.parse('2026-11-06T12:00:00Z');
export const MIN = 60_000;
export const OWNER = 'mario_r';
/** The owner's Telegram id, as the account knows it (MegaBotTron1999's D167). */
export const OWNER_ID = '5000042';
export const DM = '@InventoryBot';
export const GROUP = '-1001000000001';

/** A node that sends commands to the bot's private chat, as a script does: `outbox('chat')`. */
export const SENDER = 'sender';
const senderPlugin = definePlugin({
  manifest: {
    id: SENDER,
    kinds: ['actor'],
    description: 'sends the owner’s commands',
    outputs: { chat: { type: 'chat-out', network: 'telegram' } },
  },
  create: () => ({}),
});

/**
 * The parser, its edge reading the group too, from every sender; `documents`, what its store
 * starts with. With `sender`, a node (`SENDER`) whose live edge sends to the private chat with the
 * bot and to the group; with `state`, the `inventorybot-state` node on it.
 */
export async function runParser(
  documents?: Record<string, unknown>,
  o: { sender?: boolean; state?: boolean } = {}
) {
  const plugin = inventorybotPlugin;
  const id = plugin.manifest.id;
  const account = new FakeConnector({ account: `telegram:${OWNER}`, selfId: OWNER_ID });
  const events: BusEvent[] = [];
  const replies: BusEvent[] = [];
  const lines: string[] = [];
  const kit = new DevKit({
    start: T0,
    plugins: [
      fakeConnectorPlugin(TELEGRAM_USER, account),
      plugin,
      ...(o.sender === true ? [senderPlugin] : []),
      ...(o.state === true ? [inventorybotStatePlugin] : []),
    ],
    ...(documents === undefined ? {} : { documents: { [id]: documents } }),
    graph: (defaults) => ({
      ...defaults,
      edges: [
        ...defaults.edges
          .filter((e) => e.from !== `${SENDER}.chat`)
          .map((e) => {
            if (e.to !== `${id}.chat`) return e;
            // From every sender: the adventure's queue hears every player's /avventura there.
            const { senders: _, ...edge } = e as typeof e & { senders?: unknown };
            return { ...edge, reads: [...(e.reads as string[]), GROUP] };
          }),
        ...(o.sender === true
          ? [
              {
                from: `${SENDER}.chat`,
                to: `${TELEGRAM_USER}.chat`,
                type: 'chat-out' as const,
                sends: [DM, GROUP],
              },
            ]
          : []),
      ],
    }),
    print: (line) => void lines.push(line),
    record: (r) => {
      if (r.type.endsWith('.turn')) events.push(r as BusEvent);
      else if (r.type.startsWith(`${id}.`)) replies.push(r as BusEvent);
    },
  });
  await kit.start();
  account.open();
  let n = 1000;
  /** A message of the bot, in the group unless it says otherwise. */
  const bot = (text: string, m: Partial<Heard> = {}): void =>
    account.hear({
      chat: GROUP,
      senderUsername: 'InventoryBot',
      time: kit.clock.now(),
      id: String(n++),
      text,
      ...m,
    });
  const read = (name: string): unknown => {
    const r = kit.core.controls.read(id, name);
    return 'value' in r ? r.value : r;
  };
  const act = (name: string, input: unknown) => kit.core.controls.act(id, name, input);
  const outcomes = () => events.map((e) => e['outcome'] as Record<string, unknown>);
  const drift = () => kit.core.drift().find((d) => d.parser === id);
  /** A command of the owner's, in private unless it says otherwise. */
  const owner = (text: string, m: Partial<Heard> = {}): void =>
    account.hear({ chat: DM, senderUsername: OWNER, own: true, time: kit.clock.now(), text, ...m });
  /** A message of another player's, `who`, in the group. */
  const player = (who: string, text: string): void =>
    account.hear({
      chat: GROUP,
      senderUsername: who,
      time: kit.clock.now(),
      id: String(n++),
      text,
    });
  /** Lets the hold of the bot's messages that pair with no send end (MegaBotTron1999's D248). */
  const holdOver = (): void => kit.runUntil(kit.clock.now() + HOLD_MS);
  return {
    kit,
    account,
    bot,
    owner,
    player,
    read,
    act,
    events,
    replies,
    lines,
    outcomes,
    drift,
    holdOver,
  };
}
