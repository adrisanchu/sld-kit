# @sld-kit/svelte

Svelte 4 components for single-line (electrical) diagrams, built on
[`@sld-kit/core`](../core). A headless pan/zoom **canvas**, the **element
views** that paint the core's computed geometry, and the event-dispatching
editor **chrome** (toolbar, flyouts, popovers, lane chip) — plus the composite
("diagram of diagrams") canvas primitives.

The components are deliberately **headless and unopinionated**:

- **No dialogs, no persistence, no routing.** Components dispatch semantic
  events (`select`, `editlabel`, `settool`, `settype`, `matrix`, `import`,
  `delete`, …); the host app decides what to do — open its own dialogs, persist
  to a store, etc.
- **No bundled UI kit.** Only `lucide-svelte` icons
- **Injectable strings.** Every visible string ships an English default and is
  overridable through a component's `labels` prop, so apps localize without
  forking.
- **Injectable theming.** Colors are supplied by the consumer's CSS. Components
  emit a class per position type (the `tokens` map, default `sld-pos-*`) and
  reference CSS custom properties (`--sld-pos`, `--primary`, `--muted-foreground`,
  …). The consumer's stylesheet (e.g. Tailwind + a few `.sld-pos-*` classes that
  set `--sld-pos`) provides the actual values, so dark mode and re-theming are
  entirely app-side.

## Install

```sh
npm install @sld-kit/svelte @sld-kit/core lucide-svelte svelte
```

`@sld-kit/core`, `lucide-svelte` and `svelte` are peer dependencies.

## Quickstart

```svelte
<script lang="ts">
  import { SldDocument, LayoutEngine } from '@sld-kit/core';
  import { SldCanvas } from '@sld-kit/svelte';

  export let doc: SldDocument;
  const engine = new LayoutEngine();
  $: layout = engine.layout(doc);
</script>

<SldCanvas
  {doc}
  {layout}
  on:select={(e) => console.log('selected', e.detail.id)}
  on:editlabel={(e) => openMyEditDialog(e.detail.id)}
/>
```

Wiring the full editing loop (command stack, drag-to-move, ghost preview,
toolbar, dialogs) is the host app's job — see `SldEditor.svelte` in the
[dpe-app](https://github.com/adrisanchu/dpe-app) reference consumer for a
complete example.

## Exporting what you see (`exportSvg`)

Both canvases (`SldCanvas`, `CompositeCanvas`) expose
`exportSvg(options?): Promise<string>` through `bind:this`. It returns a standalone SVG that looks
exactly like the canvas: every element's **computed** style (type and voltage
classes, CSS variables, `currentColor`, your own CSS rules, the app font) is
written out as plain presentation attributes. That covers the current view too:
box or detail, expanded children, hidden labels, colours.

```svelte
<script lang="ts">
  import { CompositeCanvas, downloadText } from '@sld-kit/svelte';

  let canvas: CompositeCanvas;

  /** Export in the light scheme, whatever the page shows. */
  function lightScheme() {
    const root = document.documentElement;
    if (!root.classList.contains('dark')) return undefined;
    root.classList.remove('dark');
    return () => root.classList.add('dark');
  }

  async function exportSvg() {
    const svg = await canvas.exportSvg({ beforeSnapshot: lightScheme });
    downloadText('grid.svg', svg, 'image/svg+xml');
  }
</script>

<CompositeCanvas bind:this={canvas} {layout} />
```

- **The clean view.** For the snapshot, the canvas draws nothing as selected,
  hovered or dragged, and zoom-grown texts (`textScreenSize`,
  `lineNameScreenSize`) at their layout size. Chrome is left out: halos,
  selection frames, handles, and the shipped overlays (`GhostPreview`,
  `GridOverlay`, `LaneOverlay`).
- **Your own overlays.** Mark anything you draw inside the canvas that isn't
  diagram content with `data-sld-chrome` (`CHROME_ATTR`), and the export skips
  it and everything inside it. Overlays without it (e.g. flow labels) are
  exported.
- **`beforeSnapshot`.** Called once the canvas shows the clean view: put the
  page in the colour scheme the file should use and return how to undo it
  (with mode-watcher, also reset the inline `color-scheme` it sets). The canvas
  re-renders with `await tick()`, a microtask, so the user never sees the
  switch; call `exportSvg` from an event handler without awaiting anything
  slower first.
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

