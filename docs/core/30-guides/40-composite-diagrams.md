---
title: Composite diagrams
description: Place many single-line diagrams on one canvas, link them automatically by shared connection ids, draw and name lines, and scale to hundreds of children.
---

A composite is a "diagram of diagrams": several diagrams placed on one canvas with rigid transforms. It is a sibling of the single-diagram model, with its own document, layout engine, serializer and exporter.

```ts
import {
  CompositeDocument,
  DiagramInstance,
  MapResolver,
  CompositeLayoutEngine,
  CompositeSvgExporter
} from '@sld-kit/core';

const composite = new CompositeDocument({ name: 'Overview' });
composite.addChild(DiagramInstance.of({ libraryId: 'level-400', x: 0, y: 0, angleDeg: 90 }));
composite.addChild(DiagramInstance.of({ libraryId: 'level-220', x: 400, y: 60, angleDeg: 90 }));

// Resolve each child's libraryId to its diagram JSON (your store; MapResolver for tests).
composite.resolveChildren(new MapResolver(libraryJsonById));

const layout = new CompositeLayoutEngine().layout(composite);
const svg = new CompositeSvgExporter().export(composite);
```

## Model

- [`CompositeDocument`](@core#CompositeDocument): `meta` and an ordered map of children, edited through commands like a diagram.
- [`DiagramInstance`](@core#DiagramInstance): one placed child, a `libraryId` plus a transform `(x, y, angleDeg)` and its name label's placement. The same diagram may be placed twice.
- [`DocumentResolver`](@core#DocumentResolver): how the composite finds a child's JSON. Your app implements it over its store; [`MapResolver`](@core#MapResolver) is for tests and demos. A resolver that returns a composite is treated as unresolvable: no composite-in-composite.

## Automatic links

Two external endpoints in different children that carry the **same connection id** are the same physical asset, so the layout draws a link between them. This is how a 400 kV and a 220 kV level connect through a shared transformer with no manual wiring.

## Manual lines

A [`CompositeLine`](@core#CompositeLine) is a polyline whose ends can anchor to children's feeders, so it follows them when they move. When a line anchors a connection id, it replaces the automatic link for that id. Its `routing` is `straight` (vertices as stored), `orthogonal` (axis-aligned runs that detour around boxes) or `curved` (the orthogonal route with rounded bends).

A line can carry its own name, placed by the layout so the screen and the export agree:

```ts
const link = layout.links.find((l) => l.connectionId === 'south-west-1')!;
stack.execute(new AddLineCommand(CompositeLine.fromLink(link, { name: 'L-400 kV West-South 1' })), composite);
```

## Box view

With `meta.boxMode`, every child draws as a uniform box instead of its full drawing: the grid-level view. Feeders spread along each box's edge, and hanging assets (renewables, storage, loads…) leave their box with their own glyph. A box view can also open one child in place: `engine.layout(doc, { expanded: [instanceId] })`.

## Large composites

Tools for composites with hundreds of children, such as a whole grid imported at once:

- **Placement:** [`projectLocations`](@core#projectLocations) turns diagrams' `meta.location` into plane points, and [`arrangeByAnchors`](@core#arrangeByAnchors) places boxes without overlaps while keeping who sits west or north of whom. [`removeOverlaps`](@core#removeOverlaps) and [`resolveDrop`](@core#resolveDrop) are the separation steps on their own.
- **Locks:** a locked child keeps its position in every view.
- **Selection and search:** [`childrenInRect`](@core#childrenInRect) for a marquee, [`searchChildren`](@core#searchChildren) for find-as-you-type, [`removeChildrenCommand`](@core#removeChildrenCommand) for bulk delete.
- **Filtering:** [`filterLayout`](@core#filterLayout) hides children by facet without moving anything.
- **A frozen layout:** with `{ freeze: true }` the engine only re-routes what changed, so a drag stays fast; [`tidyCommand`](@core#tidyCommand) re-solves everything as one undoable step.
- **Detail view is for a small set:** above `maxDetailChildren` (100 by default) a detail layout comes out as the box view; [`openableInView`](@core#openableInView) lists the children a zoomed-in view may open, and [`declutterTexts`](@core#declutterTexts) says which texts a crowded view should show.

Layouts are **structurally shared**: a child, line or link that comes out the same as in the engine's previous layout keeps the very same object, so renderers can skip it by identity.
