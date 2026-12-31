# @sld-kit/core

Headless, framework-agnostic engine for **single-line (electrical) diagrams**.
It owns the document model, matrix layout, undo/redo commands, JSON
serialization, and PowerPoint-safe SVG export — and nothing else. There are no
colors baked into geometry, no UI strings, no framework imports. Bring your own
renderer (Svelte, React, plain DOM) and your own theme.

- **No third-party runtime dependencies.** Pure TypeScript geometry and SVG
  building. Its one dependency is [`@sld-kit/schema`](../schema), the JSON
  format itself (types, validation, JSON Schema): installed with it and
  re-exported, so you import from core only.
- **ESM-only**, ships bundled types. Node ≥ 20.
- **Deterministic export.** The exporter and the live view share one
  `LayoutEngine`, so the geometry you see is the geometry you export. (To export
  the view itself, CSS colours included, use the adapters' `exportSvg`.)
- **Office-safe SVG.** Presentation attributes only — no `<style>`, no CSS
  variables, no `<marker>`, no `<foreignObject>`. Paste straight into
  PowerPoint.

```bash
npm install @sld-kit/core
```

Import everything from `@sld-kit/core`: the engine, and the file format it
re-exports (the JSON types, validators and error codes, defined in
[`@sld-kit/schema`](../schema), which comes along as a dependency). Reach for
`@sld-kit/schema` directly only in tools that need the format without the engine
(e.g. validating uploads on a server); see [The JSON format](#the-json-format-sld-kitschema).

Prefer to run something first? The [`examples/node`](../../examples/node) folder is a
copy-paste quickstart (build a diagram → export an SVG) you can run in seconds.

## Quickstart

Build a document, run undoable commands, compute layout, export SVG.

```ts
import {
  SldDocument,
  BusBar,
  Position,
  CommandStack,
  AddPositionCommand,
  BatchCommand,
  Serializer,
  SvgExporter
} from '@sld-kit/core';

// 1. A document is a grid of rows × cols with bounding bus bars.
const doc = new SldDocument({ name: 'My substation' }, { rows: 3, cols: 3 });
doc.addElement(new BusBar('bb-1', 'BB1', 0));
doc.addElement(new BusBar('bb-2', 'BB2', 2));

// 2. Commands are the only way to mutate — so undo/redo is always complete.
const stack = new CommandStack();
stack.execute(new AddPositionCommand(new Position('p1', 'L1', 'line', 1, 1)), doc);
// The bay auto-wires to the nearest element above and below (here, both bars).

stack.undo(doc); // removes the bay + its connections
stack.redo(doc); // puts them back

// Several commands as ONE undo step: do in order, undo in reverse.
stack.execute(
  new BatchCommand('Two bays', [
    new AddPositionCommand(Position.of({ label: 'L2', type: 'line', row: 1, col: 0 })),
    new AddPositionCommand(Position.of({ label: 'L3', type: 'line', row: 1, col: 2 }))
  ]),
  doc
);

// 3. Persist as JSON (validated, versioned) …
const json = Serializer.toJSON(doc);
const reopened = Serializer.fromJSON(json); // throws SldParseError on bad input

// 4. … and export a standalone SVG string.
const svg = new SvgExporter().export(reopened);
```

## Authoring connections

A `Connection` joins two `Endpoint`s. Build them with the `element` / `external`
helpers instead of hand-writing the discriminated union — they omit optional
fields (`tap`, `side`, `direction`) so the layout can derive them:

```ts
import { Connection, element, external, newId } from '@sld-kit/core';

// position ↔ bus bar
new Connection(newId(), '', element('pos-1'), element('bb-1'));

// position ↔ external feeder (direction/side optional — derived when omitted)
new Connection(newId(), '', element('pos-1'), external({ asset: 'line', label: 'FEEDER A', direction: 'up' }));
```

## Readable element factories

The positional constructors are terse but easy to misorder, and force you to
mint an id even when you don't care. Every element also has an options-object
factory, `.of(...)`, that reads clearly and defaults `id` (to `newId()`) and
`label` (to `''`):

```ts
import { BusBar, Position, Connection, element, external } from '@sld-kit/core';

BusBar.of({ label: 'BB1', row: 0 });
Position.of({ type: 'line', label: 'L1', row: 1, col: 0 }); // id minted for you
Connection.of({ from: element('pos-1'), to: external({ asset: 'line', label: 'FEEDER A' }) });
```

The factories are pure sugar — same objects, same behavior as the positional
constructors (which stay for back-compat and hot paths). Pass `id` when you need
a specific one (e.g. a shared id across documents for the composite editor).

## Batch authoring (place first, wire in one call)

Wiring a whole diagram by hand — or one `AddPositionCommand` at a time — is
verbose. When you already know the layout (e.g. reading a diagram top-to-bottom,
or generating one), place the bars and bays first and let the rest follow:

```ts
import { SldDocument, BusBar, Position, autoWire } from '@sld-kit/core';

// Grid omitted → starts 0×0 and grows to fit.
const doc = new SldDocument({ name: 'My substation' });
doc.addElement(new BusBar('bb-1', 'BB1', 0));
doc.addElement(new BusBar('bb-2', 'BB2', 2));
doc.addElement(new Position('p1', 'L1', 'line', 1, 0));
doc.addElement(new Position('p2', 'L2', 'transformer', 1, 1));

autoWire(doc); // series-wires every bay to its column, spawns each feeder…
// autoWire calls doc.fitGrid() first, so the document is valid by construction.
```

`autoWire(doc, { externals })` is the batch form of `AddPositionCommand`: it adds
every series connection (bar↔bay, bay↔bay) each column needs and, unless
`externals: false`, the outgoing feeder for each external-typed bay (the
`EXTERNAL_POSITION_TYPES`: `line`/`transformer`/`renewable`/`storage`/`demand`/`reactor`/`machine`). It never double-wires a
link, so it can top up a partially-wired document. It mutates directly (a
construction step, not an undoable edit); reach for `AddPositionCommand` when you
need one interactive, undoable insertion instead.

`doc.fitGrid({ pad })` sizes `rows`/`cols` to exactly contain the current
elements (plus optional `pad` empty lanes), so you never have to count
dimensions up front. It only grows or tightens to fit — it never moves an
element.

For the fully declarative form, `buildDocument(spec)` composes all of the above:
describe the bars, the columns of bays, and each bay's outgoing feeder, and get
back an auto-named, auto-sized, wired **and validated** document (it throws
`SldParseError` if the spec is inconsistent):

```ts
import { buildDocument } from '@sld-kit/core';

const doc = buildDocument({
  meta: { name: 'My substation' },
  busbars: [
    { label: 'BB1', row: 0 },
    { label: 'BB2', row: 4 }
  ],
  bays: [
    {
      col: 0,
      positions: [
        { type: 'line', row: 1, feeder: { asset: 'line', label: 'FEEDER A' } }, // toward BB1
        { type: 'central', row: 2 }, // auto-named central-1
        { type: 'line', row: 3, feeder: { asset: 'line', label: 'FEEDER B' } } // toward BB2
      ]
    }
  ]
});
```

Positions are auto-named per type (`line-1`, `line-2`, `ren-1`, …) unless you
pass a `label`; supply `prefixes` to rename the counters. Feeders are
**explicit** — each hangs off the specific position it leaves from
(`position.feeder`), not implied by position type — so the spec states exactly
what leaves the diagram, and a column can carry several feeders (e.g. one off the
top position toward the top bar and one off the bottom). Give a feeder an `id`
for a stable, shareable connection id — e.g. a tie-line a composite auto-links by
matching the same id across two diagrams. Busbars and positions also accept an
optional `id` (to address them later, e.g. switch state). Busbars, positions and
feeders all accept an opaque `data` value (e.g. a bus number, or a line's
commissioning date). A position between two bars wires to both, which is
how you express a double bus with a coupler. Anything the spec can't express
stays reachable through the explicit element/command API.

Two finer controls cover layouts drawn the utility way:

- **`feeder.tap` / `feeder.side`** pin where a feeder leaves. `tap: 'below'`
  taps the row gap under its position (e.g. between the top and central breaker
  of a breaker-and-a-half diameter), and `side: 'left'` runs its lane on the
  left of the column. Omitted, the layout derives both: a bay outside the bar
  block taps on the side away from the bars, so it sits between bar and feeder
  (bar → position → tie, and opening the bay cuts the tie); a bay between bars
  taps toward mid-bay. A left/right feeder off an outer bay leaves its far edge,
  then turns; several in the same outer gap stack outward in lanes (shortest run
  innermost, hopping over crossing stems), and the canvas grows to fit.
- **`position.bars`** lists extra bus bars (by `id` or `label`) a position also
  wires to. Series wiring only reaches the nearest element on each side, so a
  bay drawn on one side of a double busbar (both bars below it) lists both:

```ts
buildDocument({
  busbars: [
    { label: 'JBP1', row: 1 },
    { label: 'JBP2', row: 2 }
  ],
  bays: [
    {
      col: 0,
      positions: [
        {
          type: 'line',
          row: 0,
          bars: ['JBP1', 'JBP2'],
          feeder: { asset: 'line', label: 'NORTH 1', direction: 'up', tap: 'above' }
        }
      ]
    }
  ]
});
```

External assets are `line`, `transformer`, `transformer3w`, `renewable`,
`storage`, `demand`, `reactor` (a shunt reactor, drawn as an inductor coil) and
`machine` (a synchronous machine, drawn as a circle with "SM"). Build pickers
from the exported, ordered `EXTERNAL_ASSET_KINDS` (and position-type pickers
from `DEFAULT_POSITION_TYPES`) rather than a hand-written list, so a future kind
shows up everywhere at once. `EXTERNAL_POSITION_TYPES` lists the bay types that
auto-spawn the external of the same name.

### Three-winding transformers (`transformer3w`)

A three-winding transformer (e.g. an autotransformer with a tertiary) is still
**one feeder**: a line needs its own bay, so a bay never carries two. Its
external endpoint keeps the usual `label` for the main far winding and adds a
`branch` for the third one — its own `id` and `label`, drawn as a stub off the
three-circle glyph with its own arrow:

```ts
{ type: 'transformer', row: 3, feeder: { asset: 'transformer3w', label: '220 kV', id: 'ATP1', branch: { label: '33 kV' } } }
```

`FeederSpec` is a variant on `asset`: TypeScript requires `branch` on a
`transformer3w` and rejects it on any other asset, and the validator enforces
the same for JSON input. A branch `id` is an external id like a feeder's (unique
in the document, generated when omitted): in a composite it is a snap target, a
line anchor and an auto-link key, so the main end can tie to the 220 kV diagram
while the branch ties to a 33 kV one. Give each document's branch an id only its
intended peer shares. `connectionForExternalId(doc, id)` finds the connection
behind either kind of id. A long feeder label on
an outer column widens that side of the canvas just enough to stay visible.

When a properties dialog edits an existing external endpoint, rebuild it with
`updateExternal(prev, { asset, label, direction?, side?, branchLabel? })`
instead of by hand: it keeps a `transformer3w`'s branch id (and label, unless a
new one is given), mints a branch when switching _to_ `transformer3w`, and drops
it when switching away — so the saved document always validates.