```svelte
<script>
  import { SldCanvas } from '@sld-kit/svelte';

  // type → CSS class. The default is the same map shown here.
  const tokens = {
    line: 'sld-pos-line',
    transformer: 'sld-pos-transformer',
    central: 'sld-pos-central',
    renewable: 'sld-pos-renewable',
    reserve: 'sld-pos-reserve'
  };
</script>

<SldCanvas {doc} {layout} {tokens} />
```

```css
/* app stylesheet — each class sets the --sld-pos property the views read */
.sld-pos-line {
  --sld-pos: 217 91% 60%;
}
/* … one per type; --sld-pos-<type> vars drive the toolbar swatches … */
```

## Styling the chrome

The interaction chrome is headless: the adapter owns the geometry, state and
events, and your stylesheet owns the look. With no extra props or CSS it renders
exactly the default look; every hook below is opt-in.

### Composite frame (`CompositeCanvas` → `SelectionFrame`)

One frame serves both selection and hover, so the two never stack.

| Prop / event       | Effect                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hoverFrame`       | Also frame the child under the pointer (`data-state="hover"`, faded, no rotate handle). Default `false`.                                                   |
| `hoveredChild`     | Controlled hover `{ id, section? } \| null`: draw this instead of the pointer (e.g. highlight a box from a list).                                          |
| `selectionCorners` | `'dots'` (default), `'brackets'` or `'none'`.                                                                                                              |
| `on:childhover`    | The child (and section box, in a split box view, React only) under the pointer, or `null`. Cleared while a button is held, while panning and in draw mode. |

| Part (class)            | What it is                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `sld-selection`         | Root `<g>`. Carries the child's `childColorClass`, so CSS can tint by `--sld-pos`. |
| `sld-selection-body`    | The child's own corners, **unpainted** — a hook for a wash or a ping.              |
| `sld-selection-outline` | The dashed outline (`padding` outside the child, rounded by `radius`).             |
| `sld-selection-corner`  | Corner dots or brackets.                                                           |
| `sld-selection-rotate`  | Rotation handle + stem (selected frames only).                                     |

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

### Line names (`CompositeCanvas`)

A named line (`CompositeLine.name`) is drawn by `CompositeCanvas` at the
placement the core layout resolved, above the children, always on and
pointer-transparent. See core's
[Line names](../../design/composite-internals.md#line-names) for the placement rules.

| Hook                                 | Effect                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sld-line-name`                      | Class on each name `<text>` (default `fill-foreground`), for restyling.                                                                                                                                                                                                                                                                                                                             |
| `lineNameScreenSize={{ minPx: 11 }}` | Opt-in zoom-aware names: zoomed out, each name grows to at least `minPx` on screen, but never past 90% of its line. Zoomed in, it keeps its layout size. Default `null` (layout size always).                                                                                                                                                                                                       |
| `textScreenSize={{ minPx: 11 }}`     | Opt-in zoom-aware texts: zoomed out, every line text (rating rows and line names) grows to at least `minPx` on screen, up to one ceiling for every kind (`maxSize`, default 20 world units, so grown texts read as one size), and only as far as it can before touching its neighbours (core `textGrowthCaps`); a name also stays within its line. Supersedes `lineNameScreenSize`. Default `null`. |

`CompositeToolbar`'s `lineSelected` prop enables its name button (`editlabel`)
for a selected line or auto-link too; its tooltip then comes from the optional
`editLineName` label (default "Line name"). Telling the two cases apart and
opening the right dialog is the consumer's job.

### Editor elements (`SldCanvas` → element views)

