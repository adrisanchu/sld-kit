# @sld-kit/cim

CIM (IEC 61970 / 61968) interchange for single-line diagrams built with
[`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core).

> **Work in progress.** `toCim` (diagrams) and `compositeToCim` (a composite
> and its resolver) translate into a CIM graph today. The CGMES RDF/XML writer
> is being built; see [#117](https://github.com/adrisanchu/sld-kit/issues/117).

```bash
npm install @sld-kit/core @sld-kit/cim
```

## What it will do

- Turn each diagram into a `VoltageLevel`, each bus bar into a `BusbarSection`
  and each position into a `Bay`, expanded into its devices (disconnectors,
  breaker, instrument transformers, earthing switch) through a bay template you
  can replace.
- Join devices through `Terminal`s and `ConnectivityNode`s, place transformers
  in their `Substation` with one end per voltage level, and connect lines
  between substations by shared feeder id.
- Keep identity stable: an element's mRID is its id unless `data.cim.mRID` pins
  one, and generated objects get ids derived from their owner, so exporting the
  same diagram twice gives the same file.
- Write CGMES 3.0 RDF/XML from `@sld-kit/cim/rdf`, with no dependencies.

## The `data.cim` namespace

Core reserves the `cim` key of every element's `data` and never reads it. This
package reads it:

```ts
import { cimData } from '@sld-kit/cim';

const position = doc.getElement('bay-1')!;
cimData(position)?.mRID; // pinned mRID, if any
cimData(position)?.devices?.breaker?.attrs?.['Switch.ratedCurrent'];
```

| Field     | Meaning                                                            |
| --------- | ------------------------------------------------------------------ |
| `mRID`    | Pinned identity; defaults to the element id                        |
| `cls`     | CIM class override (e.g. `SynchronousMachine` for a feeder)        |
| `names`   | Extra `Name`s, each `{ type, name }` (e.g. IEC 81346 codes)        |
| `attrs`   | Class attributes keyed `Class.attribute`                           |
| `devices` | Per-device overrides for a bay, keyed by template role (`breaker`) |

## License

MIT