```ts
const prev = json.to.kind === 'external' ? json.to : undefined; // json: a ConnectionJson
json.to = updateExternal(prev, { asset: 'transformer3w', label: '220 kV' });
```

Start without ids or data (ids are generated) and add them as you enrich the
model. Explicit ids must be unique, and core catches clashes where they happen:

- `buildDocument` checks the whole spec first. It throws one `DuplicateIdError`
  listing every clash and where it is (e.g.
  `duplicate id "p" (position col 0 row 1, feeder "F3")`) before building
  anything.
- At runtime, `SldDocument.addElement` and `CompositeDocument.addChild` /
  `addLine` reject an id that is already taken. The document is left
  unchanged, and a failed command never enters undo history.

`DuplicateIdError` extends `SldParseError` and carries the clashing `ids`, so a
Node script or an editor can catch it and point at the offending element.
`data` passed to `buildDocument` is deep-copied, so elements never share an
object.

## Theming

The core is headless: all export colors come from an injected `SldTheme`, and
`DEFAULT_THEME` reproduces a sensible light palette. Pass a partial theme to
override just what you need — it is deep-merged over the default.

```ts
import { SvgExporter, DEFAULT_THEME } from '@sld-kit/core';

const svg = new SvgExporter().export(doc, {
  theme: {
    positionTypes: {
      line: { fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e' }
      // other types keep their DEFAULT_THEME colors
    },
    structure: { busbar: '#111827' }
  }
});
```

