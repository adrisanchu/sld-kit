# @sld-kit/cim

CIM (IEC 61970 / 61968) interchange for single-line diagrams built with
[`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core): export your
diagrams as CGMES 3.0 files (equipment, switching state, diagram layout,
locations, assets) and read CGMES files back into diagrams.

```bash
npm install @sld-kit/core @sld-kit/cim
```

```ts
import { Serializer } from '@sld-kit/core';
import { fromCim, toCim } from '@sld-kit/cim';
import { toCgmesFiles } from '@sld-kit/cim/rdf';
import { fromCgmesXml } from '@sld-kit/cim/read';

// Export: one file per profile (EQ, plus SSH and DL here), each depending on EQ.
const { graph, issues } = toCim([Serializer.toJSON(hv), Serializer.toJSON(mv)], { ssh: true, diagramLayout: true });
const files = toCgmesFiles(graph, { created: new Date().toISOString() });
for (const issue of issues) console.warn(issue.code, issue.elementId); // e.g. CIM020: a line with one end

// Import: one diagram per voltage level, a composite per substation.
const { documents, composites } = fromCim(fromCgmesXml(files.map((f) => f.xml)).graph);
```

For a composite, `compositeToCim(composite, resolver)` does the same, and also
treats a drawn line between two children's feeders as one asset. Only the
reader (`@sld-kit/cim/read`) has a dependency, an XML parser.

## Documentation

The guides and the API reference are at
[adrisanchu.github.io/sld-kit/docs/cim](https://adrisanchu.github.io/sld-kit/docs/cim/):

- [What gets exported](https://adrisanchu.github.io/sld-kit/docs/cim/guides/what-gets-exported/):
  the mapping from diagrams, bars, bays and feeders to CIM.
- [Importing CIM](https://adrisanchu.github.io/sld-kit/docs/cim/guides/importing-cim/):
  how bays are recognised and placed, and what gets reported.
- [Bay templates](https://adrisanchu.github.io/sld-kit/docs/cim/guides/bay-templates/):
  which devices a bay expands into, and how to plug in your own.
- [Identity](https://adrisanchu.github.io/sld-kit/docs/cim/guides/identity/):
  stable mRIDs, round trips, and `assignMrids` to pin them into a document.
- [Switching state](https://adrisanchu.github.io/sld-kit/docs/cim/guides/switching-state/),
  [Diagram layout and locations](https://adrisanchu.github.io/sld-kit/docs/cim/guides/diagram-layout-and-locations/)
  and [Assets](https://adrisanchu.github.io/sld-kit/docs/cim/guides/assets/).
- [The `data.cim` namespace](https://adrisanchu.github.io/sld-kit/docs/cim/guides/the-data-cim-namespace/)
  and the [issue codes](https://adrisanchu.github.io/sld-kit/docs/cim/reference/issue-codes/).

Not yet: drawing a bay's devices, breaker-and-a-half diameters, bus sections,
and equipment a file keeps outside any bay. Design:
[ADR 0004](https://github.com/adrisanchu/sld-kit/blob/main/design/adr/0004-cim-package.md)
and [ADR 0006](https://github.com/adrisanchu/sld-kit/blob/main/design/adr/0006-cim-import-and-profiles.md).

## License

MIT
