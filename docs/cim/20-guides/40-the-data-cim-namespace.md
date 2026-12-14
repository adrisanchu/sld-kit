---
title: The data.cim namespace
description: 'Attach CIM data to a diagram: pinned mRIDs, class overrides, attributes, names, per-device values and assets, all under data.cim.'
---

Every element, and the document's `meta`, can carry an opaque [`data`](/docs/schema/getting-started/diagram-files/) value that tools keep intact. Its `cim` key is reserved for this package: core never reads it; `@sld-kit/cim` reads it on export and writes it on import. Everything in it is optional; a diagram with no `data.cim` at all still exports, with defaults.

| Field                       | Meaning                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mRID`                      | A pinned identity (see [Identity](/docs/cim/guides/identity/))                                                                                               |
| `cls`                       | The CIM class, overriding the default (e.g. `SynchronousMachine` for a feeder)                                                                               |
| `names`                     | Extra `Name`s, each `{ type, name }`: the `NameType` and the value (e.g. a reference-designation code)                                                       |
| `attrs`                     | Class attributes, keyed `Class.attribute` (`Switch.ratedCurrent`), written as literals                                                                       |
| `enums`                     | Enumeration values, keyed `Class.attribute`, as `Enum.literal` (`BreakerConfiguration.singleBreaker`)                                                        |
| `devices`                   | On a position: per-device values, keyed by [template role](/docs/cim/guides/bay-templates/), each with `mRID`, `name`, `names`, `attrs`, `enums` and `asset` |
| `asset`                     | The physical unit installed (see [Assets](/docs/cim/guides/assets/))                                                                                         |
| `line`                      | On a line feeder: its `Line` container's `mRID` and `name`, when they don't derive from the feeder                                                           |
| `substation`, `baseVoltage` | On `meta`: the `mRID`, `attrs` and `names` of the document's substation and base voltage, when they don't derive (files from other tools)                    |

## An example

A line bay with a reference-designation code, and a rating on its breaker:

```json
{
  "id": "l1",
  "kind": "position",
  "label": "L1",
  "type": "line",
  "row": 0,
  "col": 0,
  "data": {
    "cim": {
      "names": [{ "type": "RDS", "name": "=E1.Q1" }],
      "devices": {
        "breaker": { "attrs": { "Switch.ratedCurrent": 3150 } }
      }
    }
  }
}
```

The `Bay` gets a `Name` `=E1.Q1` of the `NameType` `RDS`, and its breaker is written with `<cim:Switch.ratedCurrent>3150</cim:Switch.ratedCurrent>`. Device values sit on the bay because the devices aren't drawn: each lands on the device its template creates for that role.

## Reading it in code

[`cimData`](@cim#cimData) reads `data.cim` from an element, a document's `meta` or their JSON, typed as [`CimData`](@cim#CimData). It narrows rather than validates: it returns `undefined` when there is no `cim` object.

```ts
import { cimData } from '@sld-kit/cim';

const breakerRating = cimData(position)?.devices?.breaker?.attrs?.['Switch.ratedCurrent'];
```

Keep other tools' data under their own keys: `data` may hold `cim` next to anything else.

An [import](/docs/cim/guides/importing-cim/) fills these fields with what the export can't derive, and nothing else: a diagram sld-kit exported comes back with almost no `data.cim` at all.