Live-view theming (dark mode, CSS custom properties) is a renderer concern and
lives in your app, not here.

### Formatting overlay (`resolveElementFormat`)

Beyond per-type fill colors, a theme can carry **one property-agnostic styling
seam**: `resolveElementFormat(el) => ElementFormat`. The core never reads `data`
or knows any domain concept — **the consumer** supplies a function that inspects
whatever it wants (a `data` field, a CIM class, a commissioning date) and returns
a generic `ElementFormat`, layered on top of the per-type color. `ElementFormat`
fields are all office-safe presentation attributes, so exports still paste into
PowerPoint:

- `strokeWidth`, `dashArray`;
- `fill`: a position's or bus bar's fill, e.g. a voltage colour;
- `fillOpacity`: scales the default fill's translucency, or is the absolute
  alpha of a literal `fill`;
- `stroke`: a connection's or composite line's colour (e.g. grey for a
  de-energised one), or a position's or bus bar's border;
- `text`: a position's or bus bar's label colour.

```ts
// Consumer policy: dash + ghost anything the app considers "future".
const byFuture = (el) =>
  getElementData<{ future?: boolean }>(el)?.future ? { dashArray: '6 3', fillOpacity: 0.45 } : undefined;

const svg = new SvgExporter().export(doc, { theme: { resolveElementFormat: byFuture } });
```

Absent a resolver (as in `DEFAULT_THEME`) the overlay is a no-op and output is
byte-for-byte unchanged. Feed the **same** resolver to the adapters' views
(their `formatResolver` prop): they draw every field exactly as the exporter
does, so one rule styles both. Composite tie-lines are
backed by more than one connection; `firstFormat(linkConnections(link, children),
resolve)` (and `lineConnections` for hand-drawn lines) styles a tie-line from the
first backing connection the resolver formats — so tagging **either** diagram is
enough, still with zero domain knowledge in the core. A worked commissioning
example (a `data.sld.commissioning` reader mapped to formats) lives in the Svelte
example app, not in the library.

### Switching state (`Position.state`)

A position (bay) has an optional first-class `state: 'open' | 'closed'`. When
it's absent, the bay is closed. Switching state is part of the electrical model
(CIM `Switch.open`), so it lives on the element, not in `data` (see
[ADR 0002](../../design/adr/0002-switch-state.md)).

- **Reading it:** use `effectiveState(pos)`. Today it returns `pos.state ?? 'closed'`.
  Once sub-element breakers carry state, it will derive the bay's state from
  them, and callers won't notice.
- **Setting it:** pass it to `Position.of({ state })` or `buildDocument`'s
  position spec, and toggle it undoably with `UpdateElementCommand`
  (`{ ...before, state: 'open' }`).
