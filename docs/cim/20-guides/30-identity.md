---
title: Identity
description: How every exported object gets its mRID, why exporting twice gives the same file, and how to pin identities into a document.
---

Every CIM object has an `mRID`: a permanent identity that other systems key on. `@sld-kit/cim` picks it so that **exporting the same diagrams twice gives the same mRIDs**, and so the identity born when a diagram is drawn survives every later export.

## Where mRIDs come from

| Object                                                                          | mRID                                                                                                                  |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A diagram's `VoltageLevel`                                                      | `meta.data.cim.mRID`, else `meta.id` if it is a UUID, else derived from `meta.id`                                     |
| A bus bar's `BusbarSection`, a position's `Bay`                                 | `data.cim.mRID`, else the element id if it is a UUID, else derived from the document id and the element id            |
| A feeder's equipment (line, transformer…)                                       | `data.cim.mRID` on the connection, else derived from the feeder id alone, so every diagram carrying that id shares it |
| Everything the translator creates (devices, terminals, nodes, ends, containers) | Derived from its owner's mRID and its role, e.g. `<bay>/breaker`                                                      |

"Derived" means a name-based UUID (version 5) in a fixed sld-kit namespace ([`SLD_KIT_CIM_NAMESPACE`](@cim#SLD_KIT_CIM_NAMESPACE)), so the same input gives the same output on every machine. Elements created in an editor already have UUID ids and use them as they are.

The file header has an identity too: `toCgmesXml` derives the model id from `created` and the graph's mRIDs. Pass a fixed `created` and the whole file is byte-identical from one export to the next.

## What changes an identity

- **Re-creating an element.** Deleting a bay and adding a new one gives a new id, so a new mRID. An editor that replaces elements should carry `data.cim.mRID` over.
- **A new document id.** Elements with non-UUID ids (a hand-written spec, an importer's own keys) derive from the document id. An import that re-mints the document id would move them.
- **A renamed template role.** Devices derive from their role (see [Bay templates](/docs/cim/guides/bay-templates/)).

## Pin them into the file

[`assignMrids`](@cim#assignMrids) writes the mRIDs an export would use into `data.cim.mRID` of the document, its bus bars, its positions and its feeders. It returns a new document; the input is left alone. From then on the identity travels with the file, whatever later tools do to the ids.

```ts
import { Serializer } from '@sld-kit/core';
import { assignMrids } from '@sld-kit/cim';

const pinned = assignMrids(Serializer.toJSON(doc));
pinned.elements.find((e) => e.id === 'l1')?.data; // { cim: { mRID: '958186a4-…' } }
```

Pin early, at the moment a diagram becomes the reference for a project, and save the pinned version.

## On import

[`fromCim`](@cim#fromCim) gives every element its mRID as id, so the export uses it as is: importing a file and exporting it again keeps every identity. Two cases need a pin in `data.cim`, and the import writes it:

- an mRID that isn't a UUID, as some tools write them: it becomes the id and is also pinned in `data.cim.mRID`;
- a bus disconnector, whose derivation names the original bus bar id, which the file doesn't carry: its mRID is pinned in `data.cim.devices`.

Terminals and nodes of a file from another tool are re-derived on the next export; the import reports them (`CIM041`).

## Your own identity scheme

If your organisation already allocates mRIDs, pass `identity`: it receives each derivation key and returns the mRID. Pinned `data.cim.mRID`s still win.

```ts
const { graph } = toCim(diagrams, { identity: (key) => registry.mridFor(key) });
```
