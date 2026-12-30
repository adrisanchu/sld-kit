---
title: Diagram files
description: Every field of an SLD diagram file, from the envelope to bus bars, positions, connections, external assets and the opaque data channel.
llms: small
---

A diagram file is one JSON object with four members: `version`, `meta`, `grid` and `elements`. Its type is [`SldDocumentJson`](@schema#SldDocumentJson).

```json
{
  "version": 2,
  "meta": { "id": "example-400", "name": "Example 400 kV", "voltageKv": 400 },
  "grid": { "rows": 3, "cols": 2 },
  "elements": []
}
```

## Envelope

- `version`: the format version, currently `2`. Version 1 files are upgraded when they are loaded.
- `meta` ([`DocumentMeta`](@schema#DocumentMeta)): `id` (non-empty; it is what composites reference) and `name` (may be empty), plus optional `substation`, `voltageKv`, `location` (`{ lat, lng }` in decimal degrees), `createdAt` / `updatedAt` (ISO 8601) and `data`.
- `grid` ([`GridDims`](@schema#GridDims)): `rows` and `cols`, both non-negative integers. Row 0 is the top.
- `elements`: every element of the diagram, in any order. The order is the drawing order.

> [!NOTE] Readers fill in what writers may leave out: `colSpan` defaults to 1, `subElements` to `[]`, and the timestamps to the time the file is loaded. Writers should still emit them.

## Elements

Every element has an `id` (unique in the document), a `kind` and a `label` (a string, possibly empty).

### Bus bars

A bus bar ([`BusBarJson`](@schema#BusBarJson)) occupies a whole `row`. No position may sit on that row.

```json
{ "id": "bb1", "kind": "busbar", "label": "BB1", "row": 0 }
```

### Positions

A position ([`PositionJson`](@schema#PositionJson)) is a bay in one slot: `row`, `col` and an optional `colSpan`. Its `type` is an **open string**: the [defaults](@schema#DEFAULT_POSITION_TYPES) (`line`, `transformer`, `central`, `renewable`, `reserve`, `storage`, `demand`, `reactor`, `machine`, `coupler`) are suggestions, and any non-empty string is valid.

```json
{ "id": "p1", "kind": "position", "label": "L1", "type": "line", "row": 1, "col": 0, "state": "open" }
```

`state` is the switching state, `open` or `closed` (absent means closed).

### Connections

A connection ([`ConnectionJson`](@schema#ConnectionJson)) joins two [endpoints](@schema#Endpoint), `from` and `to`. An endpoint is one of two kinds.

An **element** endpoint names another element by `id`. It may say which row gap of a position it taps (`tap`: `above` or `below`); absent, the renderer derives it.

```json
{ "kind": "element", "id": "p1", "tap": "below" }
```

An **external** endpoint is an asset that leaves the drawing. `asset` is one of the [external asset kinds](@schema#EXTERNAL_ASSET_KINDS) (`line`, `transformer`, `transformer3w`, `renewable`, `storage`, `demand`, `reactor`, `machine`), `label` names it, and `direction` (`up`, `down`, `left`, `right`) and `side` (`left`, `right`) are optional hints.

```json
{ "kind": "external", "asset": "line", "label": "FEEDER A", "direction": "down" }
```

A three-winding transformer (`transformer3w`) needs a `branch`: its third winding, with its own `id` and `label`. No other asset may have one.

```json
{ "kind": "external", "asset": "transformer3w", "label": "220 kV", "branch": { "id": "t3-b", "label": "33 kV" } }
```

A connection's `id`, and a branch's `id`, double as the asset's identity across diagrams: two diagrams whose external endpoints share an id are the two ends of the same line or transformer. Composites use this to link them automatically.

## The `data` channel

Any element and `meta` may carry `data`: any JSON value. Tools must keep it intact on every load and save and must not interpret it. Top-level keys are namespaced: `sld` for sld-kit's own conventions, `cim` for CIM data that [`@sld-kit/cim`](/docs/cim/guides/the-data-cim-namespace/) reads on export, `psse` for what [`@sld-kit/psse`](/docs/psse/guides/the-data-psse-namespace/) keeps of a PSS/E case, and any other key belongs to you.

```json
{ "id": "p1", "kind": "position", "label": "L1", "type": "line", "row": 1, "col": 0, "data": { "ratingA": 1200 } }
```

## Next

The full set of checks a file must pass is in [Rules](/docs/schema/validation/rules/). The TypeScript types for every field are in the [reference](/docs/schema/reference/api/#diagram-format).