- **Default look:** open bays render faded and dashed, from the theme's
  `switchOpenFormat` (default `SWITCH_OPEN_FORMAT`). Every connection _directly_
  touching an open bay renders grey and dashed: its stems to the bars, its
  feeder, and any composite link or line anchored to it. That comes from
  `switchOpenConnectionFormat` (default `SWITCH_OPEN_CONNECTION_FORMAT`).
  - Both adapters and the exporters apply these looks. Your
    `resolveElementFormat` / `formatResolver` still wins when it returns a
    format.
  - `resolveFormat(el, resolver, { doc })` is the shared rule. A connection
    needs its `doc` to know its endpoints' state.
  - `linkFormat` and `lineFormat` resolve composite links and lines.
  - Deeper de-energisation (lines cut off further away) is topology, left to
    your resolver.
  - Diagrams without `state` render exactly as before.

## Open position types

The defaults (`DEFAULT_POSITION_TYPES`) — `line`, `transformer`, `central`,
`renewable`, `reserve`, `storage`, `demand`, `reactor`, `machine`, `coupler` —
are suggestions, not a closed set. `central` is the middle breaker of a
breaker-and-a-half diameter; `coupler` is a bus coupler (the bay tying the bars
of a double bus). Neither carries an external, so neither auto-spawns a feeder
arrow. `PositionType` accepts **any string**, so you can model domain-specific
bays:

```ts
new Position('p', 'bypass-1', 'bypass', 1, 0);
```

An unknown type renders with the theme's `fallbackPositionType` palette and
auto-names from the type string (`bypass` → `bypass-1`). Supply your own
theme entries and naming prefixes to style and name them exactly.

## Metadata: the opaque `data` channel

Attach arbitrary domain data to any element or to the document. The library
**carries it through every serialization roundtrip but never reads it** — it
does not affect layout, wiring, naming, or export (the React Flow `node.data`
pattern).

```ts
import { UpdateElementCommand, getElementData } from '@sld-kit/core';

interface BayData {
  commissionedAt: string; // ISO date
  ratingA: number;
  owner: string;
}

// Write (undoable, like any edit):
stack.execute(
  new UpdateElementCommand(pos.toJSON(), {
    ...pos.toJSON(),
    data: { commissionedAt: '2024-05-01', ratingA: 1200, owner: 'ACME' }
  }),
  doc
);

// Read (typed at the boundary; this is a cast, not a validation):
const info = getElementData<BayData>(doc.getElement(pos.id)!);
info?.ratingA; // number | undefined
```

**Contract:** `data` must be JSON-serializable (structured-cloneable — no
functions, no `Date`; use ISO strings). The library omits the field entirely
when unset, so documents without metadata are unchanged.

**When _not_ to use it:** anything you need to query, index, or join in a
database. `data` travels inside the diagram JSON and is not queryable. For
DB-backed metadata, keep your own table keyed by the element's stable
`ElementId` and join at render time (the "sidecar" pattern). Use `data` for
attributes that must travel _with_ the exported file.

**Showing `data` on bus bars.** A bar's label defaults to its own `label`
(`BB1`). To show something else, such as a bus number kept in `data`, pass a
`busBarLabel` resolver to the `LayoutEngine`. The layout resolves the text, so
the live view and the SVG export always agree. Where the label sits uses the
same `LabelAnchor` slot names as a composite child's name label, relative to
the bar. `top-left` (the default) puts it above the bar's left end. Long labels
can run into the first bay's stem there, so you can opt into `center-left`
instead, which places it beside the bar's start and widens the left margin to
fit:

```ts
const engine = new LayoutEngine(
  { ...SLD_LAYOUT, busBarLabelAnchor: 'center-left' }, // default 'top-left'
  { busBarLabel: (bar) => getElementData<{ busId?: number }>(bar)?.busId?.toString() } // null/undefined keeps bar.label
);
```

### Reserved `data` namespaces (`sld`, `cim`)

To let library conventions and future adapters share the same `data` bag without
clobbering each other, top-level keys under `data` are **namespaced**: `sld` for
this library's own conventions, `cim` for the (planned) CIM adapter, and any
other key is yours.

```
data: { sld?: {…}, cim?: {…}, /* your keys */ }
```

