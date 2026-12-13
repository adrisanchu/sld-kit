# @sld-kit/cim

CIM (IEC 61970 / 61968) interchange for single-line diagrams built with
[`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core): export your
diagrams as a CGMES 3.0 equipment (EQ) file.

```bash
npm install @sld-kit/core @sld-kit/cim
```

```ts
import { Serializer } from '@sld-kit/core';
import { toCim } from '@sld-kit/cim';
import { toCgmesXml } from '@sld-kit/cim/rdf';

const { graph, issues } = toCim([Serializer.toJSON(hv), Serializer.toJSON(mv)]);
const xml = toCgmesXml(graph, { created: new Date().toISOString() });
for (const issue of issues) console.warn(issue.code, issue.elementId); // e.g. CIM020: a line with one end
```

For a composite, `compositeToCim(composite, resolver)` does the same, and also
treats a drawn line between two children's feeders as one asset.

## Documentation

The guides and the API reference are at
[adrisanchu.github.io/sld-kit/docs/cim](https://adrisanchu.github.io/sld-kit/docs/cim/):

- [What gets exported](https://adrisanchu.github.io/sld-kit/docs/cim/guides/what-gets-exported/):
  the mapping from diagrams, bars, bays and feeders to CIM.
- [Bay templates](https://adrisanchu.github.io/sld-kit/docs/cim/guides/bay-templates/):
  which devices a bay expands into, and how to plug in your own.
- [Identity](https://adrisanchu.github.io/sld-kit/docs/cim/guides/identity/):
  stable mRIDs, and `assignMrids` to pin them into a document.
- [The `data.cim` namespace](https://adrisanchu.github.io/sld-kit/docs/cim/guides/the-data-cim-namespace/):
  pinned mRIDs, classes, attributes, names and per-device values.
- [Issue codes](https://adrisanchu.github.io/sld-kit/docs/cim/reference/issue-codes/).

Not yet: diagram layout (DL) export, reading CIM files, the IEC 61968 asset
side, and breaker-and-a-half diameters. Design:
[ADR 0004](https://github.com/adrisanchu/sld-kit/blob/main/design/adr/0004-cim-package.md).

## License

MIT
