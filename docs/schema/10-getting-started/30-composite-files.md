---
title: Composite files
description: A composite places several SLD diagrams on one canvas by reference and adds manual lines between them; this page covers every field.
---

A composite ([`CompositeDocumentJson`](@schema#CompositeDocumentJson)) is a "diagram of diagrams": it places several diagram files on one canvas, each with a rigid transform, and draws the lines between them. It is a separate document kind with its own version timeline.

```json
/// file: example-overview.json
{
  "version": 2,
  "kind": "composite",
  "meta": { "id": "example-overview", "name": "Example overview" },
  "children": [
    { "id": "c1", "libraryId": "example-400", "x": 0, "y": 0, "angleDeg": 0 },
    { "id": "c2", "libraryId": "example-220", "x": 400, "y": 0, "angleDeg": 90 }
  ],
  "lines": []
}
```

The `"kind": "composite"` member is what tells a composite apart from a diagram ([`detectDocumentKind`](@schema#detectDocumentKind)).

## Meta

[`CompositeMeta`](@schema#CompositeMeta) has `id` and `name` like a diagram's, the timestamps, and three view preferences:

- `boxMode`: draw every child as a simple box instead of its full drawing (the grid-level view);
- `defaultRouting`: how lines without their own `routing` are drawn (`straight`, `orthogonal` or `curved`);
- `autoFacing`: let feeders that link to another child leave on the side facing it.

## Children

Each child ([`DiagramInstanceJson`](@schema#DiagramInstanceJson)) is one placed diagram:

- `id`: unique within the composite. The same diagram can be placed twice under two ids.
- `libraryId`: the placed diagram's `meta.id`. A missing diagram is legal; it is drawn as a placeholder.
- `x`, `y`, `angleDeg`: the transform, in composite world units (pixels at the default layout scale). The child rotates about its centre.
- `labelAnchor` and `labelDirection`: where the child's name label sits, and its extra quarter-turn rotation.
- `portDirections`: per-feeder exit overrides, keyed by the child's connection id.
- `locked`: no layout algorithm moves a locked child.

## Lines and auto-links

Children whose external endpoints share a connection id are **linked automatically**: nothing needs storing. Manual lines ([`CompositeLineJson`](@schema#CompositeLineJson)) are for everything else, and for naming or restyling a link:

```json
{
  "id": "l1",
  "kind": "line",
  "routing": "orthogonal",
  "vertices": [
    { "kind": "anchor", "instanceId": "c1", "connectionId": "f1" },
    { "kind": "rel", "t": 0.5, "ox": 0, "oy": -40 },
    { "kind": "anchor", "instanceId": "c2", "connectionId": "f1" }
  ],
  "name": "L-400 Example 1"
}
```

A line has at least two [vertices](@schema#LineVertexJson):

- `anchor` attaches to a child's feeder by `(instanceId, connectionId)`, so it follows the child;
- `rel` is a bend stored relative to the line's two anchored ends (`t` along the chord, `ox`/`oy` offset), so it moves with them;
- `point` is a fixed point in world coordinates;
- `tower` passes a transmission tower by id (`{ "kind": "tower", "towerId": "t1" }`), never as a line's first or last vertex.

`kind` ([`CompositeLineKind`](@schema#CompositeLineKind): `line`, `cable`, `transformer`, `transformer3w`, `demand`, or any other string) sets the line's style, and `name` / `namePlacement` its label. Lines carry a `data` channel like elements do.

> [!NOTE] When a manual line anchors a connection id, it replaces the automatic link for that id.

## Towers

`towers` ([`CompositeTowerJson`](@schema#CompositeTowerJson)) lists the transmission towers lines attach to. Lines that pass the same towers share them: a double circuit.

```json
{
  "towers": [
    { "id": "t1", "name": "T-1", "x": 540, "y": 466, "data": { "cim": { "constructionKind": "tension" } } },
    { "id": "t2", "name": "T-2" }
  ]
}
```

- `name` is the tower's code.
- With `x` and `y` (both, or neither), a tower is **pinned**: the lines through it pass there. Without them it **rides** its lines, spaced along them, and never bends a route.
- `axis` (`h` or `v`) fixes the direction the circuits run through a pinned tower; `circuitOrder` fixes their order across it (line ids); `locked` keeps it from being moved.

A line lists its towers in physical order; a tower appears at most once in a line. The field is optional and omitted when empty, so the composite format stays at version 2. Readers older than towers reject a `tower` vertex (`C051`).