Domain conventions like **commissioning** (new vs. existing assets — a `date`
and/or open `category` under `data.sld.commissioning`) are **consumer-owned**,
not part of this library: the Svelte example app ships a small `commissioning`
module (typed accessors + a `resolveElementFormat` policy) demonstrating the
pattern. The core stays domain-agnostic — it only roundtrips `data` and applies
whatever [`resolveElementFormat`](#formatting-overlay-resolveelementformat) you
give it. A future `@sld-kit/cim` adapter would map `data.sld.commissioning` onto
CIM's `Asset.lifecycleDate` / `lifecycleState`.

## Composite diagrams ("diagram of diagrams")

Place several diagrams on one canvas with rigid transforms; children that share
an external connection id are auto-linked.

```ts
import {
  CompositeDocument,
  DiagramInstance,
  MapResolver,
  CompositeLayoutEngine,
  CompositeSvgExporter
} from '@sld-kit/core';

const composite = new CompositeDocument({ name: 'Overview' });
composite.addChild(new DiagramInstance('c1', 'level-400', 0, 0, 90));
composite.addChild(new DiagramInstance('c2', 'level-220', 400, 60, 90));

// Resolve child library ids to their JSON (your store; MapResolver for tests).
composite.resolveChildren(new MapResolver(libraryJsonById));

const layout = new CompositeLayoutEngine().layout(composite);
const svg = new CompositeSvgExporter().export(composite);
```

`layout.snapTips` holds the draw-mode snap targets: one point per external
feeder (and per three-winding branch), exactly where a line anchored to it
attaches in the active view.

In box view, every feeder that no manual line anchors and no auto-link joins
leaves its box on its own (`layout.hangers`): a short lead, the asset glyph and
the feeder label. An asset that **ends at** the child (`renewable`, `storage`,
`demand`, `reactor`, `machine`: see `HANGING_ASSETS`) closes the lead. A
transformer carries on past its glyph to an arrowhead (`arrow`), and a line,
which has no glyph (`terminus` is absent), ends in one: what they connect to
isn't in the composite. A three-winding one hangs once with both its labels
while both ends are free, else by its free end.
When `filterLayout` hides the box at one end of a line or auto-link, the other
end becomes such a tie too, with the line's name. An auto-link through a
transformer carries its symbol (`link.glyph`), since boxes don't draw it.
Renderers style a hanging tie with `hangerFormat`, like links with `linkFormat`.
On a crowded box side (labels wider than the gap between ties), the layout
staggers the leads so the labels clear each other: alternate leads lengthen a
row (`HANGING_STAGGER_STEP`), or the leads form a staircase with each label
leaning away from the longer ones. A staggered tie records it in `stagger`; its
`points`, glyph and label already include it.

**Line routing** (`CompositeLine.routing`, or `meta.defaultRouting` for every
line and auto-link) is one of:

- `straight` (the default): stored vertices are drawn as-is.
- `orthogonal`: the floating-connector router lays out axis-aligned runs with
  sharp 90° bends. When a route would cut through another child, it detours
  around every child box with as few bends as possible. Output is deterministic,
  and a route with nothing in its way is left unchanged. Parallel routes between
  the same two box sides bend on separate lanes (`PARALLEL_LANE_SPACING` apart),
  nested so they don't cross.
- `curved`: the same route as `orthogonal`, but each bend is drawn as a circular
  arc. The layout sets `cornerRadius` on that line or link (the engine option
  `cornerRadius`, default `CURVE_RADIUS`); `points` stay the sharp polyline.
  Render with `connectionPath(points, undefined, hopRadius, cornerRadius)`, and
  draw link dots at `linkNodeDots(link)`. The export does both for you.

Avoidance is tuned on the router:
`new OrthogonalRouter(STUB_LENGTH, ALIGN_TOLERANCE, { avoidObstacles: false, clearance: 12, minJog: 24 })`,
passed as the engine's third constructor argument (`minJog`: jogs shorter than this
are straightened when possible; `0` keeps them). `SetDefaultRoutingCommand`
changes the default routing undoably.

### Line names

A line can carry its own name (e.g. `L-400 kV West-South 1`), distinct from the
far-end feeder labels each child draws. The layout places it in
`line.nameLabel` (text, anchor, rotation, size), and the canvas and exporter
draw that same placement.

```ts
import { CompositeLine, AddLineCommand, SetLineNameCommand, CompositeLayoutEngine } from '@sld-kit/core';

// Name an auto-link: materialize it as a straight line whose id is the shared
// connection id (one undo step; it replaces the auto-link exactly).
const link = layout.links.find((l) => l.connectionId === 'south-west-1')!;
stack.execute(
  new AddLineCommand(
    CompositeLine.fromLink(link, {
      name: 'L-400 kV West-South 1',
      namePlacement: { along: 'middle', side: 'above', orientation: 'parallel' }
    })
  ),
  composite
);

// Rename / move the name of an existing line, undoably.
stack.execute(new SetLineNameCommand('south-west-1', before, { name: 'L-400 kV West-South 1' }), composite);

// Normal size, matched to the labels around the lines (default 12).
const engine = new CompositeLayoutEngine(undefined, undefined, undefined, { lineNameFontSize: 16 });
```

- **Placement:** `along` is `start` / `middle` / `end`, `side` is `above` /
  `below`, and `orientation` is `parallel` / `perpendicular` / `horizontal`.
  `start` and `above` are measured in the line's **reading direction** (left to
  right, bottom to top when vertical), not in vertex order, so swapping the two
  diagrams keeps the name in place.
- **Always readable:** rotated names are flipped to read left to right. Runs
  within 10° of vertical read bottom to top. A name never sits on a short jog of
  an orthogonal route, and at `middle` it keeps clear of a transformer glyph.
- **Sized to its line:** a name is never wider than 90% of the line's longest
  straight run (bends ignored). On a very short line it stops shrinking at half
  its normal size and overhangs the line.
- **Zoom-aware (adapters, opt-in):** `nameLabel.maxFontSize` is how far a canvas
  may grow the name when zoomed out (`readableLineNameSize`, re-placed with
  `lineNameLayout`). The export always uses the layout size.
