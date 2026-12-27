# Changelog of the `inventorybot-grammar` module

The module's version follows its entry's API (`src/index.ts`), not any repository's releases
(InventoryBotTron's CLAUDE.md, "Versions").

## 0.5.0 (2026-12-27)

- **The `[#]` tag is read** (issue #4). Some items carry `[#]` right after their rarity or their
  `[usabile]`, with no space (`[N][#]`, `[U][#]`, `[X] [usabile][#]`). The `/esporta` file's line
  and the listing's line did not accept it: the file's line was taken for the start of a multi-line
  name and swallowed every line after it, and a listing's line merged with the next item's. Every
  reader of an item's tags accepts it now (the file, a listing, a drop, `/mostra`, `/esamina`, a
  `/usa`'s inline items, a Pakkomon sphere's, and a Pakkomon's prize, which read it after the rarity
  already), and the name never includes it. Its meaning is unconfirmed (docs/bot-protocol.md 2.2);
  nothing keeps it.
- **A line it cannot read is skipped and counted, never swallowed.** A line of the file with its
  three fields, or a listing's `- ` line that ends in a bracketed tag or ` xN`, whose tags it does
  not know, is skipped and starts no multi-line name; so are the lines of a name it closes, of a
  name in the file that a new item's line leaves open, and of a name still open at the end (a
  listing dropped those before). **Added:** the inventory event's `unreadable`, the number of lines
  skipped (absent when every line was read), and the entry's `unreadableLines(text, query, file?)`,
  the lines themselves, as written.

## 0.4.0 (2026-11-13)

- **The entry exports what a reader of the player's state needs**, so that the player state
  (`@inventorybottron/state`, a module of its own) imports the grammar by its contract rather than
  its internal files: the inventory commands (`INVENTORY_COMMANDS`, `INVENTORY_LIST_COMMANDS`),
  shaped items (`unshaped`, `shapeOf`, `shapeGiven`), Pakkomon as items (`PAKKOMON`, `pakkomonItem`)
  and the text helpers (`codePointLength`, `compareCodePoints`, `sliceCodePoints`, `splitWords`,
  `stripEndChars`, `stripWs`, `WS_CLASS`). Nothing else changes.

## 0.3.1 (2026-11-12)

- The grammar's specification, `docs/bot-protocol.md`, moved from the InventoryBot wiki to
  InventoryBotTron ([docs/bot-protocol.md](../../docs/bot-protocol.md)), and the entry's comment
  names it there. No change to what the entry exports or means.

## 0.3.0 (2026-11-12)

- **Breaking: the module moved, and its import name changed.** It now lives in
  [InventoryBotTron](https://github.com/djjeck/InventoryBotTron) (`packages/grammar`), and it
  provides `@inventorybottron/grammar` instead of `@inventorybot-wiki/grammar`. Its id is still
  `inventorybot-grammar`, so an install from InventoryBotTron replaces the InventoryBot wiki's in
  place. A module that imports it changes its imports to the new name and its `imports` range to
  `^0.3.0`; until it does, it must keep the wiki's install (0.2.0), since MegaBotTron1999 refuses a
  module whose import no installed module provides.
- No change to what the entry exports or means. The sources are those of the InventoryBot wiki at
  commit `1ca8615` (djjeck/inventorybot-wiki), with comments that named real game content made
  generic.

## 0.2.0 and before

In the InventoryBot wiki's history (`packages/grammar`, up to commit `1ca8615`).
