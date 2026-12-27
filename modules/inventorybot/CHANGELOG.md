# Changelog of the `inventorybot` module

The module's version follows what it offers an instance (its plugin, the plugin's events, config and
interface), not any repository's releases (InventoryBotTron's CLAUDE.md, "Versions").

## 0.12.0 (2026-12-27)

- **The `[#]` tag no longer breaks a listing or the `/esporta` file** (issue #4, grammar 0.5.0). A
  file line ending in `[X][#]` stopped the reading, and the state, taking the file for the whole
  inventory, set every item after it to 0; a listing's `[U][#]` line merged with the next item's.
  Both read every line now. Run `/esporta` once after updating to set the state right.
- **A line the grammar cannot read is counted, and leaves the state alone.**
  `inventorybot.inventory` carries `unreadable`, the number of lines it skipped (absent when it read
  every line). Such a listing is no whole inventory: `inventorybot-state` sets the items it lists
  and leaves the others as they were (state 0.2.1), its freshness a `delta`, not a `snapshot`, and
  the parser forgets no guess for it.
- **The owner is told.** For each of the owner's replies with such lines, never for one played back,
  the parser raises the notice `unreadable`, a warning, which `owner-notice` tells: the command and
  the number of lines skipped, and in its `detail` `{ chat, command, lines }`, the lines as the bot
  wrote them, to report the new format.
- Imports `@inventorybottron/grammar` `^0.5.0` and `@inventorybottron/state` `^0.2.1`: update the
  three modules together.

## 0.11.3 (2026-12-09)

- **A fixed reply that answers the owner's send in a group is published** (issue #3, part A). The
  parser published the bot's replies of the private chat only, so a reply in a group that its
  pairing (0.11.1) paired with the owner's send (the group's restriction of 0.11.2, an error, …)
  came out as the shell's `inventorybot.reply` alone, which no answer declares: a command a node
  sent there through the outbox settled `unanswered`, and the owner was told so. Such a reply is the
  owner's: it is now published as its kind, exactly as in private (`inventorybot.miss`, …, `chat`
  the group, `query` the command it answers), as the turn parser reads it, so that the core settles
  the send with it through the existing declarations, and `inventorybot-state` applies it as it does
  a private one. A group's reply that answers no send of the owner's stays unpublished.
- **The adventure's cooldown in a group is paired by order** (issue #3, part B,
  `src/adventure-queue.ts`). Its "Troppo presto, devi riposare ancora per …" names nobody, so the
  owner's `/avventura` it refused stayed unanswered. The parser now keeps, per group, every player's
  `/avventura` the bot may answer (bare or addressed to it), each with its sender and time, from the
  group's messages and the sends a player tells it, and gives a cooldown the oldest command of a
  known player (one the bot has named in that chat, and whose last `/avventura` did not go
  unanswered since) sent at most five seconds before it; the owner's, it answers their send, read as
  a "too soon" with its wait, as in private, and the readiness records it. A drop takes its player's
  oldest command. The order and the bounds were measured on group exports (the issue); the rule held
  for 99.95–99.98% of 21.7k cooldowns. It needs the group's edge to deliver every sender (the
  module's README). No event, field, config or interface changes.

## 0.11.2 (2026-12-09)

