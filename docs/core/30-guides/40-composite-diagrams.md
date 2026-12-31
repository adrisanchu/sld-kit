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

A line's free vertices are its bends, and every routing passes through them: `orthogonal` and `curved` leave each end along its side, then route stretch by stretch through each bend in order. Store a bend as `rel` (relative to the line's two anchored ends) so it follows the boxes when they move. An editor draws its handles from the layout's [`handles`](@core#LineHandles), which has one point per vertex and one per segment, and turns a dragged point back into a `rel` bend with [`lineChordFrame`](@core#lineChordFrame). [`relativeBends`](@core#relativeBends) converts a freshly drawn line's `point` bends the same way.

A line can carry its own name, placed by the layout so the screen and the export agree:

```ts
const link = layout.links.find((l) => l.connectionId === 'south-west-1')!;
stack.execute(new AddLineCommand(CompositeLine.fromLink(link, { name: 'L-400 kV West-South 1' })), composite);
```

## Towers and double circuits

Two circuits often share one row of transmission towers (a double circuit) for part of their route, then split towards different substations. A [`CompositeTower`](@core#CompositeTower) is that tower: an asset with an id, a `name` (its code, such as `T-32`) and a `data` channel. A line lists the towers it passes, in order, as `tower` vertices; which lines a tower carries is derived ([`linesThrough`](@core#CompositeDocument)).

- A **pinned** tower has a position, and the lines through it pass there, crossing its bar along the tower's `axis` (stored, or derived from where its lines come from and go). Lines that share two consecutive pinned towers run side by side between them, one lane apart, in the order with the fewest crossings (or the tower's stored `circuitOrder`).
- A **riding** tower has no position: it is spaced evenly along its lines between the pinned towers around it, and never bends a route. So every tower of a line can be drawn without fixing each one.

```ts
// Put a pinned tower on a line where the user clicked, as one undo step.
stack.execute(addTowerOnLineCommand(composite, layout, 'l1', new CompositeTower('t1', 'T-1'), at), composite);
// Run a second circuit through it.
stack.execute(attachLineToTowerCommand(composite, layout, 'l2', 't1'), composite);
```

