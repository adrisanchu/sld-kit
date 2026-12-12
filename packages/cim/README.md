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

## What the export contains

- Each diagram is a `VoltageLevel` with its `BaseVoltage`. Diagrams sharing
  `meta.substation` share a `Substation`.
- Each bus bar is a `BusbarSection` with its `ConnectivityNode`.
- Each position is a `Bay`, expanded into devices by a **bay template**:
  - a bus disconnector per connected bar;
  - a breaker (and, for lines, a line disconnector), with a node between each pair of devices;
  - instrument transformers and surge arresters on terminals, and an earthing switch on the outgoing node.

  Pass `bayTemplate` to use your own.

- Feeders sharing an id across diagrams are one asset. A line gets a terminal
  in each substation. A transformer gets one `PowerTransformerEnd` per voltage
  level, in its `Substation`.
- An open position sets its breaker's `Switch.normalOpen`.
- Problems come back as coded `issues` (`CIM_ISSUES` lists them), never as
  exceptions.

## Identity

An element's mRID is its pinned `data.cim.mRID`, else its id if that is a
UUID, else a name-based UUID of document and element id. Everything generated
(devices, terminals, nodes) derives its mRID from its owner, so exporting the
same diagrams twice gives the same file (with the same `created`).
`assignMrids(doc)` writes the mRIDs into the document, so they survive tools
that re-mint ids.

## The `data.cim` namespace

Core reserves the `cim` key of every element's `data` and never reads it. This
package reads it:

| Field     | Meaning                                                            |
| --------- | ------------------------------------------------------------------ |
| `mRID`    | Pinned identity                                                    |
| `cls`     | CIM class override (e.g. `SynchronousMachine` for a feeder)        |
| `names`   | Extra `Name`s, each `{ type, name }` (e.g. IEC 81346 codes)        |
| `attrs`   | Class attributes keyed `Class.attribute` (`Switch.ratedCurrent`)   |
| `devices` | Per-device overrides for a bay, keyed by template role (`breaker`) |

## Not yet

Diagram layout (DL) export, reading CIM files, the IEC 61968 asset side, and
breaker-and-a-half diameters. See
[#117](https://github.com/adrisanchu/sld-kit/issues/117) and
[ADR 0004](https://github.com/adrisanchu/sld-kit/blob/main/design/adr/0004-cim-package.md).

## License

MIT
