# @sld-kit-examples/react-box

A private Vite + React demo of the **grid-level "box" view**: a simplified
single-line diagram where each substation/bus is a voltage-coloured **box**
(name + integer bus id) and the connections between them are drawn as orthogonal
lines carrying a _kind_ — overhead (solid), cable (dashed), transformer
(two-circle glyph) or three-winding transformer. Consumers, generators and
reactors hang off their own bay as short leads with their glyph.

**[▶ Live demo](https://adrisanchu.github.io/sld-kit/box/)**

It is built entirely on `@sld-kit/core` + `@sld-kit/react` by **extending the
composite** ("diagram of diagrams"): each box is a real child `SldDocument`
rendered in box mode; toggling box/detail (or an explorer fly-in) reveals the
full SLD underneath. The fixture is entirely **fictional** — invented names and
bus ids, no real network data.

```bash
pnpm --filter @sld-kit/core build     # adapters resolve core types from dist
pnpm run dev:example:react-box        # Vite dev server on http://localhost:5176
pnpm run build:example:react-box      # static SPA → examples/react-box/dist
pnpm --filter @sld-kit-examples/react-box test   # headless SSR smoke test
node examples/react-box/scripts/gen-sample-batch.mjs <dir> [seed] [--scale N]   # the fictional sample batch as JSON files (--scale 11: ~1,000)
pnpm --filter @sld-kit-examples/react-box bench   # layout / render timings at ~100, ~300 and ~1,000 diagrams (--case: PSS/E cases)
```

## What it demonstrates

- **Box mode** (`CompositeCanvas boxMode` + `boxSubLabel`) — children collapse to
  boxes coloured by voltage via `childColorClass`; the detail toggle swaps them
  for their internals.
- **Line kinds** — `CompositeLine.kind` drives the stroke and glyph; lines stay
  anchored to box terminals (`layout.snapTips`) so they follow a moved box.
- **Orthogonal drawing** — the draw tool constrains new lines to horizontal /
  vertical segments via `orthogonalizePolyline`.
- **Uniform boxes** — every box shares the core `BOX_SIZE` frame, so grid-aligned
  boxes give exactly straight ties.
- **Numeric line labels** — `LINE_RATINGS` readings are folded into each
  `CompositeLine.data`, like the power-flow example's readings. They hold
  fictional seasonal capacities (`[winter, spring, summer, autumn]`, either all
  four filled or winter + summer only) and transformer MVA ratings. The engine's
  `lineLabels` resolver (`ratingLabels`) formats them into rows: `winter/spring`
  over `summer/autumn`, or a single `winter/summer` row. The core layout places
  them. Lines without a reading have no label.
- **Double bus + coupler** — CHARLIE has two bars, each carrying its own bus id
  in `data`. Switching state is core's first-class `Position.state` (absent =
  closed). The open coupler gets core's default faded, dashed look with no app
  code. `src/topology.ts` (example-local, not core) walks the topology through
  `effectiveState`: closed positions join what they touch, open ones conduct
  nothing. Bars joined that
  way form one **bus section**. The engine's `boxSections` hook (`boxSplit`)
  draws one box per section. The coupler starts **open**, so CHARLIE shows as
  two boxes (`39770` toward ALPHA; `39771` toward DELTA and a demand) joined by
  a muted dashed tie. With the coupler closed they merge into one box,
  `39770 / 39771`. Lines whose feeder is de-energised are drawn grey on screen
  and in the export. One format resolver returns `{ stroke }` for them, used
  as the canvas `formatResolver` and the export's `theme.resolveElementFormat`. In the detail view each bar is labelled
  with its bus id instead of `BB1`/`BB2`. The child `LayoutEngine` gets a
  `busBarLabel` resolver and `busBarLabelAnchor: 'center-left'`, so the id sits
  beside the bar and never runs into a stem.
