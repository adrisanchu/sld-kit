---
title: Authoring diagrams
description: Wire a whole diagram in one call with autoWire, or describe it declaratively with buildDocument - feeders, double bus bars and three-winding transformers.
llms: small
---

Adding bays one command at a time suits an editor. To create a diagram from data (a spreadsheet, a database, an LLM), place everything first and wire it in one call, or describe it and let [`buildDocument`](@core#buildDocument) do the rest.

## Place first, wire in one call

```ts
import { SldDocument, BusBar, Position, autoWire } from '@sld-kit/core';

const doc = new SldDocument({ name: 'My substation' }); // grid starts 0×0 and grows to fit
doc.addElement(new BusBar('bb-1', 'BB1', 0));
doc.addElement(new BusBar('bb-2', 'BB2', 2));
doc.addElement(new Position('p1', 'L1', 'line', 1, 0));
doc.addElement(new Position('p2', 'L2', 'transformer', 1, 1));

autoWire(doc);
```

[`autoWire`](@core#autoWire) adds every series connection each column needs (bar to bay, bay to bay) and, unless `externals: false`, the outgoing feeder for each [external-typed bay](@core#EXTERNAL_POSITION_TYPES). It never double-wires a link, so it can top up a partly wired document. It calls `doc.fitGrid()` first, so the result is valid by construction. It mutates directly: a construction step, not an undoable edit.

## Describe it

[`buildDocument`](@core#buildDocument) composes all of the above. Describe the bars, the columns of bays and each bay's feeder, and get back an auto-named, auto-sized, wired and **validated** document. It throws [`SldParseError`](@core#SldParseError) if the spec is inconsistent, and one [`DuplicateIdError`](@core#DuplicateIdError) listing every id clash before building anything.

```ts
const doc = buildDocument({
  meta: { name: 'My substation' },
  busbars: [
    { label: 'BB1', row: 0 },
    { label: 'BB2', row: 4 }
  ],
  bays: [
    {
      col: 0,
      positions: [
        { type: 'line', row: 1, feeder: { asset: 'line', label: 'FEEDER A' } },
        { type: 'central', row: 2 }, // auto-named central-1
        { type: 'line', row: 3, feeder: { asset: 'line', label: 'FEEDER B' } }
      ]
    }
  ]
});
```

- Positions are auto-named per type (`line-1`, `line-2`, …) unless you pass a `label`.
- Feeders are **explicit**: each hangs off the position it leaves from, so a column can carry several.
- Give a feeder an `id` for a stable connection id, for example one a composite links across two diagrams.
- Bus bars, positions and feeders all accept an optional `id` and an opaque `data` value.
- A position between two bars wires to both: that is how you express a double bus with a coupler.

## Where a feeder leaves

`feeder.tap` and `feeder.side` pin where a feeder leaves. `tap: 'below'` taps the row gap under its position (for example between the top and central breaker of a breaker-and-a-half diameter), and `side: 'left'` runs its lane on the left of the column. Omitted, the layout derives both.

`position.bars` lists extra bus bars (by `id` or `label`) a position also wires to, for a bay drawn on one side of a double bus bar:

```ts
buildDocument({
  busbars: [
    { label: 'JBP1', row: 1 },
    { label: 'JBP2', row: 2 }
  ],
  bays: [
    {
      col: 0,
      positions: [
        {
          type: 'line',
          row: 0,
          bars: ['JBP1', 'JBP2'],
          feeder: { asset: 'line', label: 'NORTH 1', direction: 'up', tap: 'above' }
        }
      ]
    }
  ]
});
```

## Three-winding transformers

A three-winding transformer is still **one feeder**. Its endpoint keeps the main far winding as its `label` and adds a `branch` for the third, with its own `id` and `label`:

```ts
{ type: 'transformer', row: 3, feeder: { asset: 'transformer3w', label: '220 kV', id: 'ATP1', branch: { label: '33 kV' } } }
```

TypeScript requires `branch` on a `transformer3w` feeder and rejects it on any other. The branch id is an external id like a feeder's: in a composite the main end can tie to the 220 kV diagram while the branch ties to a 33 kV one. [`connectionForExternalId`](@core#connectionForExternalId) finds the connection behind either kind of id.
