<script lang="ts">
  import { onMount, createEventDispatcher, tick } from 'svelte';
  import {
    LEADER_DOT_RADIUS,
    LEADER_OPACITY,
    LEADER_STROKE_WIDTH,
    SLD_LAYOUT,
    TOWER_STROKE_WIDTH,
    linkFormat,
    linkNodeDots,
    connectionPath,
    lineFormat,
    lineNameLayout,
    readableLineNameSize,
    readableTexts,
    sectionWorldCorners,
    textGrowthCaps,
    type CompositeLayout,
    type ChildLayout,
    type CompositeLineLayout,
    type ExternalConnectionTip,
    type Point,
    type TextLeader,
    type TowerLayout
  } from '@sld-kit/core';
  import { createPanZoom, type ContentBounds } from '../panzoom';
  import { DEFAULT_POSITION_TOKENS, DEFAULT_CHILD_NOT_FOUND, type PositionTokens } from '../labels';
  import type { FormatResolver } from '../format';
  import { DEFAULT_VIEW_STYLE, type SldViewStyle } from '../style';
  import ChildDiagramView from './ChildDiagramView.svelte';
  import SelectionFrame from './SelectionFrame.svelte';
  import { frameSpecs, hoverKey, type ChildHover, type FrameCorners } from './frameGeometry';
  import { captureCanvasAsync, type ExportSvgOptions } from '../snapshot';

  /**
   * SVG host of the composite. A sibling of `SldCanvas`, sharing only the
   * pan/zoom mechanics (via `createPanZoom`). Renders the inter-diagram links
   * beneath the children, each child as a rigid transformed group, and the
   * rotation/selection chrome for the active child on top.
   */
  export let layout: CompositeLayout;
  export let selectedId: string | null = null;
  /** Currently selected manual line (shows its draggable bend handles). */
  export let selectedLineId: string | null = null;
  /**
   * Currently selected auto-link, by connection id (see `linkdown`): drawn
   * solid and heavier, like a selected line. Screen only, never exported.
   */
  export let selectedLinkId: string | null = null;
  /** Currently selected transmission tower, by id (see `towerdown`): a halo rings it. Screen only. */
  export let selectedTowerId: string | null = null;
  /**
   * Draw a frame around the child under the pointer: the same `SelectionFrame`
   * with `data-state="hover"` (no rotation handle). Over the selected child it
   * never stacks a second frame; the selected one gets `data-hover="true"`.
   * Default `false` (hover is still reported through `childhover`).
   */
  export let hoverFrame: boolean = false;
  /**
   * Controlled hover: when given (including `null`), it is drawn instead of the
   * canvas's own pointer tracking — e.g. to highlight a child from a list.
   * `childhover` keeps reporting the pointer either way.
   */
  export let hoveredChild: ChildHover | null | undefined = undefined;
  /**
   * Corner treatment of the selection / hover frames: `dots` (default),
   * `brackets` (L-shaped, `style.composite.selection.cornerArm` long) or `none`.
   */
  export let selectionCorners: FrameCorners = 'dots';
  export let interactive: boolean = true;
  /**
   * Explore mode: children's transforms are read-only, but a click flies into a
   * child (`childfocus`) and the `focusedId` child's operable internals emit
   * `elementactivate`. Editing chrome (selection/rotation/draw) is inert here.
   */
  export let explore: boolean = false;
  /** In explore mode, the child currently flown into (its internals are live). */
  export let focusedId: string | null = null;
  /**
   * Draw mode: clicking the canvas emits `canvaspoint` (snapped to the nearest
   * connection dot when close) instead of clearing the selection. The consumer
   * accumulates the points and commits a line; a double-click emits `drawcommit`.
   */
  export let drawMode: boolean = false;
  /** Connection dots a drawn end can snap to (from `layout.snapTips`). */
  export let snapTargets: ExternalConnectionTip[] = [];
  /** In-progress polyline being drawn, in composite coordinates. */
  export let draftPoints: Point[] = [];
  /** CSS class per position type; the consumer's stylesheet supplies the colors. */
  export let tokens: PositionTokens = DEFAULT_POSITION_TOKENS;
  /**
   * Per-child color class override (e.g. a voltage bucket). Stays agnostic: the
   * consumer decides the class from the child's resolved document.
   */
  export let childColorClass: (child: ChildLayout) => string | null = () => null;
  /**
   * Per-child override for *connection* colour only, so lines can be coloured on
   * a different axis than the boxes/bars (e.g. voltage on the bars, load on the
   * lines via an overlay). `undefined` (default) keeps connections on
   * `childColorClass`, unchanged.
   */
  export let childConnectionColorClass: ((child: ChildLayout) => string | null) | undefined = undefined;
  /**
   * Per-line color class override (e.g. a voltage bucket, set only when both
   * ends share a voltage). Same contract as `childColorClass`: the class must
   * set `--sld-pos`; `null` falls back to the neutral primary stroke.
   */
  export let lineColorClass: (line: CompositeLineLayout) => string | null = () => null;
  /**
   * Commissioning overlay (new vs. existing assets): a single resolver returning
   * a per-element `ElementFormat`, forwarded to every child. It reads element
   * `data`, so one resolver spans all children. `null` (default) = unchanged.
   */
  export let formatResolver: FormatResolver | null = null;
  /**
   * Numeric presentation config for the children and the composite chrome
   * (link/line stroke widths, dash patterns, handle radii). Defaults reproduce
   * today's look; override via `resolveViewStyle({...})`.
   */
  export let style: SldViewStyle = DEFAULT_VIEW_STYLE;
  /** Label-visibility toggles, forwarded to every child. */
  export let showPositionLabels: boolean = true;
  export let showBusBarLabels: boolean = true;
  export let showConnectionLabels: boolean = true;
  /**
   * The always-on child diagram name (issue #17). Independent of the label
   * toggles above; on by default.
   */
  export let showChildNames: boolean = true;
  /**
   * Opt-in zoom-aware line names: when zoomed out, grow each `CompositeLine.name`
   * to at least `minPx` on screen (readable from afar) — but never wider than
   * 90% of its line, so it stays in sync with what it labels; zoomed in it is
   * its layout size, scaling with the drawing (see core `readableLineNameSize`).
   * `null` (default) always draws the layout size. Screen only: the export uses
   * the layout size.
   */
  export let lineNameScreenSize: { minPx: number } | null = null;
  /**
   * Opt-in zoom-aware texts: when zoomed out, grow every line text (rating
   * rows, line names) to at least `minPx` on screen, up to `maxSize` world
   * units (default core `TEXT_GROWTH_MAX_SIZE`, 20: the same ceiling for every
   * kind, so grown texts read as one size), and each only as far as it can
   * before touching its neighbours (core `textGrowthCaps`); a name also stays
   * within its line. Zoomed in, texts keep their layout size. Supersedes
   * `lineNameScreenSize` when both are set. Screen only: the export uses the
   * layout size.
   */
  export let textScreenSize: { minPx: number; maxSize?: number } | null = null;
  /** Fallback text when a child diagram can't be resolved. */
  export let notFoundLabel: string = DEFAULT_CHILD_NOT_FOUND;

  const dispatch = createEventDispatcher<{
    childdown: { id: string; event: PointerEvent };
    /**
     * The child under the pointer changed; `null` when it leaves every child.
     * Cleared while a button is held (drag, pan), while panning and in draw mode.
     */
    childhover: ChildHover | null;
    rotatestart: { event: PointerEvent };
    clearselection: void;
    linkdown: { connectionId: string; event: PointerEvent };
    linedown: { id: string; event: PointerEvent };
    /**
     * A pointer went down on a transmission tower (`layout.towers`). Fires in
     * draw mode too, instead of a canvas point, so a line being drawn can pass it.
     */
    towerdown: { id: string; event: PointerEvent };
    linevertexdown: { id: string; index: number; event: PointerEvent };
    /** Remove an intermediate bend (double-click a vertex handle). */
    linevertexdelete: { id: string; index: number };
    /** Add a bend: `index` is the segment (between vertex `index` and `index+1`). */
    linesegmentdown: { id: string; index: number; point: Point; event: PointerEvent };
    canvaspoint: { point: Point; snap: { instanceId: string; connectionId: string } | null };
    drawcommit: void;
  }>();

  /** Snap distance for drawn ends, in composite (SVG) units. */
  const SNAP_RADIUS = 16;

  let svgEl: SVGSVGElement;
  let suppressNextClick = false;
  // What the last press landed on: a click clears the selection only when it
  // both started and ended on the background. (An item whose press re-routes
  // the drawing moves out from under the pointer, so its click lands on the svg.)
  let pressTarget: EventTarget | null = null;

  $: cs = style.composite;
  $: selectedLine = selectedLineId ? (layout.lines.find((l) => l.line.id === selectedLineId) ?? null) : null;

  function nearestSnap(p: Point): ExternalConnectionTip | null {
    let best: ExternalConnectionTip | null = null;
    let bestDist = SNAP_RADIUS;
    for (const t of snapTargets) {
      const d = Math.hypot(t.point.x - p.x, t.point.y - p.y);
      if (d <= bestDist) {
        bestDist = d;
        best = t;
      }
    }
    return best;
  }

  function handleLinkDown(connectionId: string, e: PointerEvent) {
    if (!interactive) return;
    e.stopPropagation();
    dispatch('linkdown', { connectionId, event: e });
  }

  function handleLineDown(id: string, e: PointerEvent) {
    if (!interactive) return;
    e.stopPropagation();
    dispatch('linedown', { id, event: e });
  }

  function handleTowerDown(id: string, e: PointerEvent) {
    if (!interactive) return;
    e.stopPropagation();
    // A press on a tower starts a drag, never a text selection.
    e.preventDefault();
    // In draw mode the tower stands in for the canvas point: no extra bend.
    suppressNextClick = true;
    dispatch('towerdown', { id, event: e });
  }

  /** Extra radius of a selected tower's halo around its circle (world units). */
  const TOWER_HALO = 5;
  /** Smallest radius of a tower's hit target (world units). */
  const TOWER_HIT_RADIUS = 10;
  function towerHitRadius(t: TowerLayout): number {
    const [p, q] = t.bar;
    return Math.max(TOWER_HIT_RADIUS, t.circle.r + TOWER_HALO, Math.hypot(q.x - p.x, q.y - p.y) / 2);
  }
  // A tower takes its first circuit's colour, like the export.
  $: lineById = new Map(layout.lines.map((ln) => [ln.line.id, ln]));
  function towerClass(t: TowerLayout): string | null {
    const first = t.slots[0] ? lineById.get(t.slots[0].lineId) : undefined;
    return first ? lineColorClass(first) : null;
  }
  $: towers = layout.towers ?? [];
  $: shownTowerId = exporting ? null : selectedTowerId;

  function handleVertexDown(id: string, index: number, e: PointerEvent) {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    // A handle gesture re-renders the chrome; swallow the trailing background
    // click so it can't clear the current line selection.
    suppressNextClick = true;
    dispatch('linevertexdown', { id, index, event: e });
  }

  function handleVertexDblClick(id: string, index: number, e: MouseEvent) {
    if (!interactive) return;
    e.stopPropagation();
    dispatch('linevertexdelete', { id, index });
  }

  function handleSegmentDown(id: string, index: number, point: Point, e: PointerEvent) {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    suppressNextClick = true;
    dispatch('linesegmentdown', { id, index, point, event: e });
  }

  const pz = createPanZoom(
    () => svgEl,
    () => layout.bounds
  );
  const viewBox = pz.viewBox;
  const spaceDown = pz.spaceDown;
  const panning = pz.panning;

  // ── Zoom-aware line names (opt-in) ────────────────────────────────────────
  // Screen px per world unit from the live viewBox; the core re-places each name
  // at the size that keeps it readable without outgrowing its line.
  function pxPerUnitOf(vb: { w: number; h: number }, enabled: boolean): number {
    const rect = enabled ? svgEl?.getBoundingClientRect() : undefined;
    return rect && vb.w > 0 && vb.h > 0 ? Math.min(rect.width / vb.w, rect.height / vb.h) : 0;
  }
  // `exportSvg`: while true, the canvas looks unselected and unhovered, with
  // texts at their layout size, for one snapshot. Chrome (frames, handles)
  // stays mounted — no entry animation replays afterwards — and is skipped as
  // `data-sld-chrome`.
  let exporting = false;
  // The export draws texts at their layout size (0 = no zoom growth).
  $: pxPerUnit = exporting ? 0 : pxPerUnitOf($viewBox, lineNameScreenSize !== null || textScreenSize !== null);
  $: shownLineId = exporting ? null : selectedLineId;
  $: shownLinkId = exporting ? null : selectedLinkId;
  /** A line's callout leaders: its rating's, then its name's, at their current sizes. */
  function leadersOf(
    label: { leader?: TextLeader } | null | undefined,
    nl: { leader?: TextLeader } | null | undefined
  ): TextLeader[] {
    return [label?.leader, nl?.leader].filter((l): l is TextLeader => !!l);
  }

  // Zoom-aware texts (all kinds): growth caps once per layout, sizes per zoom.
  $: textMinPx = textScreenSize?.minPx ?? null;
  $: growth = textMinPx !== null ? textGrowthCaps(layout, textScreenSize?.maxSize) : null;
  $: readable =
    growth && textMinPx !== null && pxPerUnit > 0 ? readableTexts(layout, growth, pxPerUnit, textMinPx) : null;
  $: lineNames =
    readable?.lineNames ??
    layout.lines.map((ln) => {
      if (!ln.nameLabel || !lineNameScreenSize || !(pxPerUnit > 0)) return ln.nameLabel;
      const size = readableLineNameSize(ln.nameLabel, pxPerUnit, lineNameScreenSize.minPx);
      return size === ln.nameLabel.fontSize ? ln.nameLabel : (lineNameLayout(ln, size) ?? ln.nameLabel);
    });
  $: lineLabels = readable?.lineLabels ?? layout.lines.map((ln) => ln.label);

  // ── Hover ─────────────────────────────────────────────────────────────────
  // Children report pointer enter/leave on their hit rects; the canvas masks it
  // while a button is down (dragging / panning) and in draw mode.
  let rawHover: ChildHover | null = null;
  let pressed = false;
  function reportHover(h: ChildHover | null) {
    if (hoverKey(h) !== hoverKey(rawHover)) rawHover = h;
  }
  $: trackedHover =
    rawHover && !drawMode && !$panning && !pressed && layout.children.some((c) => c.instance.id === rawHover?.id)
      ? rawHover
      : null;
  $: shownHover = hoveredChild !== undefined ? hoveredChild : trackedHover;
  // Report changes (not the initial "nothing hovered").
  let lastHoverKey = '';
  $: if (hoverKey(trackedHover) !== lastHoverKey) {
    lastHoverKey = hoverKey(trackedHover);
    dispatch('childhover', trackedHover);
  }
  $: frames = frameSpecs(selectedId, shownHover, hoverFrame).flatMap((f) => {
    const child = layout.children.find((c) => c.instance.id === f.id);
    if (!child) return [];
    // A hovered section of a split box gets its own frame; the selection always
    // frames the whole child.
    const corners = f.state === 'hover' && f.section ? (sectionWorldCorners(child, f.section) ?? undefined) : undefined;
    return [{ ...f, child, corners }];
  });

  $: selectedChild = selectedId ? (layout.children.find((c) => c.instance.id === selectedId) ?? null) : null;

  export function clientToSvg(clientX: number, clientY: number): Point {
    return pz.clientToSvg(clientX, clientY);
  }

  export function zoomToFit() {
    pz.zoomToFit();
  }

  /** Zoom in/out one step about the current view centre (explorer buttons). */
  export function zoomIn() {
    pz.zoomIn();
  }
  export function zoomOut() {
    pz.zoomOut();
  }

  /** Smoothly frame an arbitrary world rect (e.g. a child's `worldBounds`). */
  export function flyTo(bounds: ContentBounds, opts?: { durationMs?: number; padding?: number }) {
    pz.flyTo(bounds, opts);
  }

  /** Smoothly return to the whole-composite fit. */
  export function flyToFit(opts?: { durationMs?: number }) {
    pz.flyToFit(opts);
  }

  /**
   * Export what the canvas shows as a standalone, Office-safe SVG string: every
   * computed style (CSS classes, variables, the app's own rules) baked into
   * presentation attributes, framed on the whole composite (not the viewport),
   * in the current view (label toggles, explore focus). The clean view: no
   * selection, hover or handles; texts at their layout size (no zoom growth);
   * elements of the app's own overlays marked `data-sld-chrome` are left out
   * too. Call it from an event handler, without awaiting anything else first;
   * see `ExportSvgOptions`.
   */
  export async function exportSvg(options: ExportSvgOptions = {}): Promise<string> {
    if (!svgEl) throw new Error('CompositeCanvas.exportSvg: the canvas is not mounted');
    return captureCanvasAsync(
      svgEl,
      async () => {
        exporting = true;
        await tick();
      },
      async () => {
        exporting = false;
        await tick();
      },
      options
    );
  }

  function handlePointerDown(e: PointerEvent) {
    // In draw mode a tap/click places a point, so only pinch/space/middle pan.
    if (pz.tryStartPan(e, { panOnDrag: !drawMode, background: e.target === svgEl })) return;
  }

  function handlePointerMove(e: PointerEvent) {
    pz.movePan(e);
  }

  function handlePointerUp(e: PointerEvent) {
    const res = pz.endPan(e);
    if (res.wasPanning) suppressNextClick = res.moved;
  }

  function handleClick(e: MouseEvent) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    if (drawMode && interactive) {
      const p = pz.clientToSvg(e.clientX, e.clientY);
      const snap = nearestSnap(p);
      dispatch('canvaspoint', {
        point: snap ? snap.point : p,
        snap: snap ? { instanceId: snap.instanceId, connectionId: snap.connectionId } : null
      });
      return;
    }
    if (e.target === svgEl && pressTarget === svgEl) dispatch('clearselection');
  }

  function handleDblClick() {
    if (drawMode && interactive) dispatch('drawcommit');
  }

  $: cursorClass = $panning
    ? 'cursor-grabbing'
    : drawMode && interactive
      ? 'cursor-crosshair'
      : $spaceDown || !drawMode
        ? 'cursor-grab'
        : '';

  onMount(() => {
    pz.zoomToFit();
    // Keep the viewBox aspect in step with the element, so clicks map exactly
    // after a resize (see `syncAspect`).
    return pz.observeResize();
  });
