---
title: Documents and elements
description: Bus bars, positions and connections in @sld-kit/core - creating them, endpoints, switching state, open position types and your own data.
---

A diagram is an [`SldDocument`](@core#SldDocument): its `meta`, its grid dimensions and an ordered map of elements. There are three element classes, each mirroring a [JSON shape](/docs/schema/getting-started/diagram-files/) from the format.

## The three elements

- [`BusBar`](@core#BusBar): a thick horizontal line occupying a whole row.
- [`Position`](@core#Position): a typed box (a bay) in one slot. Its `type` drives its colour and its auto-generated name.
- [`Connection`](@core#Connection): an edge between two endpoints.

Each has a positional constructor and a readable `.of({...})` factory that mints the id for you:

```ts
import { BusBar, Position, Connection, element, external } from '@sld-kit/core';

BusBar.of({ label: 'BB1', row: 0 });
Position.of({ type: 'line', label: 'L1', row: 1, col: 0 });
Connection.of({ from: element('pos-1'), to: external({ asset: 'line', label: 'FEEDER A' }) });
```

## Endpoints

Build connection ends with [`element`](@core#element) and [`external`](@core#external) rather than writing the object by hand: they leave out optional fields (`tap`, `side`, `direction`) so the layout derives them.

```ts
new Connection(newId(), '', element('pos-1'), element('bb-1'));
new Connection(newId(), '', element('pos-1'), external({ asset: 'line', label: 'FEEDER A', direction: 'up' }));
```

When a dialog edits an existing external end, rebuild it with [`updateExternal`](@core#updateExternal): it keeps a three-winding transformer's branch id, mints one when switching to `transformer3w`, and drops it when switching away, so the saved document always validates.

## Switching state

A position has an optional `state`, `open` or `closed`; absent means closed. Read it through [`effectiveState`](@core#effectiveState) and change it with an `UpdateElementCommand`. Open bays render faded and dashed, and every connection touching one renders grey and dashed, from the theme's `switchOpenFormat` and `switchOpenConnectionFormat`.

## Open position types

The [default types](@core#DEFAULT_POSITION_TYPES) are suggestions. `PositionType` accepts any string, so you can model domain-specific bays:

```ts
new Position('p', 'bypass-1', 'bypass', 1, 0);
```

An unknown type renders with the theme's fallback colours and auto-names from the type string (`bypass` → `bypass-1`).

## Your own data

Any element, and the document's `meta`, can carry an opaque `data` value. The library deep-copies it through every save and load but never reads it: it affects no layout, wiring, naming or export. Narrow it with [`getElementData`](@core#getElementData):

```ts
import { getElementData } from '@sld-kit/core';

interface BayData {
  commissionedAt: string; // ISO date: data must be structured-cloneable
  ratingA: number;
}

const info = getElementData<BayData>(position); // a cast, not a validation
info?.ratingA;
```

To style elements by their data, give the theme a [`resolveElementFormat`](@core#ElementFormatResolver): see [Layout and theming](/docs/core/guides/layout-and-theming/).
