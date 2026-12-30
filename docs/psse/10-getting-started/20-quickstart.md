---
title: Quickstart
description: Read a small PSS/E case, turn it into diagrams and a grid, look at the issues, and export the grid as an SVG.
---

This opens an invented case of five buses: the "Example" substation, with a 400 kV and a 220 kV bus and a generator, and a neighbour on each side. Save it as `example.raw`:

```text
/// file: example.raw
0, 100.0, 33, 0, 1, 50.0
EXAMPLE GRID

1,'EXAMPLE 400', 400.0,3,1,1,1
2,'EXAMPLE 220', 220.0,1,1,1,1
3,'NORTH 400',   400.0,1,1,1,1
4,'SOUTH 220',   220.0,1,1,1,1
5,'EXAMPLE G1',   20.0,2,1,1,1
0 / END OF BUS DATA, BEGIN LOAD DATA
2,'1',1,1,1, 120.0, 30.0
0 / END OF LOAD DATA, BEGIN FIXED SHUNT DATA
0 / END OF FIXED SHUNT DATA, BEGIN GENERATOR DATA
5,'1', 300.0, 0.0
0 / END OF GENERATOR DATA, BEGIN BRANCH DATA
1,3,'1', 0.001, 0.010, 0.2, 900.0
2,4,'1', 0.004, 0.030, 0.1, 450.0
0 / END OF BRANCH DATA, BEGIN TRANSFORMER DATA
1,2,0,'1',1,1,1,0,0,2,'AT1',1
0.0005, 0.020, 100.0
1.0, 0.0, 0.0, 600.0
1.0, 0.0
1,5,0,'1',1,1,1,0,0,2,'G1',1
0.0004, 0.015, 100.0
1.0, 0.0, 0.0, 400.0
1.0, 0.0
0 / END OF TRANSFORMER DATA, BEGIN AREA DATA
1,0,0.0,0.0,'CENTRE'
0 / END OF AREA DATA
Q
```

Then read it, convert it and draw the grid:

```ts
/// file: open-case.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { CompositeSerializer, CompositeSvgExporter, MapResolver } from '@sld-kit/core';
import { fromPsse } from '@sld-kit/psse';
import { readRaw } from '@sld-kit/psse/raw';

// 1. Read. The content says whether it is .raw or .rawx.
const read = readRaw(readFileSync('example.raw'));
if (!read.case) throw new Error(read.issues[0].code); // e.g. PSSE001: not a PSS/E case

// 2. Convert.
const { documents, grid, issues } = fromPsse(read.case);
documents.map((d) => d.meta.name); // ['EXAMPLE 400', 'EXAMPLE 220', 'NORTH 400', 'SOUTH 220']
grid.lines?.map((l) => l.id); // ['br/1-3-1', 'br/2-4-1', 'tr/1-2-1']
issues; // []

// 3. Draw the grid: the composite finds its diagrams by id.
const composite = CompositeSerializer.fromJSON(grid);
composite.resolveChildren(new MapResolver(new Map(documents.map((d) => [d.meta.id, d]))));
writeFileSync('example.svg', new CompositeSvgExporter().export(composite, { boxMode: true }));
```

Five buses, four diagrams: the generator's bus only has a transformer to the 400 kV one, so it is drawn as a bay there. Ask for every bus with `fromPsse(read.case, { foldLeaves: false })`.

## In the browser

[`readRaw`](@psse#readRaw) takes the file's bytes, and works out its encoding too:

```ts
const file = input.files[0]; // <input type="file" accept=".raw,.rawx">
const read = readRaw(await file.arrayBuffer());
```

A case of about 1,200 buses takes well under a second to read and convert, but that is enough to notice: show that something is going on before you call it. Loading the package with `import()` keeps it out of the app until someone opens a case.

## Telling the user what was left out

Both steps return issues: a code, and the facts for a message. [`PSSE_ISSUES`](@psse#PSSE_ISSUES) has an English title for each:

```ts
import { PSSE_ISSUES } from '@sld-kit/psse';

for (const { code, params } of [...read.issues, ...issues]) {
  const title = PSSE_ISSUES.find((info) => info.code === code)?.title;
  console.warn(code, title, params); // PSSE014 Section not read { section: 'dcLines' }
}
```

## Next steps

- [What gets imported](/docs/psse/guides/what-gets-imported/): how buses, couplers and transformers are drawn.
- [Your own conventions](/docs/psse/guides/your-own-conventions/): names, couplers and generator types.
- [Composite diagrams](/docs/core/guides/composite-diagrams/): filter, search and edit the grid.
