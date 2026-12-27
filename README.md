# InventoryBotTron

The game logic of the Telegram game [@InventoryBot](https://t.me/InventoryBot), as plain TypeScript
packages that depend on nothing, and the
[MegaBotTron1999](https://github.com/djjeck/MegaBotTron1999) modules built on them. The
[InventoryBot wiki](https://github.com/djjeck/inventorybot-wiki) reads a player's exports with the
same packages.

| Path                                           | What it is                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`docs/bot-protocol.md`](docs/bot-protocol.md) | InventoryBot's protocol: the game's concepts, its commands and the grammar of every reply. The grammar's specification.                                                     |
| `packages/grammar`                             | InventoryBot's reply grammar: classify a reply, resolve a drop's item, strip titles. The module `inventorybot-grammar`, which provides `@inventorybottron/grammar`.         |
| `packages/state`                               | InventoryBot's player state: the owner's inventory and history, kept one reply at a time. The module `inventorybot-player-state`, which provides `@inventorybottron/state`. |
| `modules/inventorybot`                         | The module `inventorybot`: the `inventorybot` parser plugin, which reads the owner's adventures live and learns the game as it reads.                                       |

The repository ships no game content: no item, recipe or place of the game, no flavour text and no
real username. What a bot knows of the game it learns by playing, into its own store
([CLAUDE.md](CLAUDE.md), "Game content").

## Installing in MegaBotTron1999

On the Modules page, paste `https://github.com/djjeck/InventoryBotTron`: it lists
`inventorybot-grammar` (at `packages/grammar`), `inventorybot-player-state` (at `packages/state`,
which imports the grammar) and `inventorybot` (at `modules/inventorybot`, which imports both).
Install the three, and restart. A module that imports `@inventorybot-wiki/grammar` must move to
`@inventorybottron/grammar` first ([its changelog](packages/grammar/CHANGELOG.md)).

The `inventorybot` node reads the owner's own Telegram account (`telegram-user`): its edge reads the
private chat with the bot, and the game's group if the owner plays there. It publishes the owner's
adventures as `inventorybot.turn`, and each private reply as an event of its kind
(`inventorybot.inventory`, `inventorybot.craft`, `inventorybot.itemInfo`, …), and these events
answer the owner's commands (since 0.9.0, which needs MegaBotTron1999 0.1.21 or later; 0.10.0 needs
the release after 0.1.41, with its D141): a script that sends a command through the owner's account
learns whether the bot did it or refused it, and why. Since 0.11.1, which needs MegaBotTron1999
0.1.125 or later (its D248), the owner's adventure in the group is answered too: the bot's drop that
names them answers it, though it is no Telegram reply; since 0.11.3, so do the bot's fixed replies
that name the owner there (published as in private), and its cooldown, which names nobody, paired by
the order of every player's `/avventura` in the group (the edge must then deliver every sender
there). Every event, its fields, the command answers and the bot's replies that refuse a command are
in the module's [README](modules/inventorybot/README.md).

## The player state

The module's second plugin, `inventorybot-state`, keeps the owner's state at the game from what the
`inventorybot` node reads: the inventory (each item's count, whether it is exact, its rarity and
tags), the items seen and used, the recipes made, the places, the Pakkomon, and the latest drops. In
the graph editor, add an `inventorybot-state` node and bind its two inputs, both required: `events`
to the `inventorybot` node's events output (an `events` edge from `inventorybot.events` to
`inventorybot-state.events`), and, since 0.10.0, `parser` to the `inventorybot` node's interface (an
`interface` edge from `inventorybot.interface` to `inventorybot-state.parser`: the sends a shell
player tells the state of, handed on to the parser). In the graph file:

```json
{
  "nodes": [
    {
      "id": "inventorybot-state",
      "plugin": "inventorybot-state",
      "config": { "pin": ["inventory.held", "drops.latest"] }
    }
  ],
  "edges": [
    { "from": "inventorybot.events", "to": "inventorybot-state.events", "type": "events" },
    { "from": "inventorybot.interface", "to": "inventorybot-state.parser", "type": "interface" }
  ]
}
```