- **Three tools** in the toolbar: **Operate** (`O`), **Move** (`V`, the
  default) and **Draw** (`L`), plus **+** (`N`) for a new substation. `Esc`
  steps back: it cancels what's in progress (a line, the bay picker, a
  placement), and with nothing in progress it leaves Draw for Move.
  - **Operate** reuses the adapter's explore mode (`explore`, `focusedId`,
    `onChildFocus`, `onElementActivate`). In box view, clicking a substation
    _expands it in place_ (core `layout(doc, { expanded })`): the box morphs
    into its drawing while the camera flies in. In detail view it just flies
    in. Then click a position to open or close it. A click outside or Escape
    collapses back.
  - **Move** drags substations (in both views), selects lines, and pins
    feeder sides. With a box selected, **Edit** (or a double-click) opens it in
    the substation editor; Delete removes it **with every line anchored to it**.
    A selected line opens a popover to change its kind and ratings.
  - **Draw** adds lines (see _Authoring_ below).
  - Each toggle is a core `ChildDocumentCommand` wrapping an
    `UpdateElementCommand` on `Position.state`, so it's one step in the same
    undo/redo history as box moves and line edits.
  - Switch back to the box view and CHARLIE splits or merges to match. Its
    lines grey out when their bay is open.
  - The box view stays a read-only projection of switch state; you drag boxes
    and draw lines there.