- **The group's restriction answers the owner's command there.** The bot's reply in a group that
  bans adventures, inventories and recipe lists ("…in questo gruppo non sono consentite avventure,
  inventari e liste di ricette.", the grammar's `group_restricted`) was read but declared nowhere,
  so the pairing (0.11.1) found no command it answers: the owner's `/avventura` there stayed
  unanswered and a player waited its whole answer window. It is now declared among the bot's fixed
  replies (`MISS_ANSWERS`), refused with `restricted`, for the commands the grammar names for it
  (`/avventura`, `/inventario`, `/ricetta`): naming the owner, it answers their oldest unanswered
  send there of one of them (the shell's `inventorybot.reply`, with `command` and `answer`), and the
  readiness records the answer; another player's, or one naming nobody, answers none. Only the
  private chat's replies are published, so in a group it is still no declared answer event: a
  command a node sent there through the outbox settles `unanswered`, as before (until 0.11.3, which
  publishes it). No event, field, config or interface changes.

## 0.11.1 (2026-12-08)

- **The owner's adventure in a group is answered** (MegaBotTron1999's D248, its #127). The bot
  answers there with a plain message that names the player, never a Telegram reply, and the shell
  paired a message with a send only by reply or, in private, as the first after it: the owner's
  `/avventura` in a group was never answered, its turn carried no `answer`, the readiness kept an
  old answer and a player waited its whole answer window. The parser now declares its pairing
  (`pair`, `src/pairing.ts`): in private, the shell's rule before (`firstInPrivate`); in a group, a
  message that opens by naming the owner (docs/bot-protocol.md §4), and is no `[W] `, `[N] ` or
  `[BAN] ` message (§5), answers the oldest unanswered send there, within the answer window, of a
  command it answers (`/avventura` for a drop). No event, field, config or interface changes.
- **Learned as heard.** The shell now holds a message that answers no send up to two seconds, for a
  send told late, before its parser reads it. What a message teaches, the guesses it resolves and
  its own drop's guess are still learned, told and kept as it is heard, before the reply that taught
  it; only its turn comes when the parser reads it.
- Needs MegaBotTron1999 0.1.125 or later; built against it.

## 0.11.0 (2026-11-26)

- **The owner's id on every reply event** (MegaBotTron1999's D167, its #80; this repository's #2).
  Each `inventorybot.<kind>` reply event carries `selfId`, the owner's Telegram id once the account
  knows it, beside `self`, their username: the key to the owner by, which a rename of their account
  keeps. The parser still knows InventoryBot by its username, which never changes. Needs
  MegaBotTron1999 0.1.69 or later (`Inbound.senderUsername`, `selfId()`); built against 0.1.70.

## 0.10.1 (2026-11-18)

- **No answer holds a command back** (MegaBotTron1999's D142, its #63). The shell's outbox keeps no
  game's cooldown any more: the turn parser's answers to `/avventura` carry no `retryAt`, and a "too
  soon" holds nothing back there; when the turn may go again is `inventorybot-state`'s readiness
  alone, which a shell `player` binds to. A script reads the wait the bot states in the answer's
  event (`a.event.retryAt`), as it did for an item's cooldown. Nothing of this module's changes but
  its docs: no event, field, config or interface. Built against MegaBotTron1999's commit `42efad5`
  (past 0.1.43); it runs on an older shell too.

## 0.10.0 (2026-11-17)

- **The owner's readiness is the state's** (MegaBotTron1999's D141, its #62; breaking). A parser now
  only reads: the shell's turn parser offers `actions.sent` alone, without the `state.rest` and
  `state.lastTurn` 0.9.0 listed, and its turn-actor is replaced by the shell's `player`, which binds
  to a state offering `state.ready`, `state.commands`, `state.bot` and `actions.sent`.
  `inventorybot-state` now declares `readiness` for InventoryBot's turn, `/avventura`, with no
  mechanics (the game has none for a player's other commands): the shell keeps the section
  `readiness` from the parser's events, the turn held for the bot's rest as its turns state it
  (`retryAt`), and the state offers that contract. Nothing else holds a command: the state knows no
  such fact.
- **A new required input,** `parser`, on `inventorybot-state`: bind it to the `inventorybot` node's
  interface (`inventorybot.interface` → `inventorybot-state.parser`), so that a player's sends reach
  the parser. A player of InventoryBot binds its `state` input to `inventorybot-state.interface`.
- **It applies the turn parser's `inventorybot.sent` and `inventorybot.reply` too,** to the
  readiness only, and `changed` names the section `readiness` when it moves (a turn's rest).
- **A second migration** adds the section to a state kept before, nothing known: the turn ready.
- **Needs the MegaBotTron1999 release after 0.1.41** (built against its commit `ff48ef4`): an older
  shell knows no `readiness` in a state's spec.

## 0.9.1 (2026-11-17)

- **Fix: `inventorybot-state.state.count` for an item named like an object's property.** Asked for
  `constructor`, `toString` or `__proto__`, it answered the object's own inherited value (a
  function) instead of a number, since it looked the name up without checking that the owner holds
  it. Items are named by players, so it now counts only the items held, and answers 0 for any other
  name. Nothing else changes: `state.held` and the state itself were already safe.

## 0.9.0 (2026-11-14)

- **Command answers.** The parser declares which of its events answer which of the owner's commands
  (MegaBotTron1999's command answers, its #59 and D98: its manifest's `answers`), so that a node
  that sends a command to the bot's private chat (a script's `await enqueue(…)`) learns whether the
  bot did it or refused it, and why: a listing, a card, a recipe, a craft, a `/mostra`, a `/dai`, a
  `/usa`, a `/viaggio` and the Pakkomon replies answer theirs `ok`; a recipe's missing ingredients,
  a failed use, a blocked `/viaggio`, an item's cooldown, a stunned Pakkomon and the bot's fixed
  refusals (`inventorybot.miss`, by their `reply`) answer `refused` with a reason (`missing`,
  `not_found`, `ambiguous`, `invalid`, `cooldown`, `untrusted`, `closed`, `restricted`, `error`);
  the turn parser's own answers to `/avventura` come first, unchanged. The module's README has the
  whole table. An item's cooldown and a stunned Pakkomon give no `retryAt` to the answer (it would
  hold every `/usa` back): their time is in the event.
- **New fields** (added, nothing removed): `inventorybot.itemCooldown` and
  `inventorybot.pakkomonStunned` carry `retryAt` (ms), `inventorybot.use` `failed`, and
  `inventorybot.recipeDetail` `examined` (an `/esamina`'s, not a `/ricetta` refused). The state
  ignores them.
- **Needs MegaBotTron1999 0.1.21 or later** (built against 0.1.21): an older shell refuses the
  manifest's `answers` key, and the plugin with it. Its turn parser's contract there is
  `state.rest`, `state.lastTurn` and `actions.sent` (D99): a turn actor bound to the node needs no
  rebinding, and the chat-in edge an older graph gave the actor is dropped as the graph loads. No
  edge, config or event of this module's changes.

## 0.8.0 (2026-11-14)

- **A line in the owner's summary.** The `inventorybot-state` node adds, after the state plugin's
  `N events applied`, what it told gained since the last summary, `N items gained, M new` (`M` the
  items held for the first time, `qty` 1; `, M new` left out at 0), and nothing when it told no
  gain, so a quiet window sends no summary. Its `gained` events are live gains only, so neither the
  catch-up at start nor a message played back counts. Kept in memory: a restart forgets the counts.
  Built against MegaBotTron1999 0.1.16; it needs 0.1.15 or later (its summary hook and `Tally`,
  D92). No edge, config or event changes.

## 0.7.0 (2026-11-13)

- **The parser resolves the owner's guesses, not the state** (breaking for the state's shape). The
  parser keeps the owner's drops whose item it guessed (at most 50, in its `knowledge` document)
  and, whenever any message it reads (any player's, in any chat it reads, played back or live) or a
  seed teaches it an item or a sentence that resolves one, publishes a new event,
  **`inventorybot.resolved`** (`{ chat, guess, item, raw, rarity, tags, date, playback? }`, `date`
  the drop's time in ms), before the reply that taught it. A whole inventory of the owner's (the
  `/esporta` file, or a complete unfiltered listing) forgets the guesses before it unresolved, since
  it counted them: the parser's form of the state's fix of issue #1. It now learns item names from a
  craft's output, a `/usa`'s items, a gift and a give too, as the state did.
- **The `inventorybot-state` node** applies `inventorybot.resolved` by moving the drop's count from
  the guess to the item, with the state package's new `resolved` event, and tells nothing of it in
  its own events: no `gained` and no event of its own (the state's events announce new facts, never
  corrections of past facts; `changed` still tells the sections changed). It keeps no
  `drops.pending` any more: its store's first migration takes it out of a kept state, so a
  `state.get({ path: 'drops.pending' })` finds nothing. Guesses that were pending in the state at
  the update are not carried to the parser: they stay counted under their guess until the next whole
  listing, so an `/esporta` after the update sets the inventory right.
- It imports the player state `^0.2.0`: **update `inventorybot-player-state` to 0.2.0 together with
  this version.** No edge needs rebinding: the new event is in the parser's namespace, which the
  state's `events` edge already binds. A script on `inventorybot-state.gained` is unchanged.

## 0.6.0 (2026-11-13)

- **One event type per kind of reply, instead of `inventorybot.reply`** (breaking). Each private
  reply of a kind the parser knows is published as `inventorybot.<kind>`, the grammar's event type
  in camel case (`inventorybot.inventory`, `.title`, `.itemInfo`, `.recipeDetail`, `.recipeList`,
  `.craft`, `.show`, `.use`, `.gift`, `.give`, `.travel`, `.location`, `.travelBlocked`,
  `.travelRequirement`, `.itemCooldown`, `.miss`, `.pakkomonRecord`, `.pakkomonReady`,
  `.pakkomonChallenge`, `.pakkomonStunned`, `.pakkomonFight`), with its own schema, so that the
  graph editor and a script's types know its fields: `{ chat, query, self?, playback?, ...fields }`,
  the grammar's fields flat beside the context instead of nested in `reply`. Besides the replies the
  state reads, it now publishes a refused `/viaggio` (`travelBlocked`, `travelRequirement`), an
  item's cooldown (`itemCooldown`) and every fixed reply of the bot (`miss`: help, refusals,
  not-found), not only a `/dai` refused with the count owned. Only the private chat's replies, all
  the owner's; the drops and the adventure's cooldown stay `inventorybot.turn`'s alone. The module's
  new README lists every event, and the bot's replies that refuse a command, with whether the
  grammar recognises each (for MegaBotTron1999's coming command answers, its issue #59).
- **The `inventorybot-state` node** applies the new events instead of `inventorybot.reply`. Its
  `events` input is bound to the parser's namespace, so **no edge needs rebinding**; a node that
  starts fresh after the update reads only the turns of the older log, not its `inventorybot.reply`
  events.
- **What a script must change:** a handler of `inventorybot.reply` listens to the kind's event
  instead and reads its fields at the top (`e.items`, not `e.reply.items`). A script on
  `inventorybot-state.gained` or `.changed` is unchanged.

## 0.5.0 (2026-11-13)

- **A new event, `inventorybot-state.gained`** (`{ item, sure, qty, exact }`): the state plugin
  tells each item the owner gains, one event per item, through MegaBotTron1999 0.1.7's
  `StateSpec.events` and `announce` (its D83), so that a script reacts to an item gained without
  comparing states. `qty` and `exact` are the item's holding after the gain; for a guessed drop
  `sure` is false and `item` the guess. A gain: an adventure drop, sure or guessed, a lucky drop, a
  gift, another player's give not already counted by its notice, a craft's output, each item a
  `/usa` adds. Not a gain: a listing, `/esamina`, `/mostra`, `/ricetta`, a `/dai` refused with the
  count owned, the lottery, a Pakkomon fight; a guess resolved later is not told again. Told live
  only: never for what the node catches up on at start, nor for a played-back message's event.
  `inventorybot-state.changed` is unchanged.

## 0.4.2 (2026-11-13)

- It imports the player state `^0.1.1`, in which a whole inventory (now the `/esporta` file too)
  settles the drops still pending, so that a guess resolved after it is not counted twice
  (InventoryBotTron's issue #1). Update `inventorybot-player-state` with it. No change to the
  plugins.

## 0.4.1 (2026-11-13)

- **The `/esporta` file is read live.** MegaBotTron1999 0.1.7's Telegram connectors download a
  message's text file (`Inbound.document`, its D82), so the parser reads the export beside its
  caption: published as `inventorybot.reply`, an `inventory` event with `exported: true`, every item
  the owner holds, which the player state takes as a whole listing; and its items learned, as an
  inventory's. A file that came without its text (too large, not text, not UTF-8, a failed download)
  leaves the caption alone, which tells nothing, as before, and is logged with why. No change to the
  events' shapes.

## 0.4.0 (2026-11-13)

- **`inventorybot.reply` marks history**: a reply read from a message played back (missed while the
  instance was down and delivered past the connector's grace, MegaBotTron1999's D83) carries
  `playback: true`, a new optional field, as the turn parser already marks `inventorybot.turn`. A
  state applies it, since it is the truth however late, and tells nothing of it in its own events; a
  script should check it before acting. A live reply has no `playback`. Built against
  MegaBotTron1999 0.1.7.

## 0.3.0 (2026-11-13)

- **A new plugin, `inventorybot-state`**: the owner's player state, kept by MegaBotTron1999's
  `statePlugin` from the `inventorybot` parser's `inventorybot.turn` and `inventorybot.reply`, with
  InventoryBotTron's reducer (`@inventorybottron/state`, which the module now imports, `^0.1.0`).
  Its sections are the package's (`owner`, `inventory`, `items`, `recipes`, `recipe_list`,
  `inventory_check`, `locations`, `pakkomon`, `shapes`, `drops`); a whole listing is a snapshot of
  the inventory, a guessed drop an uncertain change, kept pending and resolved in the reducer when a
  later event teaches its item. Its interface adds `count` and `held`; its `pin` defaults to
  `inventory.held` and `drops.latest`. Its one input, `events`, is bound to the parser's events
  (README, "The player state"). No change to the parser.

## 0.2.0 (2026-11-13)

- **A new event, `inventorybot.reply`** (`{ chat, query, self?, reply }`): each reply of the bot's
  in the private chat that lists, shows or moves the owner's items (an inventory, a title list, an
  item's card, a recipe and the recipe list, a craft, a `/mostra`, a use, a gift, a give, a `/dai`
  refused with the count owned), a place reached or shown, and their Pakkomon's records and fights,
  as the grammar reads it (`reply`) with the owner's last command there (`query`), for the player
  state. The `/esporta` file is not among them: the account gives its caption only (read since
  0.4.1).
- **A gain carries its drop's narrative**, `raw` (optional; none for the lucky adventure), from
  which a reader resolves a guess again once it knows more. Nothing else of `inventorybot.turn`
  changes: a node that reads it ignores the field.

## 0.1.2 (2026-11-13)

- It imports the grammar `^0.4.0`, whose entry exports more; it uses nothing new of it. No change to
  the plugin.

## 0.1.1 (2026-11-12)

- **The action `seed`**, which 0.1.0 already offered, is described: the owner adds to what the
  parser knows the items and drops' sentences of their own export, `{ items, prefixes }` as
  InventoryBotTron's `scripts/seed-knowledge.ts` prints them, merged with what it knows and bounded
  as the rest; it answers how many of each were new. The owner calls it from the Plugins page or the
  control API (InventoryBotTron's README, "Seeding the parser"). No change to the plugin.

## 0.1.0 (2026-11-12)

- **The `inventorybot` parser plugin, moved here** from the `game-bots` module of
  [RegnoTron](https://github.com/djjeck/RegnoTron) (its version 0.1.0), with the same plugin id, the
  same `inventorybot.turn` event (`{ chat, outcome }`, the outcome
  `{ kind: 'gain', bot, item, rarity, tags, sure }` or `{ kind: 'nothing', bot, reason, retryMs }`,
  or `unknown` for a message claimed and unread), the same contract (`state.rest`, `actions.sent`)
  and the same store, so that the node of a graph keeps running on its instance. It imports the
  grammar as `@inventorybottron/grammar` (`^0.3.1`).
- **It ships no knowledge of the game.** The sentence prefixes the plugin started with in
  `game-bots` are gone: it knows only what it reads. An inventory, a recipe, a craft, a `/mostra` or
  the lucky adventure teaches the items it lists; a drop that ends with a known item teaches its
  sentence, and one that starts with a known sentence its item, both `sure`. Any other drop is a
  guess (`sure: false`), cut where it parts from an earlier unknown drop of the same sentence, at an
  article, or after the last indefinite article; nothing is learned from it. The store's `knowledge`
  document keeps the unknown drops too (`unknown`, the latest 200); one without them, as `game-bots`
  wrote it, still reads.