[`detachLineFromTowerCommand`](@core#detachLineFromTowerCommand) and [`removeTowerCommand`](@core#removeTowerCommand) (which also drops the tower from its lines) complete the set; [`UpdateTowerCommand`](@core#UpdateTowerCommand) renames, pins, unpins, turns, locks or reorders a tower, and [`MoveTowersCommand`](@core#MoveTowersCommand) moves towers.

An editor's tower mode needs one rule for a click on a line, and [`towerClickOnLine`](@core#towerClickOnLine) is it: with no tower selected it adds a new pinned tower there, named by [`nextTowerName`](@core#nextTowerName) (`T-1`, `T-2`…); with one selected it attaches the line to it. It returns the command to run and the tower to select next, or a reason code for the editor to word. Both adapters' `CompositeToolbar` have an opt-in Tower button for the mode (`onTowerMode` in React, `towerActive` in Svelte).

```ts
const result = towerClickOnLine(composite, layout, lineId, at, { selectedTowerId });
if (result.action === 'none') {
  showHint(result.reason); // 'already-passes', 'line-not-drawn' or 'tower-missing'
} else {
  stack.execute(result.command, composite);
  selectedTowerId = result.towerId;
}
```

Between two towers, the route belongs to the towers: to re-route that stretch, move the towers and the lines follow. So the helpers keep every line through a tower passing it:

- adding a tower on a stretch that several circuits share between two towers attaches all of them, and pins it in the middle of their lanes;
- attaching a line to a riding tower pins the tower where it is drawn, and so does [`pinTowerCommand`](@core#pinTowerCommand), for a line drawn through one;
- a move with `before: null` pins a riding tower where it's dropped;
- a line's [`handles`](@core#LineHandles) mark the segments between two towers (`betweenTowers`), where an editor offers no bend. Both canvases leave the add-bend handle off there. The layout draws each tower in [`layout.towers`](@core#TowerLayout): a bar across its circuits with an open circle in the middle, and its name.

The lanes keep the spacing of the box ports the circuits leave from together, so they run straight out of the box. Tower positions are box-view coordinates: in a detail view spread apart with `detailSpread`, every tower rides its lines instead.

> [!NOTE] In CIM terms a tower is an IEC 61968 `Tower` asset whose `Asset.PowerSystemResources` are the segments of the lines through it ([`@sld-kit/cim`](/docs/cim/guides/assets/) exports it that way). In PowerFactory, lines sharing consecutive towers are a line coupling on that stretch. The electrical coupling between circuits is not modelled.

## Box view

With `meta.boxMode`, every child draws as a uniform box instead of its full drawing: the grid-level view. Feeders spread along each box's edge, and every feeder that no line or auto-link takes hangs from its box with its own glyph and label: a renewable, a storage or a load ends there, while a transformer or a line carries on to an arrowhead, because what it connects to isn't in the composite. So a line to another region still shows, with its name. Two boxes auto-linked by a transformer show its symbol on the link. A box view can also open one child in place: `engine.layout(doc, { expanded: [instanceId] })`.

## Large composites

Tools for composites with hundreds of children, such as a whole grid imported at once:

- **Placement:** [`projectLocations`](@core#projectLocations) turns diagrams' `meta.location` into plane points, and [`arrangeByAnchors`](@core#arrangeByAnchors) places boxes without overlaps while keeping who sits west or north of whom. For grids without coordinates, [`arrangeByLinks`](@core#arrangeByLinks) places boxes by what joins them: linked boxes end up close, so lines stay short. [`removeOverlaps`](@core#removeOverlaps) and [`resolveDrop`](@core#resolveDrop) are the separation steps on their own.
- **Locks:** a locked child keeps its position in every view.
- **Selection and search:** [`childrenInRect`](@core#childrenInRect) for a marquee, [`searchChildren`](@core#searchChildren) for find-as-you-type, [`removeChildrenCommand`](@core#removeChildrenCommand) for bulk delete.
- **Filtering:** [`filterLayout`](@core#filterLayout) hides children by facet without moving anything; [`dataFacets`](@core#dataFacets) makes the facets from whatever the children's data holds (see [Filtering by your data](#filtering-by-your-data)).
- **A frozen layout:** with `{ freeze: true }` the engine only re-routes what changed, so a drag stays fast; [`tidyCommand`](@core#tidyCommand) re-solves everything as one undoable step.
- **Detail view is for a small set:** above `maxDetailChildren` (100 by default) a detail layout comes out as the box view; [`openableInView`](@core#openableInView) lists the children a zoomed-in view may open, and [`declutterTexts`](@core#declutterTexts) says which texts a crowded view should show.

Layouts are **structurally shared**: a child, line or link that comes out the same as in the engine's previous layout keeps the very same object, so renderers can skip it by identity.

## Filtering by your data

A filter shows only the children that match: every substation of one region, say. Each property to filter by is a facet. [`dataFacets`](@core#dataFacets) makes one for every property found in any child's `meta.data`, so the filter follows the data instead of a list written by hand:

```ts
import {
  DEFAULT_COMPOSITE_FACETS,
  CompositeLayoutEngine,
  dataFacets,
  facetOptions,
  filterLayout,
  visibleChildIds
} from '@sld-kit/core';

const layout = new CompositeLayoutEngine().layout(composite);
// Voltage, then one facet per data property: `data.region`, `data.owner.name`…
const facets = [DEFAULT_COMPOSITE_FACETS[0], ...dataFacets(layout.children)];

// What a filter UI lists: each value, with how many children it would show.
const groups = facetOptions(layout.children, facets, { 'data.region': ['Example'] });

// What the canvas draws: only the matching children, nothing moved.
const shown = filterLayout(layout, visibleChildIds(layout.children, facets, { 'data.region': ['Example'] }));
```

Every value is matched as text:

- A nested object becomes a dotted path (`owner.name`), up to `maxDepth` (3).
- An array of strings, numbers or booleans gives the child several values.
- Numbers and booleans match as their text (`"132"`, `"true"`).
- `null`, `''`, `[]` and a missing property are the "none" option ([`FACET_NONE`](@core#FACET_NONE)).
- Arrays of objects are left out.
- A property where every value differs, such as an id, is left out once it has more than 20 values (`hideUniqueAbove`): a checkbox per child filters nothing.

Facet keys get a `data.` prefix (`keyPrefix`), so they never clash with your own facets. The label is the path itself; pass `label` to word it your way. The scan covers every child, so a property only a few children have is still found, and each data object is read only once.

When the data changes, a pick can belong to a facet that no longer exists. [`keepKnownFacets`](@core#keepKnownFacets) drops those picks, so they neither filter nor show as active. The adapters' `FilterPanel` and `CompositeFilter` already apply it.

> [!TIP]
> Treat `meta.data` as read-only and replace the object to change it. Facets remember each object they read, so a change made in place isn't seen.

### Filtering positions, lines and towers

Every entity carries `data`, not only the children: the bus bars, positions and connections in each drawing, the composite's lines and its towers. [`discoverFilterScopes`](@core#discoverFilterScopes) finds facets for each kind of entity (a **scope**), so a position's properties filter positions and a line's filter lines:

```ts
import {
  CompositeLayoutEngine,
  applyFilter,
  discoverFilterScopes,
  filterVisibility,
  scopedFacetOptions
} from '@sld-kit/core';

const layout = new CompositeLayoutEngine().layout(composite);
const scopes = discoverFilterScopes(layout);

// Hide every bay that isn't a line bay, and every line that isn't a cable.
const selection = { 'position:type': ['line'], 'line:kind': ['cable'] };

// What a filter UI lists: one group per scope, each facet with its counts.
const groups = scopedFacetOptions(layout, scopes, selection);

// What the canvas draws: the matching entities, nothing moved.
const shown = applyFilter(layout, filterVisibility(layout, scopes, selection));
```

Each scope has the facets on the fields core defines, then one per property of its entities' `data`:

| Scope        | Built-in facets                                      | Keys                                   |
| ------------ | ---------------------------------------------------- | -------------------------------------- |
| `diagram`    | `voltage`, `substation` (`DEFAULT_COMPOSITE_FACETS`) | `voltage`, `data.region`               |
| `busbar`     | none                                                 | `busbar:data.busId`                    |
| `position`   | `type`, `state` (`open` / `closed`)                  | `position:type`, `position:data.owner` |
| `connection` | none                                                 | `connection:data.cable`                |
| `line`       | `kind`                                               | `line:kind`, `line:data.owner`         |
| `tower`      | none                                                 | `tower:data.material`                  |

Pass `builtIns` to replace a scope's built-ins (`[]` drops them) and `exclude` to leave a whole scope out. A scope with nothing to filter by comes back empty, so a UI shows only what there is. Keys are namespaced by scope, so one flat selection holds every scope, and the diagram keys are the same as with `dataFacets`.

What a pick hides:

- **A diagram facet** hides children, as [`filterLayout`](@core#filterLayout) does. A line to a hidden child isn't hidden itself: in box view it stays on the other box as an arrow with its name. Hide the line too (by its kind, its data or its position) and the arrow goes.
- **Any other facet** hides its entities **in place**: the child stays where it is, and so does everything else in its drawing.
- **Hiding goes down.** A hidden bus bar or position takes the connections touching it. A hidden connection takes the lines and auto-links on it, its hanging load and its snap tip. A tower goes with its last line.
- **Hiding never goes up.** A substation whose positions are all hidden still shows; only diagram facets hide substations.

In box view the positions themselves aren't drawn, so a position facet shows there through what it takes with it (lines, hanging loads), and inside opened drawings. Counts in `scopedFacetOptions` cover the entities on the children the diagram facets show, so they match what can be on screen. [`scopeFacetList`](@core#scopeFacetList) lists every scope's facets, for `keepKnownFacets` and `activeFilterCount`. `CompositeSvgExporter` takes the same `filter` (a `filterVisibility` result).

The adapters' `FilterPanel` and `CompositeFilter` take `scopes` and draw one group per scope; `labels.scopes` words the headings. Each facet in them can select or deselect all its values at once ([`pickFacetValues`](@core#pickFacetValues)). A facet with more than five values gets a search box, and while you search, those buttons act only on the values it matches.
