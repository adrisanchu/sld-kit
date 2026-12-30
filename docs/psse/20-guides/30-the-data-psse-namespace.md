---
title: The data.psse namespace
description: 'What the import keeps of the case on each diagram, bar, bay and line, and how to read it: areas, ratings, impedances and equipment.'
---

What the case says of each thing goes to the `psse` key of its `data`, so it is saved, exported and edited along with the diagram. Core never reads it. [`psseData`](@psse#psseData) does:

```ts
import { psseData, type PsseBarData, type PsseBranchData, type PsseDiagramData } from '@sld-kit/psse';

psseData<PsseDiagramData>(document.meta)?.area; // 'CENTRE'
psseData<PsseBarData>(bar)?.number; // 1
psseData<PsseBranchData>(line)?.ratings; // [900]
```

| On                                                     | Shape                                                                          | Holds                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| A diagram's `meta`                                     | [`PsseDiagramData`](@psse#PsseDiagramData)                                     | Area, zone and owner, by name (or number, without one)                      |
| A bus bar                                              | [`PsseBarData`](@psse#PsseBarData)                                             | Its bus: number, name, type, solved voltage                                 |
| A line: grid line, bays and feeders                    | [`PsseBranchData`](@psse#PsseBranchData)                                       | Circuit, impedances, ratings, length                                        |
| A transformer: grid lines, bays and feeders            | [`PsseTransformerData`](@psse#PsseTransformerData)                             | Its windings and ratings; the star bus and its legs when it had one         |
| A coupler                                              | `PsseBranchData` or [`PsseSwitchingDeviceData`](@psse#PsseSwitchingDeviceData) | The branch or device it was                                                 |
| A bay with loads, generators or shunts, or a small bus | [`PsseEquipmentData`](@psse#PsseEquipmentData)                                 | Each record, the power in service, and the folded bus with its transformers |

Values keep the case's units: MW, Mvar, MVA and kV, and per unit for impedances.

## Showing it

Ratings as line labels, through the engine's `lineLabels` hook:

```ts
import { CompositeLayoutEngine } from '@sld-kit/core';

const engine = new CompositeLayoutEngine(undefined, undefined, undefined, {
  lineLabels: (line) => {
    const rating = psseData<PsseBranchData>(line)?.ratings?.[0];
    return rating ? [`${rating} MVA`] : null;
  }
});
```

## Filtering by it

[`discoverFilterScopes`](@core#discoverFilterScopes) makes a filter from every property it finds in `data`. A case has dozens, reactances and voltage angles among them, so keep the useful ones:

```ts
import { discoverFilterScopes } from '@sld-kit/core';

const scopes = discoverFilterScopes(layout);
const useful = ['data.psse.area', 'data.psse.zone'];
const diagram = scopes.diagram.filter((facet) => !facet.key.startsWith('data.psse.') || useful.includes(facet.key));
```
