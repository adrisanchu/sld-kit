# Packages

The published `@sld-kit/*` packages: the **file format**, one **headless engine** and a
**framework adapter** per UI library.

| Package            | npm               | What it is                                                                                                                                                                |
| ------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`schema`](schema) | `@sld-kit/schema` | The JSON format: types, validators with rule codes, JSON Schema files, conformance suite. Zero deps, any language.                                                        |
| [`core`](core)     | `@sld-kit/core`   | Document model, layout, undo/redo commands, JSON (de)serialization, PowerPoint-safe SVG export. Depends only on `schema` and re-exports it; ESM-only, framework-agnostic. |
| [`svelte`](svelte) | `@sld-kit/svelte` | Svelte 4 components: headless pan/zoom canvas, element views, editor chrome.                                                                                              |
| [`react`](react)   | `@sld-kit/react`  | React 18/19 components: the same surface, ported 1:1 from the Svelte adapter.                                                                                             |
| [`cim`](cim)       | `@sld-kit/cim`    | CIM (IEC 61970 / 61968) interchange: translates documents into a CIM graph and back, writes and reads CGMES RDF/XML. Peer on `core` only; not an adapter.                 |
| [`psse`](psse)     | `@sld-kit/psse`   | PSS/E cases as diagrams: reads a case and builds one document per voltage level and a grid. Peer on `core` only; not an adapter.                                          |

The dependency graph is linear: **schema → core → adapters**. Core depends on
`@sld-kit/schema` and re-exports all of it, so the format and the engine import from one
place. Adapters never fork the engine — they render what `@sld-kit/core` computes and
declare it as a **peer dependency** (one shared copy, schema included), so a consumer
installs both:

```bash
npm install @sld-kit/core @sld-kit/react   # or @sld-kit/svelte
```

Use `@sld-kit/schema` on its own only where the engine isn't wanted: validating files on a
server, a tool in another language (it ships JSON Schema files), or an engine of your own.

## The adapter contract

Every adapter follows the same rules. They are what make the packages swappable and what
any new adapter (Vue, Svelte 5) must honour.

- **No dialogs, no persistence, no routing.** Components emit semantic events
  (`select`, `editlabel`, `settool`, `settype`, `matrix`, `delete`, …); the host app
  decides what to do. Dialogs live in the app, never in the package.
- **No bundled UI kit.** Zero runtime dependencies. The only icon dependency is a peer
  (`lucide-svelte` / `lucide-react`).
- **One engine peer.** `@sld-kit/core` is the only `@sld-kit/*` peer: the format
  (`@sld-kit/schema`) comes with it, one shared copy, so `instanceof SldParseError` holds.
  Import format names (`PositionType`, `EXTERNAL_ASSET_KINDS`, …) from `@sld-kit/core`;
  never add `@sld-kit/schema` to an adapter.
- **Injectable strings.** Every visible string ships an English default and is overridable
  through a `labels` prop, so apps localize without forking.
- **Injectable theming.** Colors come from the consumer's CSS. Components emit one class
  per position type (the `tokens` map, default `sld-pos-*`) and paint against the
  `--sld-pos` custom property that class sets. Dark mode and re-theming are app-side.
- **Numbers vs. colors.** `SldViewStyle` owns every stroke width, opacity, dash pattern
  and handle radius; CSS owns every color. Keep the split.
