# Composite internals

The detailed rules behind composites ("diagrams of diagrams"): how the layout
resolves, routes, labels and spreads them. To learn to **use** composites, read
the website guide,
[Composite diagrams](https://adrisanchu.github.io/sld-kit/docs/core/guides/composite-diagrams/)
(source: `docs/core/30-guides/40-composite-diagrams.md`). Keep usage there and
the behaviour rules here.

A **composite** places several single diagrams on one canvas, each with a rigid
body transform (translate + rotate). It is a sibling document type to
`SldDocument`, with its own model, layout engine, serializer, and exporter — it
does not extend the single-diagram path, so it carries zero risk to it.

## Model

- **`CompositeDocument`** — `meta` + an ordered map of children. Mutations are
  command-driven, exactly like `SldDocument`.
- **`DiagramInstance`** — one placed child: a `libraryId` (a reference to a
  library diagram), a per-composite instance `id` (the same diagram may be
  placed twice), and a transform `(x, y, angleDeg)`. It caches its `resolved`
  document once looked up. Also carries the always-on name label's placement
  (`labelAnchor` + `labelDirection`). Use `DiagramInstance.of({...})` — the
  option-based factory mirroring `Position.of` / `Connection.of` — to place a
  child _and_ position its label in one pass; the label anchor/direction go in a
  `label: { anchor, direction }` group, so no follow-up `SetChildLabelCommand` is
  needed:

  ```ts
  composite.addChild(
    DiagramInstance.of({
      id: 'inst-a',
      libraryId: 'south-400',
      x: 0,
      y: 0,
      angleDeg: 90,
      label: { anchor: 'center-left', direction: 90 }
    })
  );
  ```

- **`DocumentResolver`** — how a composite finds a child's JSON by `libraryId`.
  Your app implements it over its store; `MapResolver` is provided for tests and
  demos. A resolver that returns a `kind: 'composite'` document is treated as
  unresolvable — this closes the composite-in-composite door at the core level.

## Resolution and layout

```ts
composite.resolveChildren(resolver); // resolve every child's libraryId → SldDocument
const layout = new CompositeLayoutEngine().layout(composite);
```

`CompositeLayoutEngine`:

1. Lays out each resolved child with the ordinary `LayoutEngine`, then places it
   under its `Transform2D`. Unresolved children get a fixed placeholder frame so
   they stay selectable and movable.
2. **Auto-links** children: two _external_ endpoints in different children that
   carry the **same connection id** are the same physical asset, so a dashed
   link is drawn between their world positions. This is how a 400 kV and a
   220 kV level connect through a shared autotransformer without any manual
   wiring.

In **box mode** (`meta.boxMode`) every resolved child is drawn as a box with one
uniform frame, `BOX_SIZE` by default, no matter how many feeders it has. That way,
grid-aligned boxes produce exactly straight ties. Feeders are spread along the box
perimeter, ordered by their compact SLD tips. To go back to content-derived boxes
(each one sized from its child's compact `BOX_CHILD_LAYOUT`), pass
`new CompositeLayoutEngine(undefined, undefined, undefined, { boxSize: null })`. The
floating router still snaps near-aligned ports within `ALIGN_TOLERANCE`, as a
fallback for unequal slot counts. `new OrthogonalRouter(STUB_LENGTH, 0)` disables
that snap.

Auto-routed lines (`orthogonal` and `curved`) keep out of every child box. If the
router's L/Z would cut through a box, a minimal-bend orthogonal search
(`composite/avoid.ts`) detours around all boxes, inflated by `OBSTACLE_CLEARANCE`.
In detail view a line ends at an arrow tip _inside_ its own diagram, so each end
first leaves that diagram with a straight **escape stem** (out to the frame edge plus
the clearance, `Port.owner`). The diagram then stays an obstacle, so the route never
cuts back through the drawings it connects. Only diagrams that overlap so much that
an escape stem ends inside them are skipped. In box view, ports sit on the box edge
and keep the fixed `STUB_LENGTH` stub. A route with nothing in its way is left
unchanged.
Pass `{ avoidObstacles: false }` as the router's third argument to turn this off.
`straight` lines keep their stored vertices and are never re-routed.

**Bends.** An `orthogonal` or `curved` line with free vertices (`point`, or `rel`
resolved against the chord between its first and last anchored port) is routed
leg by leg (`OrthogonalRouter.routeLegs`). The first leg leaves the port on its
side; every leg then goes from where the last one ended to the next bend, as the
fewest-bend L or Z whose first run doesn't double back on the run before it; the
last leg enters the far port's stub travelling inward. Each leg is detoured and
jog-straightened on its own, with its two ends fixed, so straightening never
slides a run off a bend. `joinLegs` concatenates them. A line ending at a free
point routes the same way, without the far port. Lines with bends stay out of
lane bundling, and frozen layout keys their routes by ports plus bend points.

Because such a route has corners of its own, its `points` no longer map 1:1 to
its vertices. Every line layout whose vertices all resolve carries `handles`:
each vertex's world point, plus a point halfway along the drawn run between
consecutive vertices (`segmentMidpoints`, which locates each vertex on the
route in order). Both canvases draw bend chrome from `handles`, and editors
convert a dragged point with `lineChordFrame(line.vertices, handles.vertices)`,
the same chord the layout resolves `rel` bends against.

The router also avoids small jogs:

- Facing ports closer than two stubs get their stubs capped at half the gap, so
  the route never doubles back on itself.
- Only box-edge ports snap into line (`ALIGN_TOLERANCE`). A detail-view arrow tip
  is a fixed point of its drawing, so a line always ends exactly on its arrow.
- After a detour, any jog shorter than `MIN_JOG` (two corner radii) is
  straightened when the run beside it can slide onto the other run's line without
  entering a box. That trades a little clearance for a straight line. Pass
  `{ minJog: 0 }` to keep every jog.

Parallel routes don't share a bend. Lines and auto-links that join the same two
box sides with a Z form a **bundle**: each one's mid-line jog gets its own lane,
`PARALLEL_LANE_SPACING` apart and centred on the midpoint, instead of all bending on
one shared line. Lanes are assigned so the routes nest without crossing (the order
with the fewest crossings wins; ties resolve the same way every layout). A route
alone on its pair of sides keeps its midpoint jog, so single lines don't move. The
offset only shapes the L/Z the router starts from: a detour around a box still wins.
Both views bundle: detail-view tips group by their own drawing.

`curved` routing takes exactly the `orthogonal` route and draws each bend as a
circular arc of `cornerRadius` (engine option, default `CURVE_RADIUS`), clamped to
half of each adjacent segment. A jog that remains and is shorter than two radii
(between two runs heading the same way) can't fit two full arcs, so it is drawn as
one smooth S-curve, a cubic Bézier `C`, instead of a tight wiggle. Arcs and curves
are plain path commands, so the export stays Office-safe.
Flow overlays still follow the sharp polyline, so their dots cut a corner by about
`r(√2−1)`.

A child can also be drawn as **several boxes**. Pass a
`boxSections: (instance) => { sections, ties } | null` resolver in the engine
options:

- Each section has a `key`, the feeder `connectionIds` drawn from it, and an
  opaque `data` value.
- The layout places the section boxes side by side (`BOX_SECTION_GAP` apart)
  inside the child's frame (`ChildLayout.boxes`). Each feeder attaches to its
  own section's box, and auto-facing turns each box toward its own peer.
- `ties` join pairs of boxes with a muted dashed run (`ChildLayout.ties`).
- `boxSubLabel(child, section)` labels each box. Core never knows why a child
  splits: the react-box example uses it for a double bus whose coupler is open.
- Returning `null` or a single section keeps one box. The detail view ignores
  the split.
- `sectionWorldCorners(child, key)` maps one section box through the child's
  transform (rotation included), the per-section counterpart of
  `ChildLayout.worldCorners`. The adapters use it to frame a hovered section.

A box view can also open one substation **in place**:
`engine.layout(doc, { expanded: [instanceId] })`.

- The expanded child gets its full detail drawing, centred on where its box
  sits (`ChildLayout.expanded`), and its feeders attach at the drawing's tips.
- Every other child stays a box.
- This is view state, passed per call, never stored in the document.
- The React `ChildDiagramView` animates any box ↔ detail switch (this, or the
  view toggle). The previous frame's outline morphs into the new one while the
  new content fades in, and re-routed lines fade in. `prefers-reduced-motion`
  disables it, and `animateMorph={false}` opts out.

## Manual lines

Auto-links are convenient but always straight and dashed — they can't express a
real interconnection's route (bends, crossings, parallel runs sharing towers).
A **`CompositeLine`** is a first-class, command-driven entity (a sibling of
`DiagramInstance`) that draws that route explicitly: a straight-segment polyline
of `vertices`, each either a free `point` (fixed in composite coordinates) or an
`anchor` that references a child's external connection dot by
`(instanceId, connectionId)`.

- **Anchors follow their child.** An `anchor` vertex is resolved at layout time
  to the same world point the auto-link would use (`transform.apply` of the
  connection's arrow tip), so moving or rotating a child drags its anchored line
  ends along while free bends stay put — the "reference by id, never geometry"
  invariant, applied to lines.
- **Manual takes precedence.** Any connection id claimed by a line's anchor is
  removed from the auto-link pass, so a manual line replaces the dashed link for
  that id. Everything else still auto-links.
- **Commands only.** `AddLineCommand` / `RemoveLineCommand` / `UpdateLineCommand`
  keep undo/redo intact, exactly like the child commands. Group a compound edit
  into one undo step with `BatchCommand` — e.g. remove a child together with
  `doc.linesAt(childId)` (every line anchored to it, or with a `connectionId`,
  to one feeder; also how an editor tells a used terminal from a free one).
- **Editing a child's internals** (e.g. toggling a bay's `Position.state` from a
  composite view): wrap the single-diagram command in
  `ChildDocumentCommand(instanceId, cmd)`. It runs against that child's
  resolved document as one step of the composite's history, and notifies the
  composite (`touchChild`) so views re-layout. So one `CommandStack<CompositeDocument>`
  covers both levels.
- **Export.** `CompositeSvgExporter` renders each line as a plain solid `<path>`
  (via the shared `connectionPath`), under the same Office-safe constraints —
  presentation attributes only, no markers/classes/`<style>`.
- **Labels.** A line can carry an opaque `data` channel, which is roundtripped
  but never read, like `SldElement.data`. To label lines, pass a
  `lineLabels: (line) => string[] | null` resolver in the engine options. The
  layout places the rows beside the line's arc-length midpoint (`ln.label`:
  rows, anchor and backing box). They sit right of a vertical run, centred above
  a horizontal one, and clear of a transformer glyph. The canvas and the
  exporter draw the same placement, so labels follow dragged boxes and both
  views. A label that would overlap other text, a line or a box is moved (see
  [Text collisions](#text-collisions)). `SetLineDataCommand` keeps `data` edits
  undoable. For the line's own name, see [Line names](#line-names).
- Unresolvable anchors (missing child/connection) are dropped; a line left with
  fewer than two points is simply not drawn (the model still keeps it), mirroring
  how dangling `libraryId`s render as placeholders.

`CompositeLayout.snapTips` lists every child's external connection dots in world
coordinates — the snap/convert targets an editor uses to draw an anchored end or
turn an existing auto-link into a line. Each tip sits exactly where a line
anchored to that feeder attaches: in box mode a perimeter point on the feeder's
effective side (`pin ?? auto-facing ?? authored`), in detail mode the SLD arrow
tip, so snap rings never drift from the lines they create.

**Promoting an auto-link.** Two feeders that share a connection id are joined by
an auto-link that isn't stored anywhere, so it can't carry a kind, ratings or a
name. An editor selects one from `onLinkDown` / `linkdown` (both canvases draw
it solid and heavier with `selectedLinkId`) and promotes it with
`CompositeLine.fromLink(link, { id })` + `AddLineCommand`: one undo step, after
which it is a line like any other. Use the connection id as the line id unless
a line already has it. react-box offers _Make it a line_, plus _Convert all N
auto-links_ as one `BatchCommand` for large imports.

## Transmission towers

Towers are a composite asset that lines attach to through `tower` vertices
([ADR 0007](./adr/0007-towers.md)). A **pinned** tower (with a position) shapes
its lines' routes. A **riding** tower (without one) is placed after routing and
never bends a route. The geometry lives in `towerLayout.ts`, and the engine
routes the legs and spans with its router.

**Planning** (`planTowers`, once per layout, before routing). Each line is
given as its resolved route nodes: ends, free bends and pinned towers at their
positions. From these:

- **Axis** (`autoAxis`). A pinned tower's axis is its stored `axis`, else the
  axis its circuits actually cross it along. For each axis, a line whose
  previous and next nodes lie on opposite sides of the tower scores the
  smaller of the two offsets, and a line that comes and goes on the same side
  scores it negatively; the higher total wins, ties fall back to the chord
  between the nodes. The chord alone picked the wrong axis at a corner: a
  tower just past a box port, with its next tower far below, got a vertical
  bar that the circuits could not cross.
- **Spans.** Two pinned towers consecutive on a line form a span, keyed by the
  unordered pair and directed as the first line met runs it. Its centre route
  leaves and arrives along each tower's axis.
- **Headings.** A line crosses a tower travelling along its axis: the span's
  heading when the line has a span there, else the way it runs from its
  previous node to its next.
- **Order and slots.** Each tower orders its circuits across its bar (top to
  bottom for `h`, left to right for `v`). Each circuit gets a slot one lane
  apart, centred on the tower. A stored `circuitOrder`
  comes first. Otherwise the order starts from where each line's neighbours
  sit across the bar, then coordinate descent tries every permutation of each
  tower (up to 6 circuits) and keeps the one with the fewest crossings around
  it, the other towers held.
- **Lane spacing** (`towerSpacing`). Pinned towers joined by spans form a
  corridor (`towerGroups`), and every tower of a corridor uses one spacing.
  When two or more of its lines leave one box side (same `sideKey`), the
  spacing is the tightest gap between their ports there, so the circuits run
  straight out of the box instead of jogging in to the lanes. It stays within
  `PARALLEL_LANE_SPACING`…`TOWER_LANE_MAX_SPACING` (16…32), and is
  `PARALLEL_LANE_SPACING` when the lines leave from different sides. A riding
  tower's glyph takes the spacing of the pinned tower its lanes come from.

**Crossing cost.**

- **Span crossing** (weight 2): two lines in one order at one end of a span and
  the other order at the other end. Comparing the two ends goes through
  `sideOf`, because the bar direction flips with the route's heading.
- **Exit crossing** (weight 1): two lines leaving a tower on the same side
  towards neighbours (not a shared span) whose positions across the bar are in
  the other order.
- Weighting the span higher keeps a corridor parallel and moves an unavoidable
  crossing to where the circuits part.

**Routing** (`routeThroughTowers`).

- **Spans.** The legs between consecutive pinned towers that share a span
  follow its centre route, offset per line by `offsetOrthogonal`. The offset
  is the line's slot at each end, mapped to the right of the centre's
  direction (`spanOffsets`). The first half of the segments takes the start
  offset and the rest the end offset, so a line changing lane steps at a
  corner, or mid-run on a straight span.
- **Other legs.** The rest run through `routeLegs` with the slots as
  `RouteNode`s: a point crossed along a heading.
  - A route runs straight for half a stub length along the heading on each
    side of a slot, kept through jog straightening the way a port's stub is.
    So a line always enters and leaves a tower along its axis.
  - A turn at a slot, or at a port stub on a leg into a tower, costs more than
    a Z.
  - The Z's jog is shifted by the line's slot offset (`RouteNode.lane`), so
    circuits entering one tower don't share a jog.
- **Exclusions.** Span centres are routed only when every line on the span
  routes orthogonally. Lines through pinned towers, like lines with bends,
  stay out of lane bundling.
- **Frozen layout.** It remembers span centres per span, and each line's route
  keyed by its stops and lane paths.

**Placement and output.**

- **Riding towers.** In a line's `handles`, they are spaced evenly by arc
  length between the nearest placed vertices around them (`spaceAlong`). The
  glyph goes on the shared span's centre route when every line through the
  tower rides the same span, else on its first line. Its slots are the nearest
  point on each line.
- **`CompositeLayout.towers`.** One entry per pinned tower (a pinned tower
  whose lines are all hidden or unresolved is left out) and one per placed
  riding tower.
  - Each entry carries its slots, the bar past the outer circuits
    (`TOWER_BAR_OVERHANG`, just past a line's stroke, and at least
    `TOWER_BAR_MIN_TICK` past the circle so a single-circuit tower still shows
    its bar), the open circle in the bar's middle and its name.
    The glyph keeps its proportions: a slot further from the tower than its
    circuits' lanes reach (a line re-routed off the shared stretch) doesn't
    widen the bar, which then takes its natural length, centred on the slots
    that do pass the tower.
    The name sits beyond the bar's first end; the engine option `towerNames`
    turns names off.
  - Towers are structurally shared like lines and included in the bounds.
  - `filterLayout` keeps a tower while any of its lines is shown.
  - Towers are laid out before the line-text collision pass, so the line
    labels and names treat each glyph (`towerGlyphBox`) and tower name as an
    obstacle. Tower names themselves are not moved: two towers close together
    can still overlap their names.
- **Editing: between two towers, the route belongs to the towers.** The
  editing helpers in `towers.ts` keep a line passing every tower it is
  attached to:
  - `LineHandles.betweenTowers` marks the segments between two tower
    vertices; the canvases draw no add-bend handle there, so a bend can't
    pull a line off a shared stretch. Re-routing between towers means moving
    a tower.
  - Dropping a riding tower pins it where it is dropped
    (`MoveTowersCommand` with `before: null`; undo lets it ride again).
  - Attaching a line to a riding tower, or drawing a line through one
    (`pinTowerCommand`), pins it at its drawn point first, in the same undo
    step, so the line goes through the tower instead of the tower re-spacing
    onto its new line.
  - Adding a tower on a stretch shared by several circuits
    (`addTowerOnLineCommand`, `sharedStretch`) attaches every one of them and
    pins it at the centre of their lanes, not on the clicked lane, so the
    corridor stays straight.
- **Export.** The exporter draws each glyph after the lines, as a `<path>` and
  a `<circle>` filled with the background, in the first circuit's colour, and
  draws the names with the other text.

## Line names

A tie-line is an entity in its own right: the connection id two children share
is the line's identity, and each child only labels _its_ end with the far
substation ("WEST 1", "SOUTH 1"). To show the line's own name (e.g.
`L-400 kV West-South 1`), set **`CompositeLine.name`**. The core layout places
it (`CompositeLineLayout.nameLabel`: text, anchor point, `textAnchor`,
rotation, size), and both adapters and the exporter draw that same placement.
Names are always on: they ignore the labels-visibility toggle, like the diagram
name label.

### Placement

`CompositeLine.namePlacement` (default `middle` · `above` · `parallel`) is the
line analogue of a child's label slot:

- **`along`**: `start` | `middle` | `end`, at 20% / 50% / 80% of the line's arc
  length.
- **`side`**: `above` | `below` the line.
- **`orientation`**: `parallel` (along the segment, a small gap off the stroke),
  `perpendicular` (across it, growing away from the line) or `horizontal`
  (never rotated, beside the line).

The rules that keep a name readable:

- **Reading frame, not vertex order.** `start` and `above` are measured with
  the line walked left to right (bottom to top when vertical), whatever order
  its vertices were drawn in. "Above" means the side above the text as it
  reads along the local segment: up on a horizontal run, left on a vertical
  one. So swapping the two diagrams a line joins re-derives the same visual
  spot, and the text still reads correctly.
- **Never upside-down.** Rotated text is normalized to read left to right
  (`readableAngle`). A run within `VERTICAL_READING_TOLERANCE` (10°) of
  vertical reads bottom to top, so a hand-drawn "vertical" leaning a fraction
  of a degree past vertical doesn't flip its text. Beyond that band the
  rotation follows the segment, so a perpendicular name on a slightly tilted
  run may read top to bottom.
- **Never on a short jog.** If the target point lands on a segment too short
  for the name (a small dog-leg of an orthogonal route), the name moves to the
  nearest segment long enough to hold it (`roomyPointAtFraction`), or onto the
  longest segment when none fits.
- **Clear of glyphs.** At `middle`, a transformer line's name keeps clear of
  its two-circle glyph.
- **Stored placement first.** The name sits where `namePlacement` says unless
  that spot collides; then it moves (see [Text collisions](#text-collisions)).

### Hanging ties (box view)

Every feeder nothing else draws leaves its box (`freeTies`, issue #164). It is
derived on each layout: nothing about it is stored in the composite.

The regular view needs no such rule: a child always draws its feeders in full and
a line starts at the arrow's tip. In box view a line starts at the box edge, where
the feeder's own arrow would go, so a feeder is drawn only while nothing takes it.
What a feeder is (`externalEnd`) and its symbol (`assetSymbolKey`) are shared with
the regular view.

- **Taken means drawn, on that feeder.** A feeder stops hanging only when a line
  in this layout anchors that very feeder (instance and connection id), or an
  auto-link joins it. A line on another child's feeder with the same id, or one
  that can't be drawn because an end no longer resolves, takes nothing.
- **Two endings.** The assets in `HANGING_ASSETS` end at the diagram: the lead
  stops at the glyph. A transformer continues: the lead runs `HANGING_TAIL_LENGTH`
  past the glyph's centre and ends in `arrow`, in the drawing's own arrowhead. A
  line does too, with no glyph (`terminus` is absent).
  The label sits past whichever comes last.
- **No route moves.** The port resolver gives every external feeder a slot on
  its box edge whether or not it is drawn, so a tie appearing or going away never
  shifts a line. It is still an obstacle for texts.
- **Colour.** On the canvas an outgoing arrow takes its feeder's colour in the
  drawing (`childConnectionColorClass`, else `childColorClass`), so a transformer
  cut by a filter shows the voltage of the side it leaves from. Assets that end
  at the diagram stay neutral.
- **One glyph per transformer.** A three-winding one with both ends free hangs
  once, by its main end, with both labels (`220 kV / 33 kV`). With one end taken,
  the other hangs from its own port, keyed by its own external id (the branch id),
  and without the glyph when the line or link on the taken end shows it.
- **Auto-linked transformers** carry their glyph on the link (`link.glyph`, and
  `link.kind`, which `CompositeLine.fromLink` keeps), as a `transformer` line does:
  the boxes don't draw it. Not in detail view, nor when an opened end draws it.
  Each link through a three-winding transformer has it, like each drawn line, so
  no tie between two voltages reads as a plain line.
- **Unfinished or leaving the grid, it looks the same** (a decision): core can't
  tell the two apart, and either way a bay leaves the box.
- **A line cut by a filter hangs too** (`cutTies`: the same `freeTies`, over the
  feeders the filter freed). Hiding a box doesn't hide the lines to it, so each
  end left on a shown box becomes a tie with the line's name (else the feeder's
  label) and a cable's dashes. It keeps the feeder's own symbol; a plain feeder
  takes the line's. It needs no re-layout: `snapTips` hold each feeder's port
  point and `side`. The new ties are arranged around everything on screen, which
  stays put. A line another scope hides leaves nothing. Box view only: a drawing
  shows its own feeders.

### Text collisions

**Hanging-tie labels go first** (box view). The ties leaving one box edge are
arranged together, sorted along it, and the first clear arrangement wins (else
the cheapest): every lead at its default length; alternate leads lengthened one
row (`HANGING_STAGGER_STEP`, room for a label grown to the zoom-aware ceiling,
see below; a zig-zag); or, on a vertical edge, a staircase
where each label leans away from the longer leads beside it (`textAnchor`
`start` or `end`), which fits however close the ties sit. The lead is the
label's leader, so a staggered tie draws nothing extra; its glyph moves out
with it and must stay clear too. A lone tie can lengthen its lead to dodge a
line or box. A staggered tie records it in `stagger`.

Then, after every line is placed, the layout walks the lines in document order
and checks each text (the `lineLabels` rows, then the name), clear of the final
hanging ties and their labels too. A text whose default
slot is clear never moves, and nothing is ever hidden. Otherwise it is moved to
the cheapest of these slots:

1. **Beside its line:** the same spot on the other side, or sliding along the
   line, nearest first, up to 0.4 of its length each way (both sides at each
   step, never closer than 8% to an end).
2. **A callout,** only when no spot beside the line is clear: the text sits
   further out, one `CALLOUT_STEP` (8 px) at a time up to 12 rows, at spots
   spread along the line every 0.1 of its length. A thin leader joins it back
   to its own line and ends in a dot on it. This is what a line sandwiched in a
   tight parallel group gets (ties 14 to 16 px apart leave no room beside it):
   the callouts sit side by side just outside the group, each with its leader
   crossing the neighbouring lines.

What a slot costs: overlapping another text costs most, then a box or glyph,
then a line or leader (with a few px of room for the stroke). A callout costs a
little on its own, so a clear spot beside the line always wins, plus a hair per
row out, so the nearest clear row wins. Its leader crossing a neighbouring line
is nearly free; crossing another text, box or leader is not. The result is
deterministic and runs in core, so both canvases and the export agree. A spatial
grid keeps it cheap: a few ms on a 60-substation grid, about 25 ms on top of the
layout when every tie runs in a labelled bundle of three.

A moved text records where it went: `ln.labelSlot` / `ln.nameSlot` (arc
fraction, side and, for a callout, `offset`). A callout carries
`label.leader` / `nameLabel.leader` (`TextLeader`: `points` + `dot`), drawn as a
`LEADER_STROKE_WIDTH` stroke at `LEADER_OPACITY` with a `LEADER_DOT_RADIUS` dot,
in the line's colour on the canvases. `lineNameLayout` honours `nameSlot`, so a
zoom-aware canvas resizing a name keeps it (and its leader) in its slot. The
pass runs at the layout size; texts grown on screen stay apart through their
growth caps (see the zoom-aware texts below). Text widths are estimated (0.6 em
per character, erring wide), so the checks are conservative.

### Size

- **Normal size:** the engine option `lineNameFontSize` (world units, default
  `LINE_NAME_FONT_SIZE` = 12). Match it to the labels around the lines, e.g. 16
  in box view to match the rating rows. The gap from the line scales with it.
- **Fit to the line:** a name is never wider than `LINE_NAME_MAX_LINE_FRACTION`
  (90%) of its line's longest straight run, bends ignored (`lineNameFitSize`),
  so it shrinks on short lines. It stops shrinking at
  `LINE_NAME_MIN_SCALE` (half the normal size) and overhangs a very short line
  rather than becoming unreadable (`fittedLineNameSize`). Text has no DOM to
  measure in core, so widths are estimated (0.6 em per character, erring wide);
  in practice a name at the limit fills about three quarters of its line.
- **Zoom-aware names (canvas, opt-in):** pass `lineNameScreenSize={{ minPx }}`
  to `CompositeCanvas`. When zoomed out, each name grows to at least `minPx` on
  screen, so it stays readable from afar, but never past its line's limit
  (`nameLabel.maxFontSize`). Zoomed in, it keeps its layout size and scales
  with the drawing, in sync with the labels around it. The canvas re-places
  names per zoom through `readableLineNameSize` + `lineNameLayout`, without
  re-running the layout. The export has no zoom, so it always uses the layout
  size.
- **Zoom-aware texts (canvas, opt-in):** `textScreenSize={{ minPx, maxSize }}`
  does the same for every line text: rating rows, line names and hanging-tie
  labels. Zoomed out, each grows to at least `minPx` on screen, up to one
  ceiling for every kind, `maxSize` world units (default `TEXT_GROWTH_MAX_SIZE`,
  20, level with the diagram name label), so grown texts read as one consistent size
  and keep their proportion to the drawing. Each also stops wherever it would
  start touching something it was clear of (another text, a line, a leader, a
  box or a glyph), so the arranged texts never overlap again. Staggered
  hanging-tie rows are sized for the ceiling (`HANGING_STAGGER_STEP`), so a
  crowded box edge's labels grow as far as any other. The canvas computes the
  caps once per layout (`textGrowthCaps`, a largest font size per text, with
  neighbours checked at the same common size) and re-places the texts per zoom
  (`readableTexts`, through `lineLabelLayout`, `lineNameLayout` and
  `hangingLabelLayout`, so moved texts, callouts and staggered ties keep their
  slots). A name is still held to its line. It supersedes `lineNameScreenSize`
  when both are set. Computing the caps adds about 2 ms per layout on a
  60-substation grid, 14 ms when every tie runs in a labelled bundle of three.

### Editing

- **`SetLineNameCommand(id, before, after)`** renames a line and/or moves its
  name (`{ name?, placement? }` snapshots; an absent name clears it), undoable
  like `SetChildLabelCommand`.
- **Naming an auto-link** materializes it: `CompositeLine.fromLink(link, { name,
namePlacement })` builds a straight line anchored at both shared feeders, with
  id = the shared connection id. Adding it with `AddLineCommand` is one undo
  step. It suppresses and visually replaces the auto-link (the same chord), and
  deleting it brings the unnamed auto-link back. An editor falls back to a fresh
  id if a line already took the connection id.
- **Export.** `CompositeSvgExporter` writes each name as a plain `<text>`,
  wrapped in a `rotate` group only when rotated, with presentation attributes
  only (Office-safe). Composites without names export byte-for-byte as before.

## Large composites

Tools for composites with tens or hundreds of children. The engine options are
opt-in, so a small composite lays out exactly as before.

### Geographic placement

A diagram can say where it is: `meta.location: { lat, lng }` on `DocumentMeta`,
in decimal degrees. It's optional, validated on load (dropped unless both values
are finite and in range) and roundtripped, with no schema bump. Location is a
fact about the diagram's real-world site, so it lives on the diagram; the
composite only stores where each child is drawn.

To place many children from their locations:

```ts
const anchors = projectLocations(docs.map((d) => d.meta.location!)); // north up
const topLeft = arrangeByAnchors(
  docs.map((d, i) => ({ id: d.meta.id, anchor: anchors[i], size: boxSizeOf(d) })),
  { gap: 100, compaction: 0.6 }
);
```

`arrangeByAnchors`:

1. puts items with the same anchor side by side (e.g. two voltage levels of one site);
2. blends each axis toward its rank order: `compaction` 0 keeps the true
   proportions, 1 spaces items evenly. Either way, the order along each axis is
   kept, so who sits west / north of whom doesn't change;
3. scales so neighbours sit about one box apart, capped (above 0) at a few times
   the boxes' own area;
4. pushes remaining overlaps apart with `removeOverlaps`.

It returns top-left points with the arrangement starting at (0, 0). Nothing here
reads a document, so the same helpers work for any rectangles.

### Placement from connections

Without locations, `arrangeByLinks(items, links, { gap })` (`arrangeLinks.ts`)
places boxes by what joins them:

1. **Groups.** Boxes that no chain of links joins are arranged on their own.
2. **Points.** Each group gets points whose distances follow the number of links
   between boxes (stress minimisation). Computing every pair is too slow for
   thousands of boxes, so each box minds the ones up to 3 links away (60 at most
   per distance, picked at random with a fixed seed) and 50 pivots spread over
   the network. A pivot moves the others but isn't moved by them, or it would be
   thrown out of the drawing. Pivot MDS gives the first guess, stochastic gradient descent
   settles it.
3. **Scale.** The boxes cover their own area 4 times, as in `arrangeByAnchors`,
   and a link is never shorter than a box. Starting tighter makes lines
   _longer_, because the overlap removal then pushes boxes far away.
4. **Overlaps.** `removeOverlaps`, stopped after 500 sweeps. A crowd settles
   slowly, and by then what is left are pairs a little closer than the gap. A
   pair closer than half the gap means starting again with 1.5 times the room.
5. **Packing.** The groups go in rows, the largest first.

On an invented grid of 870 boxes and 1,773 lines this takes about 0.35 s. The
drawn lines are 1,654 px or shorter in 90% of cases, against 5,280 px with the
same boxes in a plain grid.

### Separating overlaps

`removeOverlaps(items, { gap, fixed, expand })` separates overlapping rectangles
with the smallest moves: each overlapping pair is pushed apart along the axis
it overlaps least, in the order it already has. `fixed` ids never move.
`expand` (on by default) first spreads a dense crowd out uniformly, which
settles large piles much faster.

### Detail spread

A child's `x` / `y` is one point shared by both views, but a full drawing is
much bigger than its box. Laid out from the same points, detail drawings would
overlap. With `new CompositeLayoutEngine(…, { detailSpread: { gap } })`:

- the stored position stays the **box-view** position;
- in detail view, each drawing is centred on its box centre, and overlapping
  drawings are pushed apart at layout time. Nothing is persisted, and the export
  (same engine) matches the screen;
- `layout(doc, { fixed })` keeps the given children put (e.g. the one being
  dragged, so its neighbours make room instead);
- `child.spreadOffset` is how far a drawing was moved. Adding it to the child's
  `x` / `y` makes the shown spot the stored one, so a drag starting in detail
  view doesn't jump.

Auto-facing derives feeder sides from the box centres, before the spread, so a
feeder leaves on the same side in both views.

Tower positions are box-view coordinates too, and they can't be carried over:
the spread shrinks the space between two drawings to the gap (600 → 47 px in
the react-box fixture), so a corridor mapped into it would collapse, and kept
as stored it lands inside the drawings. In the spread detail view every tower
**rides** its lines instead (`towersById(doc, true)`: a copy without its
position, drawn as the document's own tower). Lines route as if no tower were
pinned, and a double circuit is no longer held together there.

### Locks

`DiagramInstance.locked` (optional, saved; absent = unlocked) pins a child's
position: its stored `x` / `y` is exact in **both** views, and no layout
algorithm moves it. The detail spread keeps it fixed, and so does Tidy unless
asked to include locked children. A lock is about position only: the child's
lines still route, and it can still be deleted or expanded in place. It belongs
to the placement in this composite, not to the diagram.

`SetChildrenLockedCommand(ids, locked)` takes a list of ids (a whole
multi-selection locks in one step) and restores each child's previous state on
undo. An app that locks a child shown displaced by the spread should first move
its `x` / `y` to the shown spot (`spreadOffset`), so both views agree.

Because locks are exact, two children locked close together in box view can
overlap in detail view, where drawings are several times bigger. Nothing moves
them apart (that is what the lock asks for), so an app should make it visible:
`findOverlaps(locked.map((c) => ({ id: c.instance.id, rect: c.worldBounds })))`
lists the colliding pairs. react-box tints their padlocks amber and suggests
unlocking one or a Tidy that includes locked children. Unlocked drawings never
stay on a locked one: the spread moves them to the nearest clear spot, even
when they are squeezed between two fixed neighbours.

### Multi-select

The selection is view state, owned by the app; core only answers questions
about it and builds the undoable steps.

- `childrenInRect(layout, rect, { mode })`: the children a world rect covers,
  by instance id, in z-order. The rect may have a negative width or height (a
  drag up or left). `'intersect'` (default) counts a child when the rect
  touches it, by its section boxes when it is split, so the gap between them
  selects nothing. `'contain'` counts it only when its whole frame is inside.
- `removeChildrenCommand(doc, ids, label?)`: deletes the children and every
  line touching any of them (each line once), as one undo step. Undo brings the
  children back on top of the z-order, in their original relative order, then
  their lines.
- A group move is a `BatchCommand` of `TransformChildCommand`s, one per moved
  child. With `freeze`, only the moved children's lines re-route; pass the
  moved ids as `layout(doc, { fixed })` so the detail spread doesn't push them.

The React canvas draws the selection (`selectedIds`) and an opt-in Shift+drag
marquee (`marquee` / `onMarquee`); see the React adapter README. react-box
wires the rest: Shift / ⌘ click, ⌘A, Esc, group drag (locked members stay put),
bulk delete and lock. Svelte parity is tracked in #54.

### Search

`searchChildren(layout, query, { fields, limit })` is the query behind "find a
substation and fly to it" (#120). It works on a layout, so every hit carries
where the child sits:

- **Matching.** Case- and accent-insensitive substring, like SQL `LIKE '%q%'`
  (`normalizeSearchText`: lower case, accents stripped). By default a child is
  searched by its name, library id and instance id; `fields(child)` returns any
  other texts (e.g. a property of the app's own `meta.data`).
- **Ranking.** An exact match, then a match at the start of a field, then at the
  start of a word, then anywhere; ties keep the field order, then z-order. An
  empty query finds nothing.
- **Hits.** `{ instanceId, label, sublabel?, bounds, matched }`: `label` is the
  child's name, `sublabel` the field that matched when it isn't the name (e.g.
  the id typed), `bounds` its world bounds. `matchRange(text, query)` maps the
  match back onto the original text, for highlighting.

The adapters wrap it in `CompositeSearch` (a toolbar button and pop-up) and
`SearchPanel`, with the same override steps in both: `fields` / `search`, a
custom panel, or the app's own UI. After a pick, `flyTo(hit.bounds, { padding })`
lands on the child with some context around it, and `LocateBeacon` marks it.
When a filter hides children, search the unfiltered layout and pass the hidden
ids, so hidden matches are flagged rather than lost.

### Layer filter

Show only part of a big composite, e.g. every substation of one community, or
only those still being built (#121). A facet can also be derived rather than
stored, e.g. from the switches' states. It is **view state**: not saved in the
document, not a command, nothing to undo.

- **Facets.** `CompositeFacet = { key, label, value(child), compare? }`: one
  property to filter by. `value` returns a string, several (a child in two
  groups), or nothing (the `FACET_NONE` option). The accessor belongs to the
  app, so it can read `meta.data`. `DEFAULT_COMPOSITE_FACETS` uses the two
  `meta` fields core defines: voltage (`"400 kV"`) and substation.
- **Facets from the data.** `dataFacets(children, options)` is the one place
  core reads `meta.data` (or what `options.data` returns), and only
  generically: it lists the properties and stringifies their values, never
  interprets them, so core stays domain-agnostic. Nested objects flatten to
  dotted paths up to `maxDepth`, arrays of primitives give several values,
  arrays of objects are skipped, and an all-distinct property (ids) is dropped
  past `hideUniqueAbove`. It scans every child, not a sample (a property only a
  few children have must still be found, and the counts read every child
  anyway); no worker either, since the data is already in memory and cloning
  it to a worker costs as much as the scan. Each data object's flattening is
  cached in a `WeakMap` keyed by the object (and depth): layouts are
  structurally shared, so a rescan after an edit only reads the changed
  documents, and a facet's `value` reads the same cache. The cost of that: data
  mutated in place isn't seen; replace the object instead.
- **Selection.** `FilterSelection = Record<facetKey, string[]>`: values of one
  facet combine with OR, facets with AND; a facet with nothing picked doesn't
  filter. `isFilterActive` / `activeFilterCount` (e.g. for a badge).
  `keepKnownFacets(selection, facets)` drops picks in facets that aren't
  offered (data facets come and go with the data, or another composite is
  opened); the adapters' `FilterPanel` / `CompositeFilter` apply it to the
  value they get and emit the cleaned selection on the next change.
- **Options.** `facetOptions(children, facets, selection)` lists each facet's
  values in natural order (`"132 kV"` before `"400 kV"`, none last), each with
  how many children it would show given the _other_ facets' picks, and whether
  it's picked. A picked value stays listed even when nothing has it any more.
  One pass, O(children × facets): each facet is read once per child, then a
  child failing no picked facet counts in every facet, one failing exactly one
  counts only in that one (its own pick doesn't narrow its own counts), one
  failing two counts nowhere. The earlier per-facet rescan was O(children ×
  facets²), which data facets (dozens of them) made noticeable.
- **Visibility.** `visibleChildIds(children, facets, selection)` is the set to
  show, or `null` when nothing filters. `facetsHiding(child, facets, selection)`
  names the facets that hide a child: clear them to show it again (e.g. when a
  search lands on a hidden child).
- **Hide in place.** `filterLayout(layout, visible)` keeps the visible children
  exactly where they are, with their line routes: no re-layout. A hidden child
  takes with it its hanging ties and snap tips, and the routes of its lines and
  auto-links, which become arrows on the boxes still shown (see
  [Hanging ties](#hanging-ties-box-view)); `bounds` is recomputed, so a fit frames what's left. It returns the
  same layout when nothing is hidden, and the same child and line objects
  otherwise, so memoised views don't re-render. Hand the result to the canvas
  as its `layout`, and the view, hit-testing and snapshot export all follow.
- **Headless export.** `CompositeSvgExporter.export(doc, { visible })` applies
  the same filter; without it the output is unchanged.
- **Scopes (every entity, not only children).** `Facet<T>` is the generic
  facet (`CompositeFacet = Facet<ChildLayout>`); `facetOptions`,
  `passingItems`, `facetsHiding` and `dataFacets` work on any item.
  `scopedFilter.ts` builds on them: `discoverFilterScopes(layout)` lists each
  scope's items from the layout alone (children; each resolved child's bus
  bars, positions and connections as `{ child, element }`; `layout.lines`;
  `layout.towers`), so adapters need nothing more than the layout they already
  take. Built-ins are `DEFAULT_COMPOSITE_FACETS`, `DEFAULT_POSITION_FACETS`
  (`type`, `state` via `effectiveState`) and `DEFAULT_LINE_FACETS` (`kind`);
  data facets come from `dataFacets` with a `<scope>:data.` key prefix, so the
  same `WeakMap` flattening cache serves every scope. Diagram keys stay
  unprefixed, so selections made before scopes keep working.
- **Visibility cascade.** `filterVisibility(layout, scopes, selection)` gives
  `{ children, elements (instance → element ids), lines, towers }`, each `null`
  when nothing of that kind hides. Hiding only goes down: bus bars and
  positions that fail, then connections that fail or touch a hidden one
  (`elementIds()`); lines that fail or have an anchor on a hidden connection;
  towers that fail. Elements are only worked out for shown children. Nothing
  goes up (a decision: a substation with every position hidden still shows),
  which keeps counts and the "Showing N of M" per scope predictable.
- **Hiding elements in place.** `filterDiagramLayout(layout, hidden)` copies a
  child's `DiagramLayout` without the hidden ids in `geometry`; renderers and
  exporters already join elements against `geometry` and skip a missing one, so
  nothing else changed in the views. `applyFilter(layout, vis)` runs
  `filterLayout` for children, then swaps those child layouts in and drops
  hidden lines, the auto-links / hangers / snap tips on hidden connections, and
  hidden towers (plus towers left with no line). Visibility is computed once on
  the unfiltered box layout and applied to any view (box, detail, expanded):
  ids are the same in all of them. Same identity rules as `filterLayout`.
- **Scoped counts.** `scopedFacetOptions` counts each scope over the entities
  on children the diagram facets show (lines: anchors all on shown children;
  towers: with a line among those). Picks in one non-diagram scope don't narrow
  another's counts, even when the cascade would hide some of them.

Run search on the **unfiltered** layout, so it can still find hidden children
and flag them.

### Dropping without overlaps

In box view a dropped box can land on another one: the layout never separates
boxes between Tidies. `resolveDrop(items, movedIds, { gap, strategy })` is the
query an app runs on drop (#74):

- The moved frames (one box, or a whole selection) go as **one rigid block**;
  every other frame holds still. Overlaps inside the block don't count.
- `'nudge'` (default) returns the smallest offset that clears every other frame
  by `gap`: a best-first search over the moves that clear each collision it
  meets, so a block squeezed between several boxes finds the nearest spot clear
  of all of them. Ties go to the smaller vertical move. Deterministic.
- `'reject'` returns `null` when anything collides.
- A clear drop returns `{ x: 0, y: 0 }`.

It's a query, not a policy, and there's no canvas prop: the app owns the drag,
so it adds the offset to the move command itself (one undo step). react-box
asks on every drag frame, from the rects captured when the drag started: the
clashing boxes get an amber outline, each dragged box shows where it will
land, and the release lands there. Detail view needs none of this: the detail
spread already keeps drawings apart.

### Frozen layout and Tidy

By default every `layout()` is solved from scratch: every line re-routes around
every box, and the detail spread re-solves. On a large composite, a drag then
re-routes lines far from the dragged box and shifts drawings that weren't
touched. `{ freeze: true }` makes layouts change only where the document did:

- a line keeps its last route until one of its **own** end ports changes;
  another box moving across it doesn't re-route it;
- in detail view, a drawing whose frame didn't change keeps its spot and holds
  still; only moved or new drawings are placed, around the others.

The state is kept per composite, inside the engine. `engine.invalidate(doc?)`
forgets it.

Tidy re-runs the algorithms on demand:

```ts
const cmd = tidyCommand(doc, engine, { includeLocked: false });
if (cmd) stack.execute(cmd, doc); // else nothing moved; routes were still re-solved
```

It always re-routes every line and re-solves the spread. In box view it also
pushes overlapping boxes apart (gap `TIDY_BOX_GAP`). In detail view with
`includeLocked`, locked drawings join the spread and their new spots are
stored; they stay locked. Position changes come back as one undoable command;
re-solved routes are view state, with nothing to undo.

One known limit: a drawing placed between two drawings that hold still, with
no room for it, can stay overlapping until the next Tidy.

### Structural sharing

`layout()` always hands back the same object for a child, line, auto-link or
hanging tie that came out the same as in the engine's previous layout of that
composite (a child: same instance and drawing, same placement; a line: same
`CompositeLine`, same route, glyphs and texts). A child's drawing is reused
until its document changes (the engine subscribes to each child document it
draws). Renderers can skip unchanged items by identity: React `memo`, Vue
`shallowRef`, Svelte `immutable`. Treat layouts as read-only.

### Detail view is for a small set

A detail view of hundreds of drawings is noise, not detail (and the most
expensive layout there is). The engine lays out detail view only for at most
`maxDetailChildren` shown children (option, default
`DEFAULT_MAX_DETAIL_CHILDREN` = 100; `Infinity` lifts it). With more, the
layout is the box view, flagged `detailLimited`, and `layout.boxMode` says
which view it is (canvases default to it). **Behaviour change:** a composite
with more than 100 children saved in detail view now opens as boxes.

Two request options go with it:

- **`visible`** — the children a view shows (e.g. a filter's
  `visibleChildIds`). Detail view lays out **only** these: the rest take no
  part in the spread or the routing, and lines touching them are left out (a
  line still claims its feeders, so no auto-link replaces it). So detail of a
  filtered subset of 20 out of 1,000 lays out in milliseconds. Box view lays
  everything out; hide the rest in place with `filterLayout`, so nothing moves.
- **`boxMode`** — lay out box or detail view for this pass, whatever
  `meta.boxMode` says (a view choice, not an edit).

### Opening the children in view

A big grid stays in box view, but zoomed in on a few boxes the user can open
those into their drawings — like places appearing on a map, but on request:

- `openableInView(boxLayout, view, max = DEFAULT_OPEN_IN_VIEW)` (25) — the
  children meeting the view, when there are at most `max`. Count on the plain
  box layout (nothing opened): an opened drawing is bigger than its box.
- Pass them as `expanded` with **`spreadExpanded: { within }`**: the opened
  drawings push their neighbours apart, so nothing is covered. Only children
  meeting `within` (e.g. the view grown a little) may move, so nothing far
  away jumps; locked and `fixed` children never move; shifted neighbours stay
  boxes. Memoised on its inputs, not frozen (the set changes as the view moves).

react-box puts it on the box/detail button: with more than 100 shown, the
button offers "Show detail of the 14 substations in view" once 25 or fewer are
in view; they stay open while you navigate until you press it again. Nothing
opens on its own, so a box view stays boxes at every zoom.

### Decluttering

Which texts a view shows depends on how crowded it is, not on how big a text
is on screen, so a small composite keeps every label at any zoom (core
`declutterTexts(childrenInView(layout, view), thresholds)`):

| Text                                                       | Shown while                                |
| ---------------------------------------------------------- | ------------------------------------------ |
| A child's own name (box name and sub-label, drawing title) | always                                     |
| Line ratings and names, hanging-tie labels                 | at most `lineTexts` children in view (150) |
| Labels inside drawings (positions, bars, feeders)          | at most `elementLabels` in view (30)       |

The canvases apply it (`declutter` prop) once the view settles; it never shows
a text the label toggles turned off, and the SVG export draws every text.

### Rendering at scale (canvas)

Measured on the fictional sample grown ×11 (949 substations, 1,189 lines;
`pnpm --filter @sld-kit-examples/react-box bench`, Node, react-box's engine):

|                              | Before          | Now                 |
| ---------------------------- | --------------- | ------------------- |
| First layout, box            | 1.5 s           | 0.58 s              |
| Drag frame, box              | 48 ms           | 25 ms               |
| Tidy                         | 1.5 s           | 0.57 s              |
| Detail view                  | 5.8 s (all 949) | 18 ms (≤ 100 shown) |
| Drag frame, detail           | 4.8 s           | 4 ms                |
| Open the substations in view | —               | 78 ms (11 opened)   |

The core changes keep every layout identical (a fingerprint of every child,
route and label checked at three sizes): a spatial index and a lazy nearest-spot
search in the spread, reused router buffers and a typed heap, and the shared
line layouts above.

The React `CompositeCanvas` (Svelte: #54):

- **Panning without React.** The view is written straight onto the DOM; a pan
  only translates the content group (`data-sld-view`), which the browser moves
  without laying out every element again (a viewBox change costs ~70 ms at 14k
  elements, the translate ~0). A zoom writes the viewBox. The snapshot export
  flattens the group, so exports are unchanged. `onViewBoxChange` reports every
  change; `onViewSettle` the view once it settles.
- **Viewport culling** (`cull`, on by default): only what meets the view plus
  half a view on each side is drawn; the drawn set changes only when the view
  leaves that region (or zooms far in). Panning inside it costs no render.
- **Level of detail** (`lod`): a drawing under 12 px on screen is drawn as its
  frame, tinted like its box.
- **Decluttering** (`declutter`), above.
- Each line, link and hanging tie is a memoised item; the box ↔ detail morph
  mounts once and is skipped when a whole view of more than 150 children flips.
- Zoom limits: 0.1× to max(8× the fit, 2 px per world unit), and a step only
  moves toward a limit (flying deep in, then zooming out, is a normal step).

The SVG export and server rendering always draw everything (no culling, no
level of detail, every text), so an export is the same at any zoom.

## `Transform2D`

A rigid transform: rotate `angleDeg` about a child-local `pivot` (typically the
layout center), then translate by `(x, y)`. `apply` maps child-local → composite
coordinates; `invert` does the reverse for hit-testing; `toSvgTransform()`
produces the single `transform` string used by both the live `<g>` and the SVG
export, so a child renders identically on screen and exported.

## Export

`CompositeSvgExporter` renders each child inside a rotated `<g>` via
`SvgExporter.renderContent`, under the same Office-safe constraints as the
single-diagram exporter (a rotated `<g>` of plain shapes is safe; no nested
`<svg>`). Labels ride with the child transform, applying a local `{0, 180}`
flip (`labelFlipDeg`) so they stay aligned with the rotated diagram's own axis
yet never read upside-down — they do not counter-rotate to horizontal.

### Diagram name label

Each child carries an always-on identifying label (`ChildLayout.name` /
`nameLabel`): the resolved diagram's `meta.name`, or the `libraryId` for an
unresolved placeholder. It is rendered larger and **bold** so it stands apart
from the element (position/bus/connection) labels.

Its placement is stored **on the instance**, relative to the child's own frame,
so it rides every move and rotation:

- **`DiagramInstance.labelAnchor`** — one of eight discrete slots named
  `{vertical}-{horizontal}` (`top-left`, `top-center`, `top-right`,
  `center-left`, `center-right`, `bottom-left`, `bottom-center`,
  `bottom-right` — `center-center` is omitted). Slots are semantic to the
  child's _own_ frame, so "top-left" stays the diagram's own top-left corner
  whatever its `angleDeg`. Default `top-left`.
- **`DiagramInstance.labelDirection`** — an extra quarter-turn rotation
  (0/90/180/270) of the label relative to the child, so the name can read along
  a different axis than the diagram (e.g. vertical). Default 0.

`CompositeLayoutEngine.resolveNameLabelLayout` resolves both into `nameLabel`
(`{ x, y, textAnchor, rotation, fontSize }`), where `rotation = labelDirection +`
a `{0, 180}` readability flip so the text never reads upside-down once the
child's own rotation and the direction combine. The label is drawn inside the
child's transform group and additionally rotated by `rotation` about its anchor.

Because the frame and label rotate together, keeping the label **inside** the
frame is a purely local problem: the anchor is pinned to the slot's edge and the
`text-anchor` is chosen so the text grows _into_ the frame rather than out of the
corner — at any `rotation`, including when the readability flip would otherwise
sweep it out. (A very long name may still overflow the far edge, exactly as a
horizontal element label does.)

Placement is edited through **`SetChildLabelCommand`** (before/after slot +
direction snapshots), so it is undoable and serialized. The label is
**independent of the labels-visibility toggle** (on by default; the Svelte view
exposes `showChildNames` and dispatches `labeldown` when the name is pressed so
the consumer can cycle the slot / rotate it). It renders identically on screen
and in the Office-safe export (plain `<text>`, presentation attributes only).

## Serialization

`CompositeSerializer` is a sibling of `Serializer` with its own version
(currently **2**) and `kind: 'composite'`, reusing `SldParseError`. The
composite schema is early-stage and **current-only**: its version was reset
(older shapes are rebuilt, not migrated), and later additions — line `kind`,
`meta.boxMode`, `portDirections`, `meta.autoFacing`, line `data`, `name` and
`namePlacement`, and a child's `locked` — are all optional fields under v2, so
v1 documents load unchanged. A version **newer** than the current one is rejected with
`Unsupported composite version N (maximum: 2)`, including documents saved
under the old, pre-reset numbering (e.g. `version: 3`), which the library
can't interpret. An app should surface that message rather than a generic
"not found"; the Svelte example offers to rebuild a seeded demo.
Dangling `libraryId`s (and dangling line anchors) are legal — they render as
placeholders / are dropped rather than failing the parse.

### A composite with its diagrams (.zip)

A composite file only refers to its diagrams by `libraryId`, so on its own it
round-trips only where those diagrams are kept (e.g. the Svelte example's
library). To move a whole grid, `bundleComposite(doc)` writes the composite plus
every resolved child's diagram, and `zipFiles` packs them into one archive:

```
<name>/<name>.composite.json
<name>/diagrams/<diagram name>.json   (one per distinct libraryId)
```

Each diagram file's `meta.id` is the `libraryId` the composite uses, which is
how a batch import (`ImportPlan`) relinks the children; file names don't
matter. `unzipFiles` reads the archive back into `{ path, text }` files for the
same import. Placement, locks, port pins, lines (kind, vertices, ratings,
names), every drawing (switch states included) and its `meta` (location,
`data` tags) come back; ids are fresh, as with any import. Auto-routed bends
are recomputed from scratch, so after a session of drags a few may differ from
what was on screen (Tidy gives the same result). Unresolved children are listed
in `bundle.unresolved` and not written. The zip is dependency-free:
`CompressionStream('deflate-raw')` where available (every current browser,
Node ≥ 20), stored otherwise; checksums are verified on read.