| Prop / event      | Effect                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `hoverHalo`       | Also draw the halo around the bus bar / position under the pointer. Default `false`.      |
| `haloCorners`     | `'brackets'` adds corner brackets to the halos; `'none'` (default).                       |
| `busBarHitSlop`   | Widen each bar's hit area by N px (bars are thin). Default 0.                             |
| `on:elementhover` | `{ id, kind } \| null` for the element under the pointer; cleared while a button is held. |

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
  --sld-selection-stroke: hsl(var(--sld-pos));
}
.sld-selection[data-state='hover'] {
  opacity: 1;
}
.sld-selection[data-state='hover'] .sld-selection-outline {
  animation: march 0.9s linear infinite;
}
.sld-selection-body {
  fill: hsl(var(--sld-pos));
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
overrides.

Custom properties cross Svelte's style scoping, so a plain global stylesheet
can set them. Remember `--sld-pos` is an HSL triplet here, so tint with
`hsl(var(--sld-pos))`.

## Search (`CompositeSearch`, `SearchPanel`, `LocateBeacon`)

A search button with a pop-up right above it: type to find a child (core
`searchChildren`: name or id by default), ↑ / ↓ / Enter to pick, Esc or a click
outside to close, `/` to open. Picking only dispatches `pick` (`searchpick` on
the toolbar): what happens next is the app's call.

```svelte
<CompositeCanvas bind:this={canvas} {layout}>
  {#if beacon}
    {#key beacon.key}
      <LocateBeacon bounds={beacon.bounds} on:done={() => (beacon = null)} />
    {/key}
  {/if}
</CompositeCanvas>

<CompositeToolbar
  search={{ layout }}
  on:searchpick={(e) => {
    canvas.flyTo(e.detail.bounds, { durationMs: 450, padding: 1 });
    beacon = { key: Date.now(), bounds: e.detail.bounds };
  }}
/>
```

Override as much as you need: `fields` / `search` (what matches), the
`search-panel` slot on the toolbar or the `panel` slot on `CompositeSearch`
(what the pop-up shows; given `close`), `external: true` (the button only
dispatches `searchopen` / `open`, for your own UI), or `SearchPanel` on its own
(e.g. in a side sheet). `hiddenIds` flags hits a filter hides. `CompositeExplorer`
has `focus(id)` to fly into a hit.

## Layer filter (`CompositeFilter`, `FilterPanel`)

A filter button with a count badge and a pop-up right above it: a checkbox per
value of each facet, with how many children it would show, a per-facet "Clear"
and "Clear all". It stays open while you tick. The selection is yours
(`value` + `filterchange`), and so is hiding: hand the canvas the filtered
layout, and the view, hit-testing and `exportSvg` all follow.

```svelte
<script lang="ts">
  const FACETS = [
    ...DEFAULT_COMPOSITE_FACETS,
    { key: 'community', label: 'Community', value: (c) => c.instance.resolved?.meta.data?.community }
  ];
  let filter: FilterSelection = {};
  $: shown = filterLayout(layout, visibleChildIds(layout.children, FACETS, filter));
</script>

<CompositeCanvas layout={shown} />
<CompositeToolbar filter={{ layout, facets: FACETS, value: filter }} on:filterchange={(e) => (filter = e.detail)} />
```

Hidden children stay where they are (no re-layout), and nothing is saved. Give
the filter (and search) the **unfiltered** `layout`. Override as much as you
need: `facets` / `valueLabel`, the `filter-panel` slot on the toolbar or the
`panel` slot on `CompositeFilter` (given `close`), `external: true` (the button
only dispatches `filteropen` / `open`), or `FilterPanel` on its own (e.g. in a
`Sheet`).

## Localization (labels)

Every chrome component takes a partial `labels` prop merged over English
defaults:

```svelte
<SldToolbar
  {tool}
  positionType="line"
  labels={{ undo: 'Deshacer (Ctrl+Z)', addPosition: 'Añadir posición (P)' }}
  on:settype={(e) => (positionType = e.detail)}
/>
```

Exported default label maps (`DEFAULT_TOOLBAR_LABELS`,
`DEFAULT_EXTERNAL_ASSET_LABELS`, …) and their interfaces
(`SldToolbarLabels`, …) are available for building a fully-typed localized set.

## Exports

Components: `SldCanvas`, `PositionView`, `BusBarView`, `ConnectionView`,
`GhostPreview`, `GridOverlay`, `LaneOverlay`, `SldToolbar`,
`PositionTypeFlyout`, `MatrixCreatorFlyout`, `ExportFlyout`,
`ExternalAssetPopover`, `LaneActionChip`, `AssetLegend`, `CompositeCanvas`,
`CompositeToolbar`, `CompositeSearch`, `SearchPanel`, `LocateBeacon`, `CompositeFilter`, `FilterPanel`,
`ChildDiagramView`, `SelectionFrame`.

Utilities: `createPanZoom`, `createDocStore`, `downloadText`, `slugify`,
`snapshotSvg` (+ `CHROME_ATTR`; see [Exporting what you see](#exporting-what-you-see-exportsvg)).

Labels/tokens: `DEFAULT_POSITION_TOKENS` and the `DEFAULT_*_LABELS` maps, plus
their TypeScript interfaces.

Styling types: `SldViewStyle` (+ `DEFAULT_VIEW_STYLE`, `resolveViewStyle`),
`ChildHover`, `FrameCorners`, `ElementHover` — see
[Styling the chrome](#styling-the-chrome).

## License

MIT
