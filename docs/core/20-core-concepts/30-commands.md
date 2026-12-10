---
title: Commands
description: Every edit in @sld-kit/core is an undoable command run through a CommandStack; here are the commands, batching and snapshots.
---

Every mutation is a [`Command`](@core#Command) with `do` and `undo`, and a [`CommandStack`](@core#CommandStack) runs them:

```ts
const stack = new CommandStack();
stack.execute(new AddPositionCommand(Position.of({ type: 'line', label: 'L1', row: 1, col: 0 })), doc);
stack.undo(doc);
stack.redo(doc);
```

Because commands are the only mutators, the history is always complete. A command that fails (for example on a duplicate id) leaves the document unchanged and never enters the history.

## Grouping

[`BatchCommand`](@core#BatchCommand) runs several commands as **one** undo step: `do` in order, `undo` in reverse.

```ts
stack.execute(new BatchCommand('Two bays', [cmdA, cmdB]), doc);
```

For compound operations where per-step bookkeeping would be fragile (re-scaffolding, an import), [`SnapshotCommand`](@core#SnapshotCommand) swaps the whole document and restores it on undo.

## Notable commands

- [`AddPositionCommand`](@core#AddPositionCommand) wires a new bay into its column (the nearest element above and below, splitting any direct link it interrupts) and, for external bay types, spawns the outgoing feeder, all as one step.
- [`UpdateElementCommand`](@core#UpdateElementCommand) replaces an element's JSON: its label, its type, its state, its `data`.
- [`AddLaneCommand`](@core#AddLaneCommand) and [`RemoveLaneCommand`](@core#RemoveLaneCommand) insert or remove a row or column. Check [`laneRemovalBlocker`](@core#laneRemovalBlocker) first: it says why a lane can't go (`last`, `bar` or `occupied`).

Composites have their own commands (adding and moving children, drawing and naming lines, locking): see [Composite diagrams](/docs/core/guides/composite-diagrams/) and the [composite model reference](/docs/core/reference/composite-model/).

The full list is in the [Commands reference](/docs/core/reference/commands/).
