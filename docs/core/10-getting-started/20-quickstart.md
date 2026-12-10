---
title: Quickstart
description: Build a single-line diagram, edit it with undoable commands, save it as JSON and export it as an SVG, in a dozen lines of TypeScript.
---

This builds a small substation, edits it, saves it and exports it as an SVG. It runs the same in Node and in the browser.

```ts
/// file: quickstart.ts
import {
  SldDocument,
  BusBar,
  Position,
  CommandStack,
  AddPositionCommand,
  BatchCommand,
  Serializer,
  SvgExporter
} from '@sld-kit/core';

// 1. A document is a grid of rows × columns, with bus bars on whole rows.
const doc = new SldDocument({ name: 'My substation' }, { rows: 3, cols: 3 });
doc.addElement(new BusBar('bb-1', 'BB1', 0));
doc.addElement(new BusBar('bb-2', 'BB2', 2));

// 2. Commands are the only way to edit, so undo/redo is always complete.
const stack = new CommandStack();
stack.execute(new AddPositionCommand(new Position('p1', 'L1', 'line', 1, 1)), doc);
// The bay wires itself to the nearest element above and below (both bars).

stack.undo(doc); // removes the bay and its connections
stack.redo(doc); // puts them back

// Several commands as one undo step.
stack.execute(
  new BatchCommand('Two bays', [
    new AddPositionCommand(Position.of({ label: 'L2', type: 'line', row: 1, col: 0 })),
    new AddPositionCommand(Position.of({ label: 'L3', type: 'line', row: 1, col: 2 }))
  ]),
  doc
);

// 3. Save as JSON (validated and versioned)…
const json = Serializer.toJSON(doc);
const reopened = Serializer.fromJSON(json); // throws SldParseError on bad input

// 4. …and export a standalone SVG.
const svg = new SvgExporter().export(reopened);
```

> [!NOTE] Building the initial document with `doc.addElement` is fine: it is construction, before any history exists. Once a document is being edited, change it only through commands.

## Describe it instead

When you already know the whole layout, [`buildDocument`](@core#buildDocument) takes a declarative spec and returns a wired, named, sized and validated document:

```ts
import { buildDocument } from '@sld-kit/core';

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
        { type: 'central', row: 2 },
        { type: 'line', row: 3, feeder: { asset: 'line', label: 'FEEDER B' } }
      ]
    }
  ]
});
```

See [Authoring diagrams](/docs/core/guides/authoring/) for feeders, double bus bars and three-winding transformers.