Its config is `pin` alone, the paths of the state its panel draws first, the first two making the
line on its card; without one it pins `inventory.held` (how many items the owner holds) and
`drops.latest` (the latest drops). A fresh node reads the whole event log, so it starts from every
drop and reply the parser has published. The inventory is exact after a whole `/inventario` (or
`/collezioni`) in the private chat, or an `/esporta`, whose file the parser reads live, when the
grammar read every line of it, and each section's freshness says how far it is from its last whole
listing: a drop or a use is a change known exactly, a drop whose item the parser guessed an
uncertain one, counted under its guess until the parser learns the item (from any message it reads,
any player's) and tells it as `inventorybot.resolved`, when the state moves the count to the item.
Other nodes read it through its interface: `state.get({ path })`, `state.freshness({ section })`,
`state.count({ name })` and `state.held()`.

**Playing the adventure: the shell's `player`.** Since 0.10.0 (MegaBotTron1999's D141, after its
0.1.41), a parser only reads, and the owner's readiness is a state's: `inventorybot-state` keeps
when `/avventura` may go again (the section `readiness`), the bot's rest as the parser's turns state
it (15 minutes after a drop, a "too soon"'s own wait), and offers the contract a shell `player`
binds to: `state.ready()`, `state.commands()`, `state.bot()` and `actions.sent`. A `player` playing
InventoryBot binds its `state` input to the `inventorybot-state` node's interface, not the parser's:
an `interface` edge from `inventorybot-state.interface` to the player node's `state` input
(`<player>.state`). Nothing in this repository plays: the player is the shell's, in the owner's
graph.

It also tells what happened, so that a small script reacts to the game without comparing states:
`inventorybot-state.gained`, `{ item, sure, qty, exact }`, one per item the owner gains (an
adventure drop, sure or guessed, the lucky adventure's prize, a gift, a craft's output, what a
`/usa` gives), with how many of it they hold after and whether that count is exact; for a drop whose
item the parser guessed, `sure` is false and `item` is the guess. A listing, an `/esamina`, a
`/mostra`, a `/ricetta` or a `/dai` only observes the inventory and gains nothing, and neither does
the lottery or a Pakkomon fight. The state's events announce new facts, never corrections of past
ones: a guess the parser resolves later is not told again by the state (a script that needs it
listens to the parser's `inventorybot.resolved`). It is news only: nothing is told of what the node
catches up on at start, nor of a message the account caught up on after downtime. Bind a script
node's events input to the `inventorybot-state` node's events output (the namespace
`inventorybot-state`) and react to `inventorybot-state.gained`.

The owner hears it too, without a script: in MegaBotTron1999's periodic summary (its `owner-notice`
node), the `inventorybot-state` node adds a line of what it told gained since the last summary,
`N items gained, M new` (new: items held for the first time), and nothing when it told no gain.

## Seeding the parser

The `inventorybot` node starts knowing nothing of the game, and is sure of a drop's item only once
it has seen the item listed (an `/inventario`, a recipe, a craft, a `/mostra`) or the drop's
sentence before a known item. To start from what the owner's own history teaches, seed it from their
Telegram Desktop exports: the private chat with the bot and the groups where it plays, in HTML
(Telegram Desktop → the chat's menu → _Export chat history_ → HTML; media can all be left out, but
_Files_ keeps `/esporta`'s inventory file, which the seed reads too). Keep the exports and the seed
outside this repository:

```sh
node scripts/seed-knowledge.ts ~/exports/ChatExport_2026-11-12 ~/exports/ChatExport_Group > ~/seed.json
```

It reads every message of the bot, in order, as the node reads them live, prints the seed
(`{"items": [...], "prefixes": [...]}`) on stdout and a summary on stderr, and writes nothing. Then
send it to the node's action `seed`, which adds it to what the node knows and answers how many items
and prefixes were new: on the web UI's Plugins page (the node `inventorybot`, its action `seed`, the
file's content as its input), or from the host, through the control API on the container's loopback,
with the image's own Node.js, `<container>` being the name of the instance's container:

```sh
docker exec -i <container> node -e '
  fetch("http://127.0.0.1:8081/plugins/inventorybot/actions/seed", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: require("fs").readFileSync(0, "utf8"),
  }).then(async (r) => {
    console.log(r.status, await r.text());
    if (!r.ok) process.exitCode = 1;
  });
' < ~/seed.json
```

The seed goes through the command's standard input, so nothing is copied into the container. It
prints the answer's status and body whatever they are: on a refusal, the API's own message says why
(a `400` with what the input lacked, a `404` without a running `inventorybot` node), where
`wget -qO-` would print only `server returned error`.

## Developing

Node.js 24 (`.nvmrc`). `git submodule update --init` (MegaBotTron1999, in `vendor/`), `npm install`,
then `npm run validate` after every change: formatting, lint, the game-content check
(`check:universe`), the modules' version locks (`check:locks`; `npm run stamp` after a version
bump), types and the tests with coverage. See [CLAUDE.md](CLAUDE.md).

## Licence

MIT, see [LICENSE](LICENSE).
