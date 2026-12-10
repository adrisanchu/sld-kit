# @sld-kit/react

React components for single-line (electrical) diagrams, built on
[`@sld-kit/core`](../core). A headless pan/zoom **canvas**, the **element
views** that paint the core's computed geometry, and the event-dispatching
editor **chrome** — the React sibling of [`@sld-kit/svelte`](../svelte).

The components are deliberately **headless and unopinionated**:

- **No dialogs, no persistence, no routing.** Components emit semantic
  callbacks (`onSelect`, `onEditLabel`, `onCanvasDown`, …); the host app decides
  what to do — open its own dialogs, persist to a store, etc.
- **No bundled UI kit.** Zero runtime dependencies; only `lucide-react` icons.
- **Injectable strings.** Every visible string ships an English default and is
  overridable through a component's `labels` prop, so apps localize without
  forking.
- **Injectable theming.** Colors are supplied by the consumer's CSS. Components
  emit a class per position type (the `tokens` map, default `sld-pos-*`) and
  reference CSS custom properties (`--sld-pos`, `--primary`, `--muted-foreground`,
  …). The consumer's stylesheet provides the actual values, so dark mode and
  re-theming are entirely app-side.

> **Port status:** at full parity with `@sld-kit/svelte`: canvas and element
> views, editor chrome (toolbar, flyouts, popovers, lane chip), composite
> ("diagram of diagrams") primitives and flow overlays. It also ships the
> grid-level **box view** (`boxMode`, line kinds, `SymbolGlyph`, orthogonal
> routing, port-direction override), which the Svelte adapter doesn't have yet.
> See the [component parity table](../README.md#component-status).

## Install

```sh
npm install @sld-kit/react @sld-kit/core lucide-react react react-dom
```

`@sld-kit/core`, `lucide-react`, `react` and `react-dom` are peer dependencies.
React 18 is the floor (the document binding uses `useSyncExternalStore`). The
bundle carries a `"use client"` directive, so it drops into a Next.js App
Router tree without per-import wrapping.

## Quickstart

```tsx
import { useMemo, useState } from 'react';
import { LayoutEngine } from '@sld-kit/core';
import { SldCanvas, useSldDocument } from '@sld-kit/react';

export function Diagram({ doc }) {
  // The document mutates in place, so a version counter — not its identity —
  // is what tells React to re-derive.
  const version = useSldDocument(doc);
  const engine = useMemo(() => new LayoutEngine(), []);
  const layout = useMemo(() => engine.layout(doc), [engine, doc, version]);
  const [selectedIds, setSelectedIds] = useState(new Set<string>());

  return (
    <SldCanvas
      doc={doc}
      layout={layout}
      version={version}
      selectedIds={selectedIds}
      onSelect={({ id }) => setSelectedIds(new Set([id]))}
      onClearSelection={() => setSelectedIds(new Set())}
      onEditLabel={({ id }) => openMyEditDialog(id)}
    />
  );
}
```

Wiring the full editing loop (command stack, drag-to-move, ghost preview,
toolbar, dialogs) is the host app's job — see [`examples/react`](../../examples/react)
for a runnable editor.

### Reacting to document changes

`useSldDocument(doc)` returns a monotonic version number. This is the one place
the React adapter cannot mirror the Svelte one: `SldDocument` mutates in place,
so `Object.is` on the document never reports a change. Always pass `version`
into the dependency arrays that read the document — including `SldCanvas`'s
`version` prop.

`useCommandStack(stack)` returns `{ canUndo, canRedo }` for wiring undo/redo
buttons.

## Imperative canvas API

`SldCanvas` forwards a ref exposing `clientToSvg`, `svgToClient`, `zoomToFit`,
`zoomIn`, `zoomOut`, `getViewBox`, `getSvgElement` and `exportSvg` (see
[Exporting what you see](#exporting-what-you-see-exportsvg)):

```tsx
const canvasRef = useRef<SldCanvasHandle>(null);
<SldCanvas ref={canvasRef} … />
<button onClick={() => canvasRef.current?.zoomToFit()}>Fit</button>
```

## Overlays

`SldCanvas` takes two overlay slots: `background` renders under the elements
(grid slots, lane chrome) and `children` above them (drag ghost, rubber band).

```tsx
<SldCanvas
  doc={doc}
  layout={layout}
  version={version}
  background={<LaneOverlay layout={layout} onSelectLane={setLane} />}
>
  <GridOverlay layout={layout} highlight={ghost} />
  {ghost && <GhostPreview rect={layout.cellRect(ghost.cell)} valid={ghost.valid} />}
</SldCanvas>
```

## Exporting what you see (`exportSvg`)

Both canvas handles (`SldCanvas`, `CompositeCanvas`) have
`exportSvg(options?): Promise<string>`. It returns a standalone SVG that looks
exactly like the canvas: every element's **computed** style (type and voltage
classes, CSS variables, `currentColor`, your own CSS rules, the app font) is
written out as plain presentation attributes. That covers the current view too:
box or detail, expanded children, hidden labels, colours.

```tsx
const canvasRef = useRef<CompositeCanvasHandle>(null);

/** Export in the light scheme, whatever the page shows. */
function lightScheme() {
  const root = document.documentElement;
  if (!root.classList.contains('dark')) return undefined;
  root.classList.remove('dark');
  return () => root.classList.add('dark');
}

async function exportSvg() {
  const svg = await canvasRef.current?.exportSvg({ beforeSnapshot: lightScheme });
  if (svg) downloadText('grid.svg', svg, 'image/svg+xml');
}
```

- **The clean view.** For the snapshot, the canvas draws nothing as selected,
  hovered or dragged, and zoom-grown texts (`textScreenSize`,
  `lineNameScreenSize`) at their layout size. Chrome is left out: halos,
  selection frames, handles, `childDecor`, and the shipped overlays
  (`GhostPreview`, `GridOverlay`, `LaneOverlay`).
- **Your own overlays.** Mark anything you draw inside the canvas that isn't
  diagram content with `data-sld-chrome` (`CHROME_ATTR`), and the export skips
  it and everything inside it. Overlays without it (e.g. flow labels) are
  exported.
- **`beforeSnapshot`.** Called once the canvas shows the clean view: put the
  page in the colour scheme the file should use and return how to undo it. It
  all happens in one task (`flushSync`), so the user never sees the switch.
  Call `exportSvg` from an event handler.
- **Office-safe.** Like the core exporters: no `<style>`, classes, `style`
  attributes, CSS variables or `currentColor`, no `<marker>`, `<use>` or
  `<foreignObject>`. Colours become `#rrggbb` (including `oklch()` tokens),
  alpha goes into `fill-opacity` / `stroke-opacity`, and the root has explicit
  pixel `width` / `height`. The file frames the whole drawing, not the viewport.
- `padding` (default 20) and `background` (default: the colour behind the
  canvas; `false` for none) tune the frame. `snapshotSvg(svgElement, options)`
  is the walker on its own, for any live `<svg>`.

The core `SvgExporter` / `CompositeSvgExporter` stay the headless path (Node,
CLI, server): theme-driven and byte-stable, but they can't see your CSS.

## Theming (tokens)

The library emits a class per position type; your stylesheet gives it a color
by setting `--sld-pos`.

```css
:root {
  --sld-pos-line: hsl(217 91% 60%);
  --sld-pos-transformer: hsl(38 92% 50%);
}
.sld-pos-line {
  --sld-pos: var(--sld-pos-line);
}
.sld-pos-transformer {
  --sld-pos: var(--sld-pos-transformer);
}
```

Override the map with the `tokens` prop, or force one color for a whole
diagram (e.g. a voltage bucket) with `colorClass`.

> **`--sld-pos` holds a complete CSS color here**, not the HSL triplet
> `@sld-kit/svelte` expects. That adapter targets Tailwind v3 / shadcn-svelte,
> this one targets Tailwind v4 / shadcn, whose tokens are whole colors. Alpha is
> applied with the SVG `fill-opacity` / `stroke-opacity` attributes, which keeps
> it color-space agnostic. See
> [the divergence note](../README.md#one-intentional-styling-divergence).

### Tailwind purge

The package emits Tailwind utility classes but ships no Tailwind config. Your
app **must** scan the built package or the diagram loses its colors:

```css
/* Tailwind v4 */
@source "../node_modules/@sld-kit/react/dist";
```

```js
// Tailwind v3
content: ['./src/**/*.{ts,tsx}', './node_modules/@sld-kit/react/dist/**/*.js'];
```

## Styling the chrome

The interaction chrome is headless: the adapter owns the geometry, state and
events, and your stylesheet owns the look. With no extra props or CSS it renders
exactly the default look; every hook below is opt-in.

### Composite frame (`CompositeCanvas` → `SelectionFrame`)

One frame serves both selection and hover, so the two never stack.

| Prop               | Effect                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `hoverFrame`       | Also frame the child under the pointer (`data-state="hover"`, faded, no rotate handle). Default `false`.                                       |
| `hoveredChild`     | Controlled hover `{ id, section? } \| null`: draw this instead of the pointer (e.g. highlight a box from a list).                              |
| `selectionCorners` | `'dots'` (default), `'brackets'` or `'none'`.                                                                                                  |
| `onChildHover`     | The child (and section box, in a split box view) under the pointer, or `null`. Cleared while a button is held, while panning and in draw mode. |

| Part (class)            | What it is                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `sld-selection`         | Root `<g>`. Carries the child's `childColorClass`, so CSS can tint by `--sld-pos`. |
| `sld-selection-body`    | The child's own corners, **unpainted** — a hook for a wash or a ping.              |
| `sld-selection-outline` | The dashed outline (`padding` outside the child, rounded by `radius`).             |
| `sld-selection-corner`  | Corner dots or brackets.                                                           |
| `sld-selection-rotate`  | Rotation handle + stem (the primary selected frame only).                          |

| Attribute (on the root) | Values                                                                        |
| ----------------------- | ----------------------------------------------------------------------------- |
| `data-state`            | `selected` \| `hover` (frames are keyed by state, so entry animations replay) |
| `data-hover`            | `"true"` when the selected child is also under the pointer                    |
| `data-section`          | the hovered section box's key (split box view)                                |
| `data-corners`          | `brackets` \| `none` (absent for the default dots)                            |

CSS variables: `--sld-selection-stroke` (colour, default the `text-primary`
`currentColor`), `--sld-selection-width`, `--sld-selection-dash`. Numbers:
`style.composite.selection` — `strokeWidth`, `dashArray`, `padding`, `radius`,
`bodyRadius`, `cornerRadius` (dots), `cornerArm` (selected brackets),
`hoverCornerArm`, `rotateHandleOffset`, `rotateHandleRadius`.

### Search (`CompositeSearch`, `SearchPanel`, `LocateBeacon`)

A search button with a pop-up right above it: type to find a child (core
`searchChildren`: name or id by default), ↑ / ↓ / Enter to pick, Esc or a click
outside to close, `/` to open. Picking only calls `onPick`: what happens next is
the app's call.

```tsx
const [beacon, setBeacon] = useState<{ key: number; bounds: Rect } | null>(null);

<CompositeCanvas ref={canvasRef} layout={layout}>
  {beacon && <LocateBeacon key={beacon.key} bounds={beacon.bounds} onDone={() => setBeacon(null)} />}
</CompositeCanvas>

<CompositeToolbar
  search={{
    layout,
    onPick: (hit) => {
      canvasRef.current?.flyTo(hit.bounds, { durationMs: 450, padding: 1 });
      setBeacon({ key: Date.now(), bounds: hit.bounds });
    }
  }}
/>
```

Override as much as you need:

| Step                  | How                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------- |
| What matches          | `fields={(c) => [c.name, myData(c)?.community]}`, or `search={(q, layout) => hits}` for your own matching. |
| What the pop-up shows | `renderPanel={({ close }) => …}` replaces `SearchPanel` inside the pop-up.                                 |
| The whole UI          | `onOpen={() => openMySheet()}`: the button only reports the press (`active` highlights it).                |
| Anywhere else         | `<SearchPanel layout={layout} onPick={…} />` on its own, e.g. in a side sheet.                             |

`hiddenIds` flags hits a filter hides (search the unfiltered layout). Strings:
`labels` over `DEFAULT_COMPOSITE_SEARCH_LABELS`. `CompositeSearch` also drops
into any toolbar of your own; `CompositeExplorer`'s handle has `focus(id)` to fly
into a hit. `LocateBeacon` is chrome (`data-sld-chrome`), styleable through
`.sld-beacon`, `.sld-beacon-ring`, `.sld-beacon-frame`.

### Layer filter (`CompositeFilter`, `FilterPanel`)

A filter button with a count badge and a pop-up right above it: a checkbox per
value of each facet, with how many children it would show, a per-facet
"Clear" and "Clear all". It stays open while you tick. The selection is yours
(controlled `value` + `onChange`), and so is hiding: pass the filtered layout to
the canvas, and the view, hit-testing and `exportSvg` all follow.

```tsx
const FACETS: CompositeFacet[] = [
  ...DEFAULT_COMPOSITE_FACETS, // voltage, substation
  { key: 'community', label: 'Community', value: (c) => (c.instance.resolved?.meta.data as MyMeta)?.community }
];
const [filter, setFilter] = useState<FilterSelection>({});
const visible = useMemo(() => visibleChildIds(layout.children, FACETS, filter), [layout, filter]);
const shown = useMemo(() => filterLayout(layout, visible), [layout, visible]);

<CompositeCanvas layout={shown} … />
<CompositeToolbar filter={{ layout, facets: FACETS, value: filter, onChange: setFilter }} />
```

Hidden children stay where they are (no re-layout), and nothing is saved. Give
the filter (and search) the **unfiltered** `layout`, so counts cover every child.

| Step                  | How                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| What's filtered by    | `facets` (default `DEFAULT_COMPOSITE_FACETS`), `valueLabel={(key, v) => …}` for display names. |
| What the pop-up shows | `renderPanel={({ close }) => …}` replaces `FilterPanel` inside the pop-up.                     |
| The whole UI          | `onOpen={() => openMySheet()}`: the button only reports the press; the badge still counts.     |
| Anywhere else         | `<FilterPanel layout={layout} value={filter} onChange={setFilter} />` on its own.              |

Strings: `labels` over `DEFAULT_COMPOSITE_FILTER_LABELS`. Hooks: `.sld-filter`
(panel), `.sld-filter-badge`.

### Multi-select (`CompositeCanvas`)

The app owns the selection; the canvas draws it and reports a marquee.

| Prop          | Effect                                                                                                                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selectedIds` | Every child here gets a selection frame. `selectedId`, when set, stays the **primary**: the only frame with the rotation handle, and (box view) the only one with feeder handles, while nothing else is selected. |
| `marquee`     | Opt-in rubber band: **Shift+drag on the empty background** (a plain drag still pans). The children it covers show hover frames while it's drawn. Esc cancels; a Shift+click without a drag does nothing.          |
| `onMarquee`   | `({ rect, ids, event })` on release: the world rect, the children it covers in z-order (core `childrenInRect`), and the pointer event for its modifiers. Add or replace: the app decides.                         |

```tsx
const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
const toggle = (s: ReadonlySet<string>, id: string) =>
  s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id]);

<CompositeCanvas
  layout={layout}
  selectedIds={ids}
  marquee
  onMarquee={({ ids: hit }) => setIds((s) => new Set([...s, ...hit]))}
  onChildDown={({ id, event }) => setIds((s) => (event.shiftKey ? toggle(s, id) : new Set([id])))}
  onClearSelection={() => setIds(new Set())}
/>;
```

Moving, deleting and locking a group are app commands (core
`removeChildrenCommand`, `SetChildrenLockedCommand`, a `BatchCommand` of
`TransformChildCommand`s); `examples/react-box` wires them all. The band is a
`rect.sld-marquee` (`fill-primary/10`, dashed `stroke-primary`), marked
`data-sld-chrome` so the export never sees it. `SelectionFrame` takes
`rotateHandle={false}` to draw a selected frame without the handle. React only
for now; Svelte parity is tracked in #54.

### Line names (`CompositeCanvas`)

A named line (`CompositeLine.name`) is drawn by `CompositeCanvas` at the
placement the core layout resolved, above the children, always on and
pointer-transparent. See core's
[Line names](../../design/composite-internals.md#line-names) for the placement rules.

| Hook                                 | Effect                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sld-line-name`                      | Class on each name `<text>` (default `fill-foreground`), for restyling.                                                                                                                                                                                                                                                                                                                                                 |
| `lineNameScreenSize={{ minPx: 11 }}` | Opt-in zoom-aware names: zoomed out, each name grows to at least `minPx` on screen, but never past 90% of its line. Zoomed in, it keeps its layout size. Default `null` (layout size always).                                                                                                                                                                                                                           |
| `textScreenSize={{ minPx: 11 }}`     | Opt-in zoom-aware texts: zoomed out, every line text (rating rows, line names and hanging-tie labels) grows to at least `minPx` on screen, up to one ceiling for every kind (`maxSize`, default 20 world units, so grown texts read as one size), and only as far as it can before touching its neighbours (core `textGrowthCaps`); a name also stays within its line. Supersedes `lineNameScreenSize`. Default `null`. |

`CompositeToolbar`'s `lineSelected` prop enables its name button (`onEditLabel`)
for a selected line or auto-link too; its tooltip then comes from the optional
`editLineName` label (default "Line name"). Telling the two cases apart and
opening the right dialog is the consumer's job.

### Editor elements (`SldCanvas` → element views)

| Prop             | Effect                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `hoverHalo`      | Also draw the halo around the bus bar / position under the pointer. Default `false`.      |
| `haloCorners`    | `'brackets'` adds corner brackets to the halos; `'none'` (default).                       |
| `busBarHitSlop`  | Widen each bar's hit area by N px (bars are thin). Default 0.                             |
| `onElementHover` | `{ id, kind } \| null` for the element under the pointer; cleared while a button is held. |

Roots: `sld-busbar`, `sld-position`, `sld-connection`, each with
`data-hover="true"` / `data-selected="true"` when set. Halo parts: `sld-halo`
(group, `data-state`), `sld-halo-body` (the element's rect, unpainted),
`sld-halo-outline`, `sld-halo-corner`. CSS variables `--sld-halo-stroke`,
`--sld-halo-width`, `--sld-halo-dash`; numbers in `style.selection` (`padding`,
`strokeWidth`, `dashArray`, `cornerArm`, `hoverCornerArm`). Halo rects take `rx`
from CSS (`.sld-halo-outline { rx: 6px }`). Connections have no halo — their
selection is the heavier stroke.

### Recipe

```css
/* Tinted hover frame with marching ants and a faint wash; hide the rotate handle. */
.sld-selection {
  --sld-selection-stroke: var(--sld-pos);
}
.sld-selection[data-state='hover'] {
  opacity: 1;
}
.sld-selection[data-state='hover'] .sld-selection-outline {
  animation: march 0.9s linear infinite;
}
.sld-selection-body {
  fill: var(--sld-pos);
  fill-opacity: 0.08;
}
.sld-selection-rotate {
  display: none;
}
@keyframes march {
  to {
    stroke-dashoffset: -24;
  }
}
```

To hide the frame entirely: `.sld-selection { display: none }`. Paint set
inline (the outline's stroke, width and dash) is reachable only through the CSS
variables; everything else is a presentation attribute that any CSS rule
overrides. The box-view example's [`app.css`](../../examples/react-box/src/app.css) builds a full game-style "target lock" on these hooks.

## Numbers vs. colors

`SldViewStyle` owns every stroke width, opacity, dash pattern and handle
radius; CSS owns every color. Pass a partial through `resolveViewStyle({...})`
to a canvas's `style` prop.

`FormatResolver` is the per-element styling seam — pass the same function to the
exporter's `theme.resolveElementFormat` so the live canvas and the SVG export
agree.

## License

MIT © Adrian Sanchez R