- Names and `lineLabels` rows keep clear of each other, of lines and of boxes:
  a text whose spot collides flips sides or slides along its line; on a line
  with no clear spot beside it (tightly packed parallel ties) it becomes a
  callout just outside the group, with a thin leader ending in a dot on its own
  line (`label.leader` / `nameLabel.leader`). `ln.labelSlot` / `ln.nameSlot`
  record the move. A text with a clear spot never moves. Names are always on,
  Office-safe in the export (plain `<text>`, leaders as `<path>` + `<circle>`),
  and unnamed composites export byte-for-byte as before.

See [`design/composite-internals.md`](../../design/composite-internals.md#line-names) for the full rules.

### Asset counts (`tallyComposite`)

`tallyComposite(composite, { category })` counts the positions of every
**resolved** child by type, by a category you define, and as a type × category
cross-tab, for an "assets at a glance" legend. The library never reads `data`
for this. Your `category` callback returns the key (`undefined` → the `''`
bucket):

```ts
import { tallyComposite } from '@sld-kit/core';

const t = tallyComposite(composite, {
  category: (pos) => getElementData<{ status?: string }>(pos)?.status ?? 'existing'
});
t.total; // every counted position
t.byType.renewable; // per type (t.types lists them in display order)
t.cells.line?.future; // the cross-tab
t.unresolved; // children left out (missing/corrupt → placeholder)
```

- Every placed instance counts, so a library diagram placed twice is counted twice.
- Unresolved children have no content. They are **excluded** from every count and
  reported in `unresolved`, so a UI can say "1 diagram not found".
- `types` lists the `DEFAULT_POSITION_TYPES` first, in their canonical order, then
  custom types in first-seen order.
- `tallyPositions(docs, opts)` does the same over plain `SldDocument`s.

### Large composites: placement, locks and a frozen layout

Helpers for composites with tens or hundreds of children, such as a whole grid
imported at once. Full rules in
[`design/composite-internals.md`](../../design/composite-internals.md#large-composites).

- **Geographic placement.** A diagram can carry `meta.location: { lat, lng }`
  (optional; validated, roundtripped). `projectLocations` turns locations into
  plane points (north up), and `arrangeByAnchors(items, { gap, compaction })`
  places boxes without overlaps while keeping who sits west / north of whom.
  `compaction` runs from `0` (true distances) to `1` (even spacing) and also
  caps the overall size. Without locations, `arrangeByLinks(items, links, { gap })`
  places boxes by what joins them, so lines stay short and separate networks sit
  apart. `removeOverlaps(rects, { gap, fixed })` is the
  separation step on its own; a frame trapped between `fixed` ones with no
  room between them jumps to the nearest spot clear of all of them, so no
  movable frame ends up overlapping a fixed one. `findOverlaps(rects, { gap })`
  only reports the pairs that overlap (e.g. to warn about two locked children
  that can't both keep their spot). `resolveDrop(rects, movedIds, { gap,
strategy })` says where a drop may land: the moved frames go as one rigid
  block, the rest hold still, and it returns the smallest offset that clears
  them (`'nudge'`, default) or `null` when the drop overlaps (`'reject'`).
- **Detail spread.** `new CompositeLayoutEngine(…, { detailSpread: {} })`: in
  detail view each drawing is centred on its box and overlapping drawings are
  pushed apart, at layout time only. A child's `x` / `y` stays its box-view
  position. `layout(doc, { fixed })` keeps children put (e.g. one being dragged);
  `child.spreadOffset` says how far a drawing was moved.
- **Locks.** `DiagramInstance.locked` (saved; absent = unlocked) pins a child's
  position in both views: no layout algorithm moves it. It's about position
  only: its lines still route and it can be deleted.
  `SetChildrenLockedCommand(ids, locked)` locks or unlocks several at once, as
  one undo step.
- **Multi-select.** `childrenInRect(layout, rect, { mode })` lists the children
  a world rect covers (e.g. a marquee), in z-order: `'intersect'` (default,
  section boxes when split) or `'contain'`. `removeChildrenCommand(doc, ids)`
  deletes several children and every line touching them as one undo step. A
  group move is a `BatchCommand` of `TransformChildCommand`s; a bulk lock is
  one `SetChildrenLockedCommand`.
- **Search.** `searchChildren(layout, query, { fields, limit })` finds
  children by typing: case- and accent-insensitive substring (`LIKE '%q%'`)
  over the name, library id and instance id by default, or any texts
  `fields(child)` returns. Best first (exact, field start, word start,
  anywhere); each hit carries its `bounds` for a `flyTo`. `matchRange(text,
query)` gives the span to highlight.
- **Layer filter.** Show only the children whose properties match. A facet
  `{ key, label, value(child) }` is one property (the accessor is yours, so it
  can read `meta.data`); `DEFAULT_COMPOSITE_FACETS` covers voltage and
  substation. A `FilterSelection` holds the picked values per facet: OR within
  a facet, AND across facets. `facetOptions(children, facets, selection)` lists
  each facet's values with contextual counts, `visibleChildIds` says what shows
  (`null`: everything), `facetsHiding(child, …)` says which facets hide one, and
  `filterLayout(layout, visible)` hides the rest **in place**: nothing moves,
  the lines touching a hidden child go with it, `bounds` frames what's left.
  `CompositeSvgExporter` takes the same set as `visible`.
- **Frozen layout.** With `{ freeze: true }`, layouts change only where the
  document did: a line keeps its route until one of its own ends moves, and
  in detail view only moved or new drawings are placed. A drag then touches
  only what is dragged. `engine.invalidate(doc?)` forgets the frozen state.
- **Tidy.** `tidyCommand(doc, engine, { includeLocked })` re-routes everything,
  re-solves the spread and, in box view, pushes overlapping boxes apart. It
  returns one undoable command for what moved, or `null`. Locked children stay
  put unless `includeLocked`.

- **Detail view is for a small set.** With more than `maxDetailChildren`
  shown children (option, default `DEFAULT_MAX_DETAIL_CHILDREN` = 100;
  `Infinity` lifts it), a detail layout comes out as the box view, flagged
  `detailLimited`; `layout.boxMode` is the view it is. Request options:
  `visible` (detail view lays out only these children: a filtered subset is
  quick) and `boxMode` (box or detail for this pass, whatever `meta.boxMode`
  says). A composite with more than 100 children saved in detail view now
  opens as boxes.
- **Opening the children in view.** `openableInView(boxLayout, view, max)`
  (default 25) lists the children a zoomed-in box view may open into their
  drawings; pass them as `expanded` with `spreadExpanded: { within }` and the
  drawings push their neighbours apart (only children meeting `within` move).
- **Decluttering.** `declutterTexts(childrenInView(layout, view), { lineTexts,
elementLabels })` says which ranks of text a view shows, from how crowded it
  is: children's own names always; line ratings, names and hanging-tie labels
  up to 150 in view; labels inside drawings up to 30.

Layouts are **structurally shared**: a child, line, auto-link or hanging tie
that comes out the same as in the engine's previous layout of that composite
keeps the very same object, so renderers can skip it by identity (React
`memo`, Vue `shallowRef`, Svelte `immutable`). Treat layouts as read-only.
Measurements and the canvas side (culling, level of detail, panning) are in
[`design/composite-internals.md`](../../design/composite-internals.md#rendering-at-scale-canvas).

## Serialization & compatibility

The JSON format is defined by [`@sld-kit/schema`](../schema) (its types, its
JSON Schema files, usable from any language, and its validation rules) and
re-exported by core. `Serializer` (diagrams) and `CompositeSerializer`
(composites) are the bridge between that JSON and core's live documents: they
validate through the schema, then build an `SldDocument` / `CompositeDocument`,
and write them back.

`Serializer` validates and (if needed) migrates unknown input, throwing an
English `SldParseError` with a user-presentable message on malformed data. Each
error also carries a stable `code` (e.g. `D090`, see schema's rule catalogue)
and a JSON Pointer `path` to the offending value, so an app can localize the
message or highlight the field. The
current schema is **version 2**; v1 documents upgrade transparently on load. The
`data` field and `meta.location` are additive and optional, so the schema stays
at v2 and every existing document loads unchanged.

For a fix-then-recheck loop (an editor surfacing every issue at once, or an LLM
self-correcting generated JSON), use the non-throwing validators that return the
**full** error list instead of throwing on the first:

```ts
const { ok, errors } = Serializer.check(untrustedJson); // errors: SldParseError[]
const liveErrors = doc.validate(); // same rules, in-memory doc
const composite = CompositeSerializer.check(untrustedComposite); // same shape, for composites
```

`CompositeSerializer.check` is the composite twin: it lists every problem with
the children, port pins and manual lines in one pass. Only a few problems stop
it early, because nothing else can be checked: input that isn't an object, a
missing or too-new `version`, a `kind` other than `'composite'`, or a missing
`children` list. `CompositeSerializer.validate` / `fromJSON` still throw, and
they throw the first error `check` reports.

`SldDocument` mutations are intentionally not validated on the fly (an editor
passes through transiently-invalid states while dragging), so call `validate()`
when you want to check — e.g. before an export or a save.

### Batch import

`ImportPlan` plans an import of many diagram and composite files at once, such
as a whole folder. It is pure and storage-free. Per file, it:

- reports `Invalid JSON: …`, or every validation error (through the two
  `check`s);
- warns about an id seen earlier in the batch and a name already in your library;
- gives every valid document a fresh id, so an import never overwrites;
- relinks composite children to the new ids of the batch's diagrams, keeps
  children already in your library, and warns about the rest.

Saving stays yours, and the flow is two-step so a composite only relinks to
diagrams that were actually saved:

```ts
const plan = new ImportPlan({ existingIds, existingNames }); // anything with has(): a Set, a storage lookup…
for (const file of files) plan.add({ path: file.name, text: isJson ? await file.text() : undefined });
const diagrams = plan.diagrams(); // re-identified JSON, ready to persist
save(diagrams).forEach((outcome, i) => plan.markSaved(diagrams[i], outcome)); // { ok } | { ok: false, error }
const composites = plan.composites(); // relinked to the diagrams that saved
save(composites).forEach((outcome, i) => plan.markSaved(composites[i], outcome));
const results = plan.results(); // one per file, in input order
```

- **Statuses:** each result's `status` is `imported`, `warning` (imported, with
  messages), `error` or `skipped` (a file passed without `text`).
- **`add()` is synchronous:** you can yield between files to repaint a
  progress bar.
- **One-shot:** `planImport(inputs, context)` adds them all at once. A diagram
  you never mark counts as saved.
- **What stays in your app:** reading files (filtering dotfiles), persisting,
  handling full storage, and the UI.

### Exporting a composite with its diagrams (.zip)

A composite file refers to its diagrams by `libraryId` only. `bundleComposite`
writes the composite plus every resolved child's diagram (each with
`meta.id` = its `libraryId`), and `zipFiles` / `unzipFiles` pack and unpack
them with no dependency, so the batch import above reopens the same grid:

```ts
import { bundleComposite, zipFiles, unzipFiles } from '@sld-kit/core';

const bundle = bundleComposite(composite); // { folder, files: [{ path, text }], unresolved }
const bytes = await zipFiles(bundle.files); // Uint8Array, e.g. downloadBlob(`${bundle.folder}.zip`, …)

const files = await unzipFiles(bytes); // throws SldParseError for a damaged / non-zip file
const plan = new ImportPlan({ existingIds, existingNames });
for (const f of files) plan.add(f);
```

Entries are deflated with `CompressionStream('deflate-raw')` where available
and stored otherwise; names are UTF-8 and checksums are verified on read.
Auto-routed bends are recomputed on reopen. Details in
[`design/composite-internals.md`](../../design/composite-internals.md#a-composite-with-its-diagrams-zip).

## The JSON format (`@sld-kit/schema`)

Since 0.25.0 the file format is defined in its own zero-dependency package,
[`@sld-kit/schema`](../schema), so tools in any language can share it: JSON
Schema files, a rule catalogue with stable error codes, and a conformance suite.
Core depends on it and **re-exports all of it**, so nothing changes for app
code: `SldDocumentJson`, `SldParseError`, `DEFAULT_POSITION_TYPES` and every
other format name still import from `@sld-kit/core`, along with the new ones
(`checkDiagram`, `DIAGRAM_RULES`, …).

```ts
import { Serializer, SldParseError, type SldDocumentJson } from '@sld-kit/core'; // app code
import { checkDiagram } from '@sld-kit/schema'; // a tool that needs only the format
```

Files are unchanged: every v1/v2 document loads and saves exactly as before.

## API surface

Everything is exported from the package root: document + elements
(`SldDocument`, `BusBar`, `Position`, `Connection` — each with an `.of({...})`
options factory — and the `element` / `external` endpoint helpers), `Grid`,
`LayoutEngine`,
the `CommandStack` and command classes (plus `BatchCommand`, which groups several into one undo step), the batch-authoring helpers `autoWire`
and `buildDocument`, `Serializer` / `SldParseError` (and the rest of the JSON
format, re-exported from `@sld-kit/schema`),
`SvgExporter` / `SvgBuilder`, the `SymbolRegistry` and default symbols, the
theme (`SldTheme`, `DEFAULT_THEME`, `resolveTheme`, `positionColors`, and the
generic formatting seam `ElementFormat` / `elementFormat` / `firstFormat`),
the metadata helper `getElementData`, the asset counters `tallyPositions` /
`tallyComposite`, `laneRemovalBlocker` (why a row / column can't be removed:
`'last'`, `'bar'` or `'occupied'`, checked before `RemoveLaneCommand`), the
batch import (`ImportPlan` / `planImport`) and its counterpart
`bundleComposite` with `zipFiles` / `unzipFiles`,
and the composite classes (`CompositeDocument`,
`DiagramInstance`, `CompositeLayoutEngine`, `CompositeSerializer`,
`CompositeSvgExporter`, `Transform2D`, `MapResolver`, the box-view section
helpers `layoutSectionBoxes` / `sectionWorldCorners`, the line-name helpers
`placeLineName` / `lineNameLayout` / `fittedLineNameSize` /
`readableLineNameSize`, the placement helpers `removeOverlaps` /
`findOverlaps` / `resolveDrop` / `projectLocations` / `arrangeByAnchors` /
`arrangeByLinks`, the selection helpers
`childrenInRect` / `removeChildrenCommand`, the search helpers `searchChildren` /
`matchRange` / `normalizeSearchText`, the layer-filter helpers `filterLayout` /
`facetOptions` / `visibleChildIds` / `facetsHiding` (+ `DEFAULT_COMPOSITE_FACETS`),
the view helpers `childrenInView` / `declutterTexts` / `openableInView` (+
`DEFAULT_DECLUTTER`, `DEFAULT_OPEN_IN_VIEW`, `DEFAULT_MAX_DETAIL_CHILDREN`),
and `tidyCommand`).

See the [documentation](https://adrisanchu.github.io/sld-kit/docs/core/) for guides and the full API reference, and [`design/`](../../design) for internals. For agents, [`llms.txt`](https://adrisanchu.github.io/sld-kit/llms.txt) serves the same docs as markdown, and [Generating diagrams with an LLM](https://adrisanchu.github.io/sld-kit/docs/core/guides/generating-with-an-llm/) has a model write a `buildDocument` spec.

## License

MIT © Adrian Sanchez R