</script>

<svelte:window
  on:keydown={(e) => pz.handleKey(e, true)}
  on:keyup={(e) => pz.handleKey(e, false)}
  on:pointerup={() => (pressed = false)}
  on:pointercancel={() => (pressed = false)}
/>

<!-- svelte-ignore a11y-no-static-element-interactions a11y-click-events-have-key-events -->
<svg
  bind:this={svgEl}
  class="h-full w-full touch-none {cursorClass}"
  viewBox="{$viewBox.x} {$viewBox.y} {$viewBox.w} {$viewBox.h}"
  on:wheel|preventDefault={pz.handleWheel}
  on:pointerdown={handlePointerDown}
  on:pointerdown|capture={(e) => {
    pressTarget = e.target;
    pressed = true;
  }}
  on:pointermove={handlePointerMove}
  on:pointerup={handlePointerUp}
  on:pointercancel={handlePointerUp}
  on:pointerenter={() => pz.setPointerInside(true)}
  on:pointerleave={() => pz.setPointerInside(false)}
  on:click={handleClick}
  on:dblclick={handleDblClick}
>
  <!-- Inter-diagram auto-links (dashed), underneath the children. A commissioning
       overlay on the shared child connection restyles the tie-line (dash / width);
       tagging it in either diagram is enough (see `linkFormat`). -->
  {#each layout.links as link (link.connectionId)}
    {@const lf = linkFormat(link, layout.children, formatResolver)}
    {@const selected = link.connectionId === shownLinkId}
    <!-- A `curved` link rounds its bends: a path, with dots on its ends only.
         Selected: solid primary at the selected-line width. -->
    <path
      d={connectionPath(link.points, undefined, SLD_LAYOUT.hopRadius, link.cornerRadius)}
      fill="none"
      class={selected ? 'stroke-primary' : 'stroke-primary/70'}
      style:stroke={selected ? undefined : lf?.stroke}
      stroke-width={selected ? cs.lineSelectedStrokeWidth : (lf?.strokeWidth ?? cs.linkStrokeWidth)}
      stroke-dasharray={lf?.dashArray ?? cs.linkDashArray}
      data-state={selected ? 'selected' : undefined}
    />
    {#each linkNodeDots(link) as p}
      <circle cx={p.x} cy={p.y} r={SLD_LAYOUT.nodeDotRadius} class="fill-primary/70" />
    {/each}
    <!-- Wide transparent hit target: select an auto-link to convert it to a manual line. -->
    <polyline
      points={link.points.map((p) => `${p.x},${p.y}`).join(' ')}
      fill="none"
      stroke="transparent"
      stroke-width={style.hitStrokeWidth}
      class:pointer-events-auto={interactive && !drawMode}
      class:cursor-pointer={interactive && !drawMode}
      on:pointerdown={(e) => handleLinkDown(link.connectionId, e)}
    />
  {/each}

  <!-- Manual lines (solid), underneath the children — matches the SVG export.
       Colored by the consumer's `lineColorClass` (e.g. a voltage bucket) exactly
       like a child's connections; falls back to the neutral primary stroke. -->
  {#each layout.lines as ln (ln.line.id)}
    {@const cls = lineColorClass(ln)}
    {@const lf = lineFormat(ln.line, layout.children, formatResolver)}
    <path
      d={connectionPath(ln.points, undefined, SLD_LAYOUT.hopRadius, ln.cornerRadius)}
      fill="none"
      stroke={cls ? 'currentColor' : undefined}
      class={cls ?? 'stroke-primary'}
      style={cls ? 'color: hsl(var(--sld-pos))' : ''}
      style:stroke={ln.line.id !== shownLineId ? lf?.stroke : undefined}
      stroke-width={ln.line.id === shownLineId ? cs.lineSelectedStrokeWidth : (lf?.strokeWidth ?? cs.lineStrokeWidth)}
      stroke-dasharray={lf?.dashArray ?? undefined}
    />
  {/each}

  <!-- Transmission towers over their lines (as in the export): a bar across the
       circuits and an open circle, in the first circuit's colour. -->
  {#each towers as t (t.tower.id)}
    {@const cls = towerClass(t)}
    {@const selected = t.tower.id === shownTowerId}
    <g
      class="sld-tower pointer-events-none {cls ?? 'text-primary'}"
      style={cls ? 'color: hsl(var(--sld-pos))' : ''}
      data-state={selected ? 'selected' : undefined}
    >
      {#if selected}
        <circle
          cx={t.circle.at.x}
          cy={t.circle.at.y}
          r={t.circle.r + TOWER_HALO}
          fill="currentColor"
          fill-opacity={0.15}
          stroke="currentColor"
          stroke-width={TOWER_STROKE_WIDTH}
          data-sld-chrome
        />
      {/if}
      <path
        d="M {t.bar[0].x} {t.bar[0].y} L {t.bar[1].x} {t.bar[1].y}"
        fill="none"
        stroke="currentColor"
        stroke-width={TOWER_STROKE_WIDTH}
      />
      <circle
        cx={t.circle.at.x}
        cy={t.circle.at.y}
        r={t.circle.r}
        class="fill-background"
        stroke="currentColor"
        stroke-width={TOWER_STROKE_WIDTH}
      />
    </g>
  {/each}

  <!-- Children in z-order. -->
  {#each layout.children as child (child.instance.id)}
    <ChildDiagramView
      {child}
      {interactive}
      {explore}
      focused={explore && child.instance.id === focusedId}
      dimmed={!exporting && explore && focusedId !== null && child.instance.id !== focusedId}
      {tokens}
      colorClass={childColorClass(child)}
      connectionColorClass={childConnectionColorClass ? childConnectionColorClass(child) : undefined}
      {formatResolver}
      {style}
      {showPositionLabels}
      {showBusBarLabels}
      {showConnectionLabels}
      {showChildNames}
      {notFoundLabel}
      on:childdown
      on:childhover={(e) => reportHover(e.detail)}
      on:childfocus
      on:elementactivate
      on:labeldown
    />
  {/each}

  <!-- Callout leaders under the line texts (as in the export): a thin stroke
       from a text the layout set away from its line, ending in a dot on it. -->
  {#each layout.lines as ln, i (ln.line.id)}
    {@const leaders = leadersOf(lineLabels[i], lineNames[i])}
    {#if leaders.length}
      {@const cls = lineColorClass(ln)}
      <g
        class="sld-line-leader pointer-events-none {cls ?? 'text-primary'}"
        style={cls ? 'color: hsl(var(--sld-pos))' : ''}
      >
        {#each leaders as l}
          <polyline
            points={l.points.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="currentColor"
            stroke-width={LEADER_STROKE_WIDTH}
            stroke-opacity={LEADER_OPACITY}
          />
          <circle cx={l.dot.x} cy={l.dot.y} r={LEADER_DOT_RADIUS} fill="currentColor" />
        {/each}
      </g>
    {/if}
  {/each}

  <!-- Line labels above the children (as in the export), tinted like their
       line. Placement is computed by the core layout — rows + backing box. -->
  {#each layout.lines as ln, i (ln.line.id)}
    {@const label = lineLabels[i]}
    {#if label}
      {@const cls = lineColorClass(ln)}
      <g class="pointer-events-none {cls ?? 'text-primary'}" style={cls ? 'color: hsl(var(--sld-pos))' : ''}>
        <rect
          x={label.box.x}
          y={label.box.y}
          width={label.box.width}
          height={label.box.height}
          rx={2}
          class="fill-background"
          fill-opacity={0.9}
        />
        {#each label.rows as r}
          <text
            x={r.x}
            y={r.y}
            text-anchor={label.textAnchor}
            font-size={label.fontSize}
            font-weight={700}
            fill="currentColor">{r.text}</text
          >
        {/each}
      </g>
    {/if}
  {/each}

  <!-- Line names above the children (as in the export): always on, always
       readable — the core layout resolves position, anchor and rotation
       (re-placed per zoom when `lineNameScreenSize` is set). -->
  {#each lineNames as nl, i (layout.lines[i].line.id)}
    {#if nl}
      <text
        x={nl.x}
        y={nl.y}
        text-anchor={nl.textAnchor}
        font-size={nl.fontSize}
        transform={nl.rotation ? `rotate(${nl.rotation} ${nl.x} ${nl.y})` : undefined}
        class="sld-line-name pointer-events-none select-none fill-foreground">{nl.text}</text
      >
    {/if}
  {/each}

  <!-- Tower names (their codes), with the line texts. -->
  {#each towers as t (t.tower.id)}
    {#if t.nameLabel}
      <text
        x={t.nameLabel.x}
        y={t.nameLabel.y}
        text-anchor={t.nameLabel.textAnchor}
        font-size={t.nameLabel.fontSize}
        class="sld-tower-name pointer-events-none select-none fill-foreground">{t.nameLabel.text}</text
      >
    {/if}
  {/each}

  <!-- Selection (+ rotation) and hover chrome on top: one frame per child, its
       state in `data-state`. Styleable through its classes and CSS variables (see
       SelectionFrame); hide it with `.sld-selection { display: none }`. Keyed by
       state so CSS entry animations replay on a state change. -->
  {#each frames as f (`${f.id}:${f.state}`)}
    <SelectionFrame
      child={f.child}
      state={f.state}
      hovered={f.hovered}
      section={f.section}
      frameCorners={f.corners}
      cornerStyle={selectionCorners}
      interactive={interactive && f.state === 'selected'}
      colorClass={childColorClass(f.child)}
      {style}
      on:rotatestart
    />
  {/each}

  <!-- Manual-line chrome on top: hit targets for selection + bend handles. -->
  {#if !drawMode}
    {#each layout.lines as ln (ln.line.id)}
      <polyline
        points={ln.points.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke="transparent"
        stroke-width={style.hitStrokeWidth}
        class:pointer-events-auto={interactive}
        class:cursor-pointer={interactive}
        on:pointerdown={(e) => handleLineDown(ln.line.id, e)}
      />
    {/each}
  {/if}

  <!-- Tower hit targets, above the lines' (a tower sits on its lines). Live in
       draw mode too: clicking a tower passes the drawn line through it. Chrome:
       left out of the export. -->
  {#each towers as t (t.tower.id)}
    <g data-sld-chrome>
      <!-- svelte-ignore a11y-no-static-element-interactions -->
      <circle
        cx={t.circle.at.x}
        cy={t.circle.at.y}
        r={towerHitRadius(t)}
        fill="transparent"
        class:pointer-events-auto={interactive}
        class:cursor-pointer={interactive}
        on:pointerdown={(e) => handleTowerDown(t.tower.id, e)}
      >
        <title>{t.tower.name ?? 'Tower'}</title>
      </circle>
    </g>
  {/each}

  <!-- Bend chrome sits on the layout's handles: one per vertex, one "add" point
       per segment on the drawn route (an orthogonal line has corners of its own,
       so its points don't map to its vertices). No handles (some vertex didn't
       resolve) → no chrome, rather than misplaced handles. -->
  {#if selectedLine?.handles && interactive && !drawMode}
    {@const handles = selectedLine.handles}
    <g data-sld-chrome>
      <!-- Hollow "add" handles on each segment: click-drag to insert a new bend;
         the segment index maps straight to a vertex insert position. None
         between two towers: that stretch follows the towers. -->
      {#each handles.segments as mid, i}
        {#if !handles.betweenTowers[i]}
          <!-- svelte-ignore a11y-no-static-element-interactions -->
          <circle
            cx={mid.x}
            cy={mid.y}
            r={cs.addHandleRadius}
            class="fill-background stroke-primary/50 pointer-events-auto cursor-copy"
            stroke-width={cs.handleStrokeWidth}
            stroke-dasharray={cs.addHandleDashArray}
            on:pointerdown={(e) => handleSegmentDown(selectedLine.line.id, i, mid, e)}
          >
            <title>Click to add a bend</title>
          </circle>
        {/if}
      {/each}

      <!-- Only free bend vertices are draggable; anchored ends follow their child.
         Drawn at the resolved point, not the vertex's own coords. Double-click removes. -->
      {#each selectedLine.line.vertices as v, i}
        {#if v.kind === 'point' || v.kind === 'rel'}
          <!-- svelte-ignore a11y-no-static-element-interactions -->
          <circle
            cx={handles.vertices[i].x}
            cy={handles.vertices[i].y}
            r={cs.vertexHandleRadius}
            class="fill-background stroke-primary pointer-events-auto cursor-grab"
            stroke-width={cs.handleStrokeWidth}
            on:pointerdown={(e) => handleVertexDown(selectedLine.line.id, i, e)}
            on:dblclick={(e) => handleVertexDblClick(selectedLine.line.id, i, e)}
          >
            <title>Drag to move · double-click to delete</title>
          </circle>
        {/if}
      {/each}
    </g>
  {/if}

  <!-- Draw-mode overlay: snap targets + in-progress polyline. -->
  {#if drawMode && interactive}
    <g data-sld-chrome>
      {#each snapTargets as t}
        <circle
          cx={t.point.x}
          cy={t.point.y}
          r={cs.snapHandleRadius}
          class="fill-background stroke-primary/60"
          stroke-width={cs.handleStrokeWidth}
        />
      {/each}
      {#if draftPoints.length > 0}
        {#if draftPoints.length > 1}
          <polyline
            points={draftPoints.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            class="stroke-primary"
            stroke-width={cs.draftStrokeWidth}
            stroke-dasharray={cs.draftDashArray}
          />
        {/if}
        {#each draftPoints as p}
          <circle cx={p.x} cy={p.y} r={cs.draftPointRadius} class="fill-primary" />
        {/each}
      {/if}
    </g>
  {/if}

  <slot />
</svg>