- **Authoring** (`src/editor/`) — the grid is editable, bay by bay:
  - **Lines join bays, not boxes.** An anchor is a child's external feeder
    (`instanceId`, `connectionId`), and each feeder takes **one** line: only free
    feeders are snap targets (`freeTips`, via core's `CompositeDocument.linesAt`).
    Ending on a box body opens a **bay picker**: a free feeder, a **new bay**
    (grown on commit by `AutoBayCommand`, wrapped in `ChildDocumentCommand`), or
    **Design bay…**. The new bays and the line are one core `BatchCommand`, so a
    single undo removes them all.
  - **+** (toolbar, or `N`) opens `SubstationDialog`: a
    modal editor for the detailed SLD — grid, bars (with their bus id), bays and
    feeders (connection tool: bay → margin), plus name and kV — on a throwaway
    working copy with its own undo stack. **Done** turns it into a ghost that
    follows the pointer (laid out by the canvas's own engine); a click places it
    as one `AddChildCommand`.
  - **Editing** an existing box reuses the dialog; Save is one composite step —
    a `SnapshotCommand` on the child plus the removal of lines on deleted
    feeders (the footer warns first).
  - **Rows and columns** in the substation editor (Select tool): click a row
    handle or a column band, and a `LaneActionChip` says what's in it. Delete
    (the chip, the toolbar, or Delete / Backspace) removes an empty lane as one
    undoable `RemoveLaneCommand`; a bus-bar row, an occupied lane or the last
    one stays, and the chip says why (core `laneRemovalBlocker`). The chip
    follows pan / zoom through the canvas's `onViewBoxChange`.
  - **Double-click an element** in the substation editor (Select tool) to open
    `ElementEditDialog`: a bay's id, name and type; a bar's id, name and bus id;
    a feeder's asset, direction, connection point and lane. Edits are undoable
    steps (`UpdateElementCommand`, then `RenameElementCommand` for a new id), and
    an edit that would leave the document invalid is refused in the dialog. A
    feeder that lines attach to keeps its identifier: it is the box's terminal.
  - **Line popover** (`LinePopover`) edits kind (`UpdateLineKindCommand`) and
    ratings in `data` (`SetLineDataCommand`) as one step; labels re-place
    through the same `ratingLabels` resolver.
  - **Auto-links → lines** (Move) — two feeders sharing a connection id are
    joined by a dashed auto-link. Click it (the canvas highlights it through
    `selectedLinkId`) and **Make it a line** adds a real line anchored at both
    feeders (`CompositeLine.fromLink` + `AddLineCommand`), then opens the line
    popover for its kind, ratings and name. **Convert all N auto-links** does
    every one on the canvas as one undo step.
- **Target-lock affordances** — hover and selection are the adapter's own
  chrome, styled in [`src/app.css`](src/app.css) with CSS only: `CompositeCanvas`
  `hoverFrame` + `selectionCorners="brackets"` (one frame per box, `data-state`
  hover / selected, rounded and pushed out via `style.composite.selection`), and
  the dialog's `SldCanvas` `hoverHalo` + `haloCorners` (bays lock on, bars glow).
  The only app-side piece is `TargetPin`, which tethers a popover to its canvas
  point.
- **View toggles** — next to box / detail: **colour** (by voltage, or a
  drawing's positions by type through `childPositionColorClass`; boxes, bars
  and lines stay voltage-coded) and **labels** (all → bars and feeders → none,
  including the load / generator labels hanging off boxes). After Fit, **Σ**
  opens the adapter's `AssetLegend` over core `tallyPositions`: positions by
  type across what the filter shows. View state only (not saved, not undoable);
  the SVG export follows it.
- **Office-safe export** — `CompositeSvgExporter` with `boxMode`, `boxFill` and
  `boxSubLabel` produces a PowerPoint-pasteable SVG.
- **Export / re-import** — **Export** downloads the grid as one `.zip`: the
  composite plus every substation's drawing (core `bundleComposite` +
  `zipFiles`). **Import** reads that `.zip` (or the unzipped folder) back
  through the same `ImportPlan` and opens it: placement, locks, lines, drawings,
  switch states and tags come back; auto-routed bends are recomputed.
- **Bulk import** — **Import** (toolbar) opens `ImportDialog`: choose files, a
  folder, a `.zip` (opened in place, `unzipFiles`), drop files, or **Try a
  sample batch**. Core's `ImportPlan`
  checks every file and the dialog reports each one. Diagrams are appended as
  one undo step, to the right of what's there:
  - **Geographic** placement from each diagram's `meta.location`
    (`projectLocations` + `arrangeByAnchors`), with a slider from _True
    distances_ to _Even spacing_ and a live preview; diagrams without a location
    go in a grid below.
  - **Connections** placement (core `arrangeByLinks`) for batches without
    locations: diagrams that share a feeder end up close, so lines stay short.
    It is the default then. Or plain **Grid** placement.
  - Every feeder id two diagrams share becomes a line (a transformer feeder
    gets the transformer kind).
  - A batch holding a **composite** opens it instead, replacing the canvas
    (its children resolved from the batch's diagrams).
  - The sample (`src/samples/sampleBatch.ts`) is about 100 fictional "NODE nn"
    diagrams over open sea near 0°N 0°E: a dense cluster, a looser ring, far
    outliers, two-level sites and a few without a location. **Large sample
    (~1,000)** is the same grid grown ×11 (`sampleBatch(seed, { scale })`), to
    try the app at scale.
- **PSS/E cases** — the network icon in Edit's tools opens a case (`.raw` or
  `.rawx`) as the grid, with `@sld-kit/psse`: choose or drop a file, or try an
  invented one. The dialog says what is in the case and what couldn't be read,
  and can fold small generator and load buses into the bus that feeds them.
  - Everything happens in the browser: the file isn't uploaded. The reader
    loads the first time it is needed (`src/psse.ts` is the only module that
    imports the package).
  - Boxes are placed by what joins them (core `arrangeByLinks`), since a case
    rarely has coordinates.
  - Bus numbers, line ratings, and the area and zone filters come from the
    case's data (`data.psse`). A rating typed in the line popover wins over the
    case's.
- **Detail spread** — the engine's `detailSpread` centres each detail drawing
  on its box and pushes overlapping drawings apart, so the box view stays
  compact while the detail view never overlaps. A drag in detail view starts
  from the shown spot.
- **Lock** — select a substation and use the padlock next to the bin (or
  `⌥L` / `Alt+L`; `⌘/Ctrl+Shift+L` where the browser allows it). A locked
  substation keeps its exact spot in both views, can't be dragged (its padlock
  rattles) and is skipped by every layout algorithm (`DiagramInstance.locked`,
  `SetChildrenLockedCommand`). On the canvas it looks "bolted to the board": a
  neutral offset plate and a padlock tab, drawn through the canvas's
  `childDecor` hook (`src/editor/BoltDecor.tsx`); screen only, never exported.
