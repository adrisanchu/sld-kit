---
title: Quickstart
description: Build two voltage levels of a substation, export them as a CGMES EQ file, read the issues, then read the file back into diagrams.
---

This exports the 400 kV and 220 kV levels of the fictional "Example" substation, joined by a transformer, as one EQ file.

```ts
/// file: export-cim.ts
import { writeFileSync } from 'node:fs';
import { buildDocument, Serializer } from '@sld-kit/core';
import { toCim, CIM_ISSUES } from '@sld-kit/cim';
import { toCgmesXml } from '@sld-kit/cim/rdf';

// 1. One diagram per voltage level. Diagrams sharing `meta.substation` share a Substation.
const hv = buildDocument({
  meta: { id: 'example-400', name: '400 kV', substation: 'Example', voltageKv: 400 },
  busbars: [{ id: 'b1', label: 'B1', row: 1 }],
  bays: [
    {
      col: 0,
      positions: [
        { id: 'l1', label: 'L1', type: 'line', row: 0, feeder: { id: 'line-1', asset: 'line', label: 'To North' } }
      ]
    },
    {
      col: 1,
      positions: [
        {
          id: 't1',
          label: 'T1',
          type: 'transformer',
          row: 0,
          feeder: { id: 'tr-1', asset: 'transformer', label: 'TR1' }
        }
      ]
    }
  ]
});
const mv = buildDocument({
  meta: { id: 'example-220', name: '220 kV', substation: 'Example', voltageKv: 220 },
  busbars: [{ id: 'b1', label: 'B1', row: 0 }],
  bays: [
    // The same feeder id, `tr-1`: the two halves are one PowerTransformer with two ends.
    {
      col: 0,
      positions: [
        {
          id: 't1',
          label: 'T1',
          type: 'transformer',
          row: 1,
          feeder: { id: 'tr-1', asset: 'transformer', label: 'TR1', direction: 'up' }
        }
      ]
    }
  ]
});

// 2. Translate: a CIM graph, plus everything that couldn't be mapped.
const { graph, issues } = toCim([Serializer.toJSON(hv), Serializer.toJSON(mv)]);
for (const issue of issues) {
  const info = CIM_ISSUES.find((i) => i.code === issue.code);
  console.warn(`${issue.code} ${info?.title}: ${issue.elementId ?? issue.documentId}`);
}
// → CIM020 Line has one end: line-1   (its other substation isn't in this export)

// 3. Write the EQ file. A fixed `created` makes the output byte-identical on every run.
writeFileSync('example.eq.xml', toCgmesXml(graph, { created: '2026-01-01T00:00:00Z' }));
```

[`toCim`](@cim#toCim) takes one diagram or an array, as JSON. It never changes them and never throws on content: everything it can't map is in `issues`, each with a code from [`CIM_ISSUES`](@cim#CIM_ISSUES) and the id of the element concerned. Your app picks the wording.

## What comes out

The graph holds 61 objects: the substation and its region, two voltage levels with their base voltages, each bus bar with its node, each bay expanded into its devices, the line and the transformer with its two ends. In the file, each is a CGMES element whose references point at other objects by mRID:

```xml
<cim:Breaker rdf:ID="_67aeda41-3afe-5aa8-8ca5-8ce17474c468">
  <cim:IdentifiedObject.mRID>67aeda41-3afe-5aa8-8ca5-8ce17474c468</cim:IdentifiedObject.mRID>
  <cim:IdentifiedObject.name>L1.breaker</cim:IdentifiedObject.name>
  <cim:Switch.normalOpen>false</cim:Switch.normalOpen>
  <cim:Switch.retained>true</cim:Switch.retained>
  <cim:Equipment.EquipmentContainer rdf:resource="#_958186a4-2838-56d0-b20a-1609d69aabc1"/>
</cim:Breaker>
```

You can query the graph before writing it, for example to check a count or add an attribute:

```ts
graph.ofClass('PowerTransformerEnd').length; // 2
graph.ofClass('Breaker').map((b) => b.name); // ['L1.breaker', 'T1.breaker', 'T1.breaker']
```

## Read it back

[`fromCgmesXml`](@cim#fromCgmesXml), in `@sld-kit/cim/read`, reads one or more CGMES files into a graph; [`fromCim`](@cim#fromCim) turns the graph into diagrams:

```ts
/// file: import-cim.ts
import { readFileSync } from 'node:fs';
import { fromCim, toCim } from '@sld-kit/cim';
import { toCgmesXml } from '@sld-kit/cim/rdf';
import { fromCgmesXml } from '@sld-kit/cim/read';

const { graph } = fromCgmesXml(readFileSync('example.eq.xml', 'utf8'));
const { documents, composites, region, issues } = fromCim(graph);

documents.map((d) => d.meta.name); // ['400 kV', '220 kV']
composites[0].children.length; // 2: the Example substation, its levels side by side
issues; // []: everything came back

// The same diagrams again: exporting them writes the same file, byte for byte.
const again = toCgmesXml(toCim(documents, { region }).graph, { created: '2026-01-01T00:00:00Z' });
```

Each bay comes back as a position of the type whose template matches its devices (`L1` a `line`, `T1` a `transformer`), with its state, and every element's id is its mRID. [Importing CIM](/docs/cim/guides/importing-cim/) covers files from other tools.

## Every profile at once

Ask for the switching state and the layout too, and [`toCgmesFiles`](@cim#toCgmesFiles) writes one file per profile, each depending on the EQ file:

```ts
import { toCgmesFiles } from '@sld-kit/cim/rdf';

const { graph } = toCim([Serializer.toJSON(hv), Serializer.toJSON(mv)], { ssh: true, diagramLayout: true });
for (const file of toCgmesFiles(graph, { created: '2026-01-01T00:00:00Z' })) {
  writeFileSync(`example.${file.profile.toLowerCase()}.xml`, file.xml); // eq, ssh, dl
}
```

The EQ file is the same with or without them.

## A composite

For a composite, [`compositeToCim`](@cim#compositeToCim) resolves the children the way the composite engine does, then translates them together. A line drawn between two children's feeders also counts as one asset, like a shared feeder id:

```ts
import { compositeToCim } from '@sld-kit/cim';

// compositeJson: a CompositeDocumentJson; resolver: the DocumentResolver your app already uses for it.
const { graph, issues } = compositeToCim(compositeJson, resolver);
```

## Next steps

- [What gets exported](/docs/cim/guides/what-gets-exported/): the mapping, object by object.
- [Bay templates](/docs/cim/guides/bay-templates/): change which devices a bay expands into.
- [Importing CIM](/docs/cim/guides/importing-cim/): files from other tools, placement and what's reported.