- **The export is the screen.** A canvas's `exportSvg()` renders a clean view (no
  selection, hover or chrome, layout-size texts) for one synchronous render, and
  `snapshot.ts` bakes every computed style into Office-safe attributes (colours as
  `#rrggbb`). `snapshot.ts` is byte-identical in both adapters (a React test enforces it,
  #96). Any new canvas chrome must carry `data-sld-chrome` (it stays mounted during the
  export, so entry animations don't replay), and any new visual option must reach the
  export too. The composite canvas draws into a `data-sld-view` pan group (a pan
  translates it; the snapshot flattens it), and its culling, level of detail and
  decluttering are off while exporting, so an export is the same at any zoom: keep any
  new view-dependent shortcut off in the export too.

> **Tailwind purge warning.** Adapters emit Tailwind utility classes but ship no Tailwind
> config. The consuming app **must** include the built package in its Tailwind sources or
> the diagram loses its colors. Tailwind v3: add to `content`. Tailwind v4:
> `@source "../node_modules/@sld-kit/react/dist";`

## Artifact verification

Every package is covered by `build`, `typecheck`, `lint` and `test` — those are root
scripts that run `pnpm -r`, so they execute in each workspace package. On top of that,
`verify:pack` (`build` + [publint](https://publint.dev) + [attw](https://arethetypeswrong.github.io))
guards what actually gets published.

`verify:pack` exists on **`schema`, `core` and `react` only**, and that asymmetry is deliberate:

| Package  | publint | attw                                          |
| -------- | :-----: | --------------------------------------------- |
| `schema` |   ✅    | ✅ (JSON subpaths skipped: no types to check) |
| `core`   |   ✅    | ✅                                            |
| `react`  |   ✅    | ✅                                            |
| `svelte` |   ✅    | ❌ cannot run — see below                     |

`svelte-package` publishes the **`.svelte` source files** into `dist/`, so the package's
`index.d.ts` contains `import SldCanvas from './SldCanvas.svelte'`. attw's TypeScript
resolver cannot resolve a `.svelte` specifier and reports a false-positive
`Internal resolution error` on both node16 rows. `schema`, `core` and `react` are unaffected
because tsup emits a single self-contained `index.d.ts`.

So `@sld-kit/svelte` has no `verify:pack` script at all, and CI has no line for it. **Don't
add one** expecting it to pass — it can't, without suppressing the very rule that makes
attw useful.

## Component status

Status legend: ✅ complete · 🚧 in progress · ⬜ pending

### Canvas + element views

| Component                | What it does                                                                                                                                                                                                                                                                                                                                                  | Svelte 4 | React |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | :---: |
| `SldCanvas`              | The `<svg>` host of a single diagram. Owns the pan/zoom viewBox and renders every element view in z-order (connections → bars → positions).<br>Emits selection, drag and raw canvas-point events; takes overlay slots above and below the elements.                                                                                                           |    ✅    |  ✅   |
| View-change notification | Chrome positioned over a canvas in screen px (a lane chip, a popover) follows pan / zoom. Svelte: `getViewBox()` returns a store to subscribe. React: `onViewBoxChange(viewBox)` on `SldCanvas` and `CompositeCanvas` (#128).                                                                                                                                 |    ✅    |  ✅   |
| `PositionView`           | Draws one `Position` as a rounded, type-colored box with a centred label and an optional dashed selection halo.<br>Emits `select` / `dragstart` on pointerdown and `editlabel` on double-click; dims while being dragged.                                                                                                                                     |    ✅    |  ✅   |
| `BusBarView`             | Draws one `BusBar` as a thick filled bar spanning its row, with a bold label at `busBarLabelAnchor` (`top-left`, the default, or `center-left` beside the bar).<br>Draws the layout-resolved `geo.label`, so a core `busBarLabel` resolver can override the text. Colors via `currentColor` so a `colorClass` (e.g. a voltage bucket) can retint it; no drag. |    ✅    |  ✅   |
| `ConnectionView`         | Draws one `Connection`: the orthogonal path with hop arcs, plus optional arrowhead, junction dot, asset glyph and label, and a three-winding transformer's branch (stub, arrow, label).<br>Carries an invisible fat hit stroke so thin lines stay easy to click.                                                                                              |    ✅    |  ✅   |
| `GhostPreview`           | Translucent snapped preview of the position being placed or dragged, centred in the target slot.<br>Green outline when the drop is valid, dashed red when rejected.                                                                                                                                                                                           |    ✅    |  ✅   |
| `GridOverlay`            | Edit-mode layer outlining every free slot with a dashed rounded rect.<br>Tints the drop target green/red and the cells a reflow would displace amber; draws the bus-bar insertion boundary line.                                                                                                                                                              |    ✅    |  ✅   |
| `LaneOverlay`            | Row/column selection chrome: full-height column hit bands, row highlight bands and numbered handle tabs in the left margin.<br>Adds dashed "+" affordances at the grid edges; emits `selectlane` / `addlane`.                                                                                                                                                 |    ✅    |  ✅   |
| Styling hooks            | `sld-busbar` / `sld-position` / `sld-connection` roots with `data-hover` / `data-selected`; halo parts `sld-halo` / `-body` / `-outline` / `-corner` painted from `--sld-halo-*`.<br>`SldCanvas` `hoverHalo`, `haloCorners`, `busBarHitSlop` and `onElementHover` / `elementhover` (#69).                                                                     |    ✅    |  ✅   |
| Literal resolver colours | `PositionView` / `BusBarView` draw a `formatResolver`'s `fill`, `stroke` and `text` exactly as the core exporter does (a literal `fill` is opaque unless `fillOpacity` says otherwise).                                                                                                                                                                       |    ✅    |  ✅   |
| `exportSvg`              | Export what the canvas shows: a clean-view render (no selection, hover, chrome) plus `snapshotSvg`, every computed style written as Office-safe attributes.<br>Overlays marked `data-sld-chrome` are skipped; `beforeSnapshot` picks the colour scheme.                                                                                                       |    ✅    |  ✅   |
| `SymbolGlyph`            | Draws a `SymbolRegistry` glyph scaled into a box over an optional opaque backing rect, stroking `currentColor`.<br>Shared by `ConnectionView` (external asset glyphs) and the composite line adornments (transformer / demand) and hanging ties.                                                                                                              |    ⬜    |  ✅   |

### Editor chrome (event-dispatching, no dialogs)

| Component              | What it does                                                                                                                                                                                                                                         | Svelte 4 | React |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | :---: |
| `SldToolbar`           | The floating bottom pill: zoom, export, color-mode and label-mode controls, plus an edit cluster (select, grid, bar, position, connection, delete, undo/redo).<br>Owns the keyboard shortcuts and shows a hint bar while a placement tool is active. |    ✅    |  ✅   |
| `PositionTypeFlyout`   | Chevron split-button that opens a list of position types, each with its color dot.<br>Emits `settype`; the parent owns the active type.                                                                                                              |    ✅    |  ✅   |
| `MatrixCreatorFlyout`  | Word-style 8×8 grid-size picker; hovering highlights the top-left rectangle.<br>Emits `create` with the chosen rows × columns.                                                                                                                       |    ✅    |  ✅   |
| `ExportFlyout`         | Two-item menu card offering "Export JSON" and "Export SVG".<br>Shared by both the single and composite toolbars.                                                                                                                                     |    ✅    |  ✅   |
| `ExternalAssetPopover` | Absolutely-positioned form shown when a connection ends in the margin: asset-kind select plus an optional free-text label.<br>Emits `confirm` / `cancel`; Enter and Escape are wired.                                                                |    ✅    |  ✅   |
| `LaneActionChip`       | Floating info chip for the selected row/column: title, occupancy summary, close and delete buttons.<br>Delete stays disabled with a reason tooltip while the lane can't go (core `laneRemovalBlocker`: last lane, bus-bar row, occupied).            |    ✅    |  ✅   |

### Composite ("diagram of diagrams")

| Component           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Svelte 4 | React |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | :---: |
| `CompositeCanvas`   | The `<svg>` host of a composite: dashed auto-links, manual lines, every placed child, and the selected line's bend handles.<br>Adds draw-mode chrome (snap rings, draft polyline) and emits the full line-editing event set.                                                                                                                                                                                                                                                                                                                                                                                                            |    ✅    |  ✅   |
| `CompositeExplorer` | Read-only "operate and watch" wrapper over `CompositeCanvas`: click a child to fly into it, click the background to fly out.<br>Injects the flow and line-label overlays; emits `elementactivate` and `focuschange`.                                                                                                                                                                                                                                                                                                                                                                                                                    |    ✅    |  ✅   |
| `CompositeToolbar`  | The composite equivalent of `SldToolbar`: fit, export, color/label modes, plus draw-line, import, delete and undo/redo.<br>No placement tools and no edit-mode toggle. Opt-in Tower button after draw-line (React `onTowerMode` + `towerActive`; Svelte `towerActive`, hidden while `null`, + `towermode`), with a hint bar that names the selected tower (`selectedTowerName`) (#152).                                                                                                                                                                                                                                                 |    ✅    |  ✅   |
| `AssetLegend`       | Position-count card over a core `tallyComposite` / `tallyPositions` result: a type × category cross-tab with totals and an "N diagrams not found" footnote (#16).<br>Row swatches use `positionTokens`, column swatches each category's `ElementFormat`, so it doubles as a key. Opt-in toolbar toggle on `CompositeToolbar`: Svelte `legendOpen` + `togglelegend` (hidden while `null`); React `legendOpen` + `onToggleLegend` (hidden without the callback).                                                                                                                                                                          |    ✅    |  ✅   |
| `ChildDiagramView`  | Renders one placed child diagram under its `Transform2D`, reusing the element views with labels kept upright.<br>Falls back to a dashed "Diagram not found" placeholder; supports focus and dim states.                                                                                                                                                                                                                                                                                                                                                                                                                                 |    ✅    |  ✅   |
| Hover tracking      | `CompositeCanvas` tracks the child under the pointer: `onChildHover` / `childhover`, `hoverFrame` (same frame, `data-state="hover"`, never stacked on the selection) and controlled `hoveredChild` (#69).                                                                                                                                                                                                                                                                                                                                                                                                                               |    ✅    |  ✅   |
| Auto-link selection | `CompositeCanvas` `selectedLinkId`: the selected auto-link (by connection id, reported through `onLinkDown` / `linkdown`) is drawn solid and heavier, `data-state="selected"`; screen only. Promote it with core `CompositeLine.fromLink` + `AddLineCommand` (#125).                                                                                                                                                                                                                                                                                                                                                                    |    ✅    |  ✅   |
| `CompositeSearch`   | Search button with the default pop-up (`SearchPanel`, right above the button): type to find a child by name or id (core `searchChildren`), ↑ / ↓ / Enter to pick, `/` to open. Flags hits a filter hides (`hiddenIds`). Override step by step: `fields` / `search` (what matches), `renderPanel` / `panel` slot (what the pop-up shows), `onOpen` / `external` (the app's own UI). Opt-in on `CompositeToolbar`: `search` (React; Svelte `search` + `searchpick` / `searchopen`, `search-panel` slot). (#120)                                                                                                                           |    ✅    |  ✅   |
| `SearchPanel`       | The default panel on its own (input + hits), for a side sheet or page header.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |    ✅    |  ✅   |
| `LocateBeacon`      | "Here it is" after a fly-to: a ring pulses out twice around a world rect, then fades; `data-sld-chrome`, screen-constant strokes, still under reduced motion. Pairs with `flyTo(bounds, { padding })` (context around the target) and `CompositeExplorer`'s `focus(id)`.                                                                                                                                                                                                                                                                                                                                                                |    ✅    |  ✅   |
| `CompositeFilter`   | Filter button with a count badge and the default pop-up (`FilterPanel`, right above the button): a checkbox per facet value with contextual counts, per-facet "Clear", "Showing N of M · Clear all"; stays open while you tick, so the canvas updates live (the app passes core `filterLayout(layout, visible)` to the canvas). Override step by step: `facets` / `valueLabel`, `renderPanel` / `panel` slot, `onOpen` / `external`. Picks in a facet it isn't given are ignored (core `keepKnownFacets`). Opt-in on `CompositeToolbar`: `filter` (React; Svelte `filter` + `filterchange` / `filteropen`, `filter-panel` slot). (#121) |    ✅    |  ✅   |
| `FilterPanel`       | The default filter panel on its own, for a side sheet or sidebar. `scopes` (core `discoverFilterScopes`) filters every kind of entity: one group per scope (positions, lines, towers…) with its own "Showing N of M", headings from `labels.scopes`, sticky while scrolling. Every facet has "Select all / Deselect all" (core `pickFacetValues`); one with more than five values gets a search box, and while searching they become "Select matching / Deselect matching".                                                                                                                                                             |    ✅    |  ✅   |
| Multi-select        | `CompositeCanvas` `selectedIds` (a frame per selected child; `selectedId` stays the primary, the only one with the rotation and feeder handles) and opt-in `marquee`: Shift+drag on the background draws a rubber band (`sld-marquee`, `data-sld-chrome`), previews what it covers and reports it through `onMarquee` (core `childrenInRect`). Bulk delete: core `removeChildrenCommand`. `SelectionFrame` `rotateHandle` (#112).                                                                                                                                                                                                       |    ⬜    |  ✅   |
| `selectionCorners`  | Corner treatment of the selection / hover frames: `dots` (default), `brackets` or `none` (#69).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |    ✅    |  ✅   |
| `SelectionFrame`    | Figma-style selection chrome around the selected child: dashed polygon through its world corners plus corner dots.<br>Carries the rotation handle that emits `rotatestart`; also draws hover frames.<br>Headless styling (#69): `sld-selection` / `-body` / `-outline` / `-corner` / `-rotate` parts, `data-state` / `data-hover` / `data-section` / `data-corners`, `--sld-selection-stroke/-width/-dash` and `style.composite.selection` (padding, radius, bracket arms). See each adapter's "Styling the chrome".                                                                                                                    |    ✅    |  ✅   |

#### Box view (grid-level SLD)

A simplified "diagram of boxes": zoomed out each child is a voltage-coloured box
(name + bus id); zoom in (explore fly-in) reveals its full SLD. Lines between
boxes carry a **kind** — overhead (solid), cable (dashed), transformer (two-circle
glyph), three-winding transformer (three circles) or demand (triangle terminus) — and route with **floating connectors**.
Every feeder no line or auto-link takes (generator, storage, load, reactor,
synchronous machine, transformer) leaves its box on its own, with its glyph and label
(`layout.hangers`), plus an arrowhead when the grid continues outside (transformers):
the core layout resolves each endpoint to the active view's frame (box perimeter
vs SLD arrow tip) and computes the bends, so the _same_ document lays out cleanly
in both views. A feeder's exit side follows a `COALESCE`: a per-instance **pin**
(highest), an optional **auto-facing** policy (`meta.autoFacing` — the side that
faces the peer, derived from live positions, so it re-derives during a drag), then
the child's **authored** direction. All in `@sld-kit/core` (extends
`CompositeDocument`; no new document type), so both adapters and the SVG export
inherit it.

Try it: [live demo](https://adrisanchu.github.io/sld-kit/box/) (React, from
[`examples/react-box`](../examples/react-box)).

| Capability                                                                         | Where                                                                                                                                                                                                                                                                                                                                                                                    | Svelte 4 | React |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | :---: |
| `boxMode` / `boxSubLabel`                                                          | `CompositeCanvas`, `ChildDiagramView`, `CompositeExplorer`                                                                                                                                                                                                                                                                                                                               |    ⬜    |  ✅   |
| Line kinds + glyphs                                                                | `CompositeCanvas` (core `CompositeLine.kind` + layout)                                                                                                                                                                                                                                                                                                                                   |    ⬜    |  ✅   |
| Hanging ties (`layout.hangers` + `hangerFormat`, staggered leads, outward `arrow`) | `CompositeCanvas` (core derives them from each child's feeders); their labels follow `showConnectionLabels`                                                                                                                                                                                                                                                                              |    ⬜    |  ✅   |
| `orthogonal` draw + `orthogonalizePolyline`                                        | `CompositeCanvas` + `routing`                                                                                                                                                                                                                                                                                                                                                            |    ⬜    |  ✅   |
| Floating-connector router (`layout.snapTips`)                                      | core `CompositeLayoutEngine`; `snapTargets` prop                                                                                                                                                                                                                                                                                                                                         |    ⬜    |  ✅   |
| Obstacle-avoiding router (lines detour around boxes)                               | core `OrthogonalRouter` (no adapter surface)                                                                                                                                                                                                                                                                                                                                             |    ✅    |  ✅   |
| Parallel-route lanes (bundled routes bend on separate lanes)                       | core `CompositeLayoutEngine` (no adapter surface)                                                                                                                                                                                                                                                                                                                                        |    ✅    |  ✅   |
| `curved` routing (rounded bends, `cornerRadius`)                                   | `CompositeCanvas` lines + links via `connectionPath` / `linkNodeDots`                                                                                                                                                                                                                                                                                                                    |    ✅    |  ✅   |
| Port-direction override (`onPortDirection`)                                        | `CompositeCanvas` feeder handle → `SetPortDirectionCommand`                                                                                                                                                                                                                                                                                                                              |    ⬜    |  ✅   |
| Auto-facing policy (`meta.autoFacing`)                                             | core-derived; `SetAutoFacingCommand` (no adapter surface)                                                                                                                                                                                                                                                                                                                                |    ⬜    |  ✅   |
| Uniform box size (`boxSize`, default `BOX_SIZE`)                                   | core `CompositeLayoutEngine` option (no adapter surface)                                                                                                                                                                                                                                                                                                                                 |    ⬜    |  ✅   |
| Line labels (`CompositeLine.data` + `lineLabels`)                                  | core layout places `ln.label`; `CompositeCanvas` draws it                                                                                                                                                                                                                                                                                                                                |    ✅    |  ✅   |
| Line names (`CompositeLine.name` + `namePlacement`)                                | core layout places `ln.nameLabel` (always on, always readable); `CompositeCanvas` draws it (`sld-line-name`); `CompositeToolbar` `lineSelected`                                                                                                                                                                                                                                          |    ✅    |  ✅   |
| Line text collisions (flip, slide, or callout + leader)                            | core layout (`labelSlot` / `nameSlot`, `leader`); `CompositeCanvas` draws leaders (`sld-line-leader`)                                                                                                                                                                                                                                                                                    |    ✅    |  ✅   |
| Transmission towers (`layout.towers`)                                              | `CompositeCanvas` draws each tower (bar + circle, `sld-tower`, first circuit's colour) and its code (`sld-tower-name`); `selectedTowerId` halo; `onTowerDown` / `towerdown` (in draw mode too, to pass a tower) (#150); `CompositeToolbar` tower mode, whose line clicks go through core `towerClickOnLine` (#152)                                                                       |    ✅    |  ✅   |
| Zoom-aware line names (`lineNameScreenSize`)                                       | `CompositeCanvas` re-places names per zoom via core `readableLineNameSize` (≥ `minPx` zoomed out, ≤ 90% of the line)                                                                                                                                                                                                                                                                     |    ✅    |  ✅   |
| Zoom-aware texts (`textScreenSize`: ratings, names, hanger labels)                 | `CompositeCanvas` re-places texts per zoom via core `readableTexts`, capped by `textGrowthCaps` (Svelte: no hangers until #54)                                                                                                                                                                                                                                                           |    ✅    |  ✅   |
| Section boxes (`boxSections` → `child.boxes`/`ties`)                               | core layout; `ChildDiagramView` box branch, `boxSubLabel(child, section)`                                                                                                                                                                                                                                                                                                                |    ⬜    |  ✅   |
| Position colour override (`childPositionColorClass`)                               | `CompositeCanvas` → `ChildDiagramView` `positionColorClass`: a drawing's positions take their own colour (`null` = the type token) while boxes and bars keep `childColorClass`, e.g. voltage-coded boxes with positions by type (#127)                                                                                                                                                   |    ⬜    |  ✅   |
| Expand in place (`layout(doc, { expanded })`) + box ↔ detail morph                 | `ChildDiagramView` (`animateMorph`), `CompositeCanvas` (expanded drawn last, re-routed lines fade in)                                                                                                                                                                                                                                                                                    |    ⬜    |  ✅   |
| Lock a placement (`DiagramInstance.locked`)                                        | core `SetChildrenLockedCommand`, detail spread keeps it fixed; `ChildDiagramView` marks it `data-locked`                                                                                                                                                                                                                                                                                 |    ⬜    |  ✅   |
| Layer filter query (`facetOptions`, `filterLayout`)                                | core `filter` (#121): facets (by hand, or `dataFacets` from `meta.data`), contextual counts, hide in place (lines, hangers and snap tips go with a hidden child); `CompositeSvgExporter` `visible`. UI: `CompositeFilter` / `FilterPanel`; scoped: `discoverFilterScopes` / `filterVisibility` / `applyFilter` hide elements, lines and towers in place, `CompositeSvgExporter` `filter` |    ✅    |  ✅   |
| Drop without overlaps (`resolveDrop`)                                              | core `arrange` (no adapter surface): the offset that clears a dropped box or group; react-box previews it while dragging and folds it into the move (#74)                                                                                                                                                                                                                                |    ✅    |  ✅   |
| Locked-overlap query (`findOverlaps`)                                              | core `arrange` (no adapter surface); react-box tints overlapping locked drawings amber                                                                                                                                                                                                                                                                                                   |    ✅    |  ✅   |
| App decorations per child (`childDecor`, given `pxPerUnit`)                        | `CompositeCanvas` draws them under / over the children (screen only, never exported)                                                                                                                                                                                                                                                                                                     |    ⬜    |  ✅   |
| Frozen layout (`freeze`) + Tidy (`tidyCommand`, `includeLocked`)                   | core `CompositeLayoutEngine` / `tidy` (no adapter surface): routes and the detail spread change only where the document did                                                                                                                                                                                                                                                              |    ✅    |  ✅   |
| Memoised children and lines (structural sharing)                                   | core `layout()` keeps unchanged children, lines, links and hanging ties; `ChildDiagramView` and the canvas's line / link / tie items are `memo` (Svelte: `immutable`)                                                                                                                                                                                                                    |    ⬜    |  ✅   |
| Panning without a re-render (`data-sld-view` pan group)                            | `CompositeCanvas` writes the view to the DOM; a pan translates the content group, a zoom writes the viewBox; `onViewBoxChange` (every change) and `onViewSettle` (once settled). Both adapters' `snapshot.ts` flatten the group, so exports are unchanged                                                                                                                                |    ⬜    |  ✅   |
| Viewport culling (`cull`)                                                          | `CompositeCanvas`: draws what meets the view plus a buffer; off for the export and server rendering                                                                                                                                                                                                                                                                                      |    ⬜    |  ✅   |
| Level of detail (`lod`)                                                            | `CompositeCanvas` → `ChildDiagramView` `lod`: a drawing under 12 px on screen is drawn as its frame                                                                                                                                                                                                                                                                                      |    ⬜    |  ✅   |
| Decluttering (`declutter`)                                                         | core `declutterTexts` / `childrenInView`; `CompositeCanvas` hides lower-ranked texts in a crowded view (`ChildDiagramView` `showBoxTexts`); the export draws every text                                                                                                                                                                                                                  |    ⬜    |  ✅   |
| Detail view for a small set (`maxDetailChildren`, default 100)                     | core engine option + `visible` / `boxMode` requests, `layout.boxMode` / `detailLimited` (the core exporter follows them); `CompositeCanvas` `boxMode` defaults to `layout.boxMode`                                                                                                                                                                                                       |    ⬜    |  ✅   |
| Opening the children in view (`openableInView` + `spreadExpanded`)                 | core: the zoomed-in box view's children, opened in place with neighbours pushed apart (only those meeting `within` move); react-box puts it on the box/detail button                                                                                                                                                                                                                     |    ⬜    |  ✅   |
| Zoom limits that never snap                                                        | both `panzoom.ts`: 0.1× to max(8× the fit, 2 px per unit); a step only moves toward a limit                                                                                                                                                                                                                                                                                              |    ✅    |  ✅   |
| Open-bay default look (`Position.state` → `resolveFormat`)                         | `PositionView`                                                                                                                                                                                                                                                                                                                                                                           |    ✅    |  ✅   |
| Open-bay connections grey + dashed (`switchOpenConnectionFormat`)                  | `ConnectionView` (`doc` prop), `CompositeCanvas` via `linkFormat`/`lineFormat`                                                                                                                                                                                                                                                                                                           |    ✅    |  ✅   |
| Section hover frames (core `sectionWorldCorners`)                                  | `ChildDiagramView` per-section hit rects; `CompositeCanvas` frames the hovered section (#69)                                                                                                                                                                                                                                                                                             |    ⬜    |  ✅   |
| `ElementFormat.stroke` (line colour)                                               | `ConnectionView`, `CompositeCanvas` links + lines                                                                                                                                                                                                                                                                                                                                        |    ✅    |  ✅   |

### Flow overlays (generic, domain-agnostic)

| Component          | What it does                                                                                                                                                                                      | Svelte 4 | React |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | :---: |
| `FlowOverlay`      | Animates travelling dots along any set of world-space polylines, driven by a consumer `FlowResolver`.<br>Pure CSS `stroke-dashoffset` motion, with `paused` and `prefers-reduced-motion` freezes. |    ✅    |  ✅   |
| `LineLabelOverlay` | Draws a rounded contrast pill with a value at a fraction along each line, driven by a `LineLabelResolver`.<br>Auto-rotates to the line angle without ever reading upside-down.                    |    ✅    |  ✅   |

### Modules (non-component public API)

| Module                      | What it does                                                                                                                                                                            | Svelte 4 | React |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | :---: |
| `panzoom`                   | Framework-agnostic viewBox mechanics: wheel pan, Ctrl/Cmd+wheel and pinch zoom, space-pan, `zoomToFit`, eased `flyTo` tweens.                                                           |    ✅    |  ✅   |
| document binding            | Bridges a core document's `subscribe()` into the framework's reactivity.<br>Svelte: `createDocStore`. React: `useSldDocument` (version counter — see below).                            |    ✅    |  ✅   |
| command-stack binding       | Tracks `canUndo` / `canRedo`. Svelte: subscribe inline. React: `useCommandStack`.                                                                                                       |    ✅    |  ✅   |
| `style` (`SldViewStyle`)    | Numeric presentation config — stroke widths, opacities, selection halo (`selection`) and composite frame (`composite.selection`), handle radii — deep-merged over `DEFAULT_VIEW_STYLE`. |    ✅    |  ✅   |
| `format` (`FormatResolver`) | The per-element styling seam; pass the same function to the exporter's `theme.resolveElementFormat` so screen and export agree.                                                         |    ✅    |  ✅   |
| `labels`                    | Every English default string plus the `positionTokens` class map.                                                                                                                       |    ✅    |  ✅   |
| `download`                  | `downloadText`, `downloadBlob` + `slugify` for client-side export.                                                                                                                      |    ✅    |  ✅   |
| `snapshot`                  | `snapshotSvg` (live `<svg>` → Office-safe SVG string) and `CHROME_ATTR`. A byte-identical copy in each adapter, checked by a React test, until #96.                                     |    ✅    |  ✅   |
| `flow` types / `worldLines` | `FlowStyle` / `FlowResolver` / `LineLabel` types, and flattening a `CompositeLayout` into world-space polylines.                                                                        |    ✅    |  ✅   |

## Porting an adapter

The React port is a behavioural 1:1 of the Svelte one. These conventions are the written
contract for the next adapter.

| Svelte 4                                  | React                                                         |
| ----------------------------------------- | ------------------------------------------------------------- |
| `export let x = d`                        | destructured prop with a default                              |
| `createEventDispatcher` + `on:select`     | `onSelect?: (detail) => void` callback prop                   |
| `$:` derived value                        | `useMemo`                                                     |
| `bind:this` + `export function`           | `forwardRef` + `useImperativeHandle`, exported `*Handle` type |
| `<slot name="background" />` / `<slot />` | `background?: ReactNode` / `children`                         |
| `svelte/store` writable                   | internal observable + `useSyncExternalStore`                  |
| `<svelte:window on:keydown>`              | `useEffect` + `window.addEventListener`                       |
| `transition:fade` / `transition:slide`    | CSS transitions (no animation library)                        |
| `lucide-svelte/icons/zoom-in`             | `import { ZoomIn } from 'lucide-react'`                       |
| `{ ...DEFAULTS, ...labels }`              | the same, inside `useMemo`                                    |

Four differences are load-bearing — a naive port gets them wrong:

1. **Document binding cannot be identity-based.** `SldDocument` and `CompositeDocument`
   mutate **in place**; `subscribe` never yields a new object. Svelte's `set(doc)` with the
   same reference still notifies, React's `Object.is` check does not. React therefore
   subscribes to a **monotonic version counter** (`useSldDocument`) and derives layout with
   `useMemo(..., [doc, version])`.
2. **`CommandStack.subscribe` invokes its callback immediately** on subscribe — unlike
   document `subscribe`, which does not. Any binding must tolerate that.
3. **Wheel must be non-passive.** The canvas calls `preventDefault()` on wheel, which
   React's synthetic `onWheel` cannot do reliably; attach it with
   `addEventListener('wheel', handler, { passive: false })`.
4. **Two-way bound props become controlled pairs.** `SldToolbar.editMode` and
   `CompositeExplorer.focusedId` are mutated inside the Svelte components; React exposes
   `editMode` + `onEditModeChange` and `focusedId` + `onFocusChange`.

### One intentional styling divergence

`@sld-kit/svelte` targets Tailwind v3 / shadcn-svelte, whose tokens are **HSL triplets**,
so it writes `hsl(var(--sld-pos) / 0.15)`. `@sld-kit/react` targets Tailwind v4 / shadcn,
whose tokens are **full colors** (oklch). The React adapter therefore:

- treats `--sld-pos` and `--sld-pos-<type>` as complete CSS colors — `var(--sld-pos)`, not
  `hsl(var(--sld-pos))`;
- applies alpha with the SVG `fill-opacity` / `stroke-opacity` presentation attributes
  rather than baking it into the color function, which keeps it color-space agnostic.

The class-map contract is otherwise unchanged: `positionTokens` maps a type to a class, and
that class sets `--sld-pos`. Consumers port their token stylesheet by swapping triplets for
whole colors; nothing else changes.