- **Frozen layout + Tidy** — the engine runs with `freeze`: a drag moves and
  re-routes only the dragged substation, so large grids stay responsive and
  nothing else shifts. **Tidy** (the wand) re-runs everything on demand
  (`tidyCommand`): every line re-routes and, in box view, overlapping boxes
  are pushed apart, as one undo step. With locked substations it asks first
  whether to include them.
- **Multi-select** (Move) — Shift / ⌘ click adds or removes a substation,
  **Shift+drag** on the empty canvas draws a marquee (a plain drag still pans),
  ⌘A selects every visible one, Esc clears. Dragging any selected box moves
  the group (locked ones stay put), as one undo step; Delete and the padlock act
  on the whole selection (core `childrenInRect`, `removeChildrenCommand`).
- **Drops without overlaps** (box view) — dropping onto other boxes outlines
  the clash in amber and shows where the drop will land; on release it lands
  nudged clear, inside the same undo step (core `resolveDrop`).
- **Search** — ⌘K or the magnifier: a shadcn `Popover` + `Command` list that
  searches **name or substation** (core `searchChildren` with custom `fields`),
  grouped by voltage. A pick selects the substation, flies there and pulses a
  `LocateBeacon`. Substations hidden by the filter are flagged; picking one
  clears the filters that hide it first.
- **Layer filter** — the funnel next to search: a shadcn `Popover` with
  `Checkbox` rows and `Badge` counts over core's `facetOptions`. Facets:
  voltage, this example's own fictional tags in `meta.data` (community,
  commissioning — see `src/tags.ts`), and **Feeders** (all connected / some
  disconnected), derived from the switches rather than stored: open a bay in
  Operate and the substation moves between the two. Hidden substations keep their
  spots (core `filterLayout`), and the lines touching them go too; a
  "Filtered · N of M" pill clears it. Tidy is off while filtering (it would move
  substations you can't see).

- **At scale** — try **Import → Large sample (~1,000)**, and
  `pnpm --filter @sld-kit-examples/react-box bench` for the numbers.
  - **Detail view is for a small set**: with more than 100 substations shown,
    the canvas stays in box view (core `maxDetailChildren`) and the box/detail
    button says to filter. Filtered to 100 or fewer, detail view lays out only
    those (core `visible`), so it opens in a blink.
  - **Opening the substations in view**: on a big grid, zoom in until 25 or
    fewer are in view and the same button offers to open them into their
    drawings, pushing their neighbours apart (core `openableInView` +
    `spreadExpanded`). They stay open while you navigate until you close them;
    nothing opens on its own.
  - **Labels by how crowded the view is** (the canvas's `declutter`): box names
    and drawing titles always; line ratings and load labels up to 150 in view;
    position, bar and feeder labels up to 30.
  - The canvas pans without re-rendering, draws only what's near the view
    (`cull`) and draws a tiny drawing as its frame (`lod`); the SVG export
    always has everything.

## Floating-connector routing (in core)

Line geometry isn't stored per view. `CompositeLayoutEngine` resolves each
endpoint to the **active view's frame** at layout time — a box-perimeter point in
box mode, the SLD arrow tip in detail mode — so the same document lays out
cleanly in both. The pieces live in `@sld-kit/core` (`packages/core/src/composite/`):

- **`PortResolver`** turns an `(instanceId, connectionId)` reference into a
  floating `Port` (`{ point, side }`), spread across same-side feeders by slot.
- **`OrthogonalRouter`** stubs out of each port perpendicular to its side and
  joins them with a Manhattan L/Z. When that L/Z would cut through another box,
  it detours around every child box with as few bends as possible. A demand is a node-relative lead off its feeder.
- **Curved bends** — the toolbar's spline toggle flips `meta.defaultRouting`
  between `orthogonal` and `curved` (`SetDefaultRoutingCommand`, undoable).
  `curved` takes the same route and draws each bend as a circular arc.
- A feeder's exit side follows a `COALESCE`: per-instance pin, then
  `meta.autoFacing`, then the child's authored direction.

Because routing happens in the layout engine, `CompositeSvgExporter` exports the
same geometry the canvas draws.

Everything the app decides — voltage colours, the bus-id label, the active line
kind, the editor dialog and pickers — lives here, not in the package: the components only emit semantic
callbacks (the adapter contract).
