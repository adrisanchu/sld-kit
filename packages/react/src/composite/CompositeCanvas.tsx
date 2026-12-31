import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { flushSync } from 'react-dom';
import {
  SLD_LAYOUT,
  connectionPath,
  lineNameLayout,
  readableLineNameSize,
  readableTexts,
  rotateSide,
  sectionWorldCorners,
  textGrowthCaps,
  type CompositeLayout,
  type ChildLayout,
  type CompositeLineLayout,
  type ExternalConnectionTip,
  type ExternalDirection,
  type HangingTieLayout,
  type Point,
  type Rect,
  type BoxSection,
  childrenInRect,
  childrenInView,
  declutterTexts,
  type DeclutterThresholds,
  type DeclutteredTexts
} from '@sld-kit/core';
import { createPanZoom, type ContentBounds, type ViewBox } from '../panzoom';
import { useStore } from '../useStore';
import { DEFAULT_POSITION_TOKENS, DEFAULT_CHILD_NOT_FOUND, type PositionTokens } from '../labels';
import type { FormatResolver } from '../format';
import { DEFAULT_VIEW_STYLE, type SldViewStyle } from '../style';
import { ChildDiagramView, type ChildLod } from './ChildDiagramView';
import { SelectionFrame } from './SelectionFrame';
import { frameSpecs, hoverKey, type ChildHover, type FrameCorners } from './frameGeometry';
import {
  HangerItem,
  HangerLabelItem,
  LeadersItem,
  LineHitItem,
  LineItem,
  LineLabelItem,
  LineNameItem,
  LinkItem,
  TowerHitItem,
  TowerItem,
  TowerNameItem
} from './layerItems';
import { cullBounds, cullRegion, cullSet, regionServes, type CullSet } from './cull';
import { orthogonalizePolyline } from './routing';
import { captureCanvas, type ExportSvgOptions } from '../snapshot';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Above this many children, flipping the whole view box ↔ detail skips the
 * morph: hundreds of simultaneous ghost outlines and fades cost more than they
 * show. A single child expanding in place (Operate) always morphs.
 */
const MORPH_MAX_CHILDREN = 150;

const viewBoxAttr = (vb: ViewBox) => `${vb.x} ${vb.y} ${vb.w} ${vb.h}`;

/** Level of detail (see `lod`): below this many screen px, a drawing is drawn as its frame. */
const LOD_DETAIL_MIN_PX = 12;
/** …and a box's name below this many px tall is left out (it can only be a smudge). */
const BOX_TEXT_MIN_PX = 2;
const ALL_TEXTS: DeclutteredTexts = { lineTexts: true, elementLabels: true };

/** Default culling buffer: half a view on every side of it (see `cull`). */
const CULL_MARGIN = 0.5;
const CULL_NOTHING: CullSet = { children: [], lines: [], links: [], hangers: [], towers: [] };
const allIndices = (n: number) => Array.from({ length: n }, (_, i) => i);
const inRect = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

/** How long the view must stay still before the scale (and the zoom-aware texts) follow it. */
const SCALE_SETTLE_MS = 120;

/**
 * Screen px per world unit, in steps of 1/16 of a doubling (about 4%): what
 * the zoom-aware texts and `childDecor` follow. Stepping it means a pan never
 * re-renders the canvas, and a zoom only when it crosses a step.
 */
function quantiseScale(px: number): number {
  return px > 0 ? 2 ** (Math.round(Math.log2(px) * 16) / 16) : 0;
}

/** What a {@link CompositeCanvasProps.childDecor} function is told about the view. */
export interface ChildDecorView {
  /** Screen pixels per world unit at the current zoom: divide a px size by it to draw at a fixed screen size. */
  pxPerUnit: number;
}

/** App-drawn decoration for one child, in world coordinates (see {@link CompositeCanvasProps.childDecor}). */
export interface ChildDecor {
  /** Drawn beneath every child (above the lines): e.g. a shadow or plate. */
  under?: ReactNode;
  /** Drawn above the children, beneath the selection / hover frames: e.g. a badge. */
  over?: ReactNode;
}

export interface CompositeCanvasProps {
  layout: CompositeLayout;
  /**
   * The primary selected child: it gets the rotation handle and, in box view,
   * the feeder handles (those only while it is the only one selected).
   */
  selectedId?: string | null;
  /**
   * Multi-select: every child here gets a selection frame too (`selectedId`,
   * when set, stays the primary). The app owns the selection; the canvas only
   * draws it.
   */
  selectedIds?: readonly string[] | ReadonlySet<string> | null;
  /**
   * Opt-in rubber-band selection: Shift+drag on the empty background draws a
   * rectangle (a plain drag still pans). While it is drawn, the children it
   * covers show hover frames; on release `onMarquee` reports them (core
   * `childrenInRect`, `'intersect'` mode). Esc cancels. Not in draw or explore
   * mode.
   */
  marquee?: boolean;
  /** Currently selected manual line (shows its draggable bend handles). */
  selectedLineId?: string | null;
  /**
   * Currently selected auto-link, by connection id (see `onLinkDown`): drawn
   * solid and heavier, like a selected line. Screen only, never exported.
   */
  selectedLinkId?: string | null;
  /** Currently selected transmission tower, by id (see `onTowerDown`): a halo rings it. Screen only. */
  selectedTowerId?: string | null;
  /**
   * Draw a frame around the child under the pointer: the same `SelectionFrame`
   * with `data-state="hover"` (no rotation handle). Over the selected child it
   * never stacks a second frame; the selected one gets `data-hover="true"`.
   * Default `false` (hover is still reported through `onChildHover`).
   */
  hoverFrame?: boolean;
  /**
   * Controlled hover: when given (including `null`), it is drawn instead of the
   * canvas's own pointer tracking — e.g. to highlight a child from a list.
   * `onChildHover` keeps reporting the pointer either way.
   */
  hoveredChild?: ChildHover | null;
  /**
   * Corner treatment of the selection / hover frames: `dots` (default),
   * `brackets` (L-shaped, `style.composite.selection.cornerArm` long) or `none`.
   */
  selectionCorners?: FrameCorners;
  interactive?: boolean;
  /**
   * Explore mode: children's transforms are read-only, but a click flies into a
   * child (`onChildFocus`) and the `focusedId` child's operable internals fire
   * `onElementActivate`. Editing chrome (selection/rotation/draw) is inert here.
   */
  explore?: boolean;
  /** In explore mode, the child currently flown into (its internals are live). */
  focusedId?: string | null;
  /**
   * Draw mode: clicking the canvas fires `onCanvasPoint` (snapped to the nearest
   * connection dot when close) instead of clearing the selection. The consumer
   * accumulates the points and commits a line; a double-click fires `onDrawCommit`.
   */
  drawMode?: boolean;
  /** Connection dots a drawn end can snap to (from `layout.snapTips`). */
  snapTargets?: ExternalConnectionTip[];
  /** In-progress polyline being drawn, in composite coordinates. */
  draftPoints?: Point[];
  /**
   * Constrain drawing to axis-aligned (Manhattan) segments — the box-diagram
   * rule. The in-progress draft is rendered elbowed; the consumer applies the
   * same `orthogonalizePolyline` on commit so screen and stored line agree.
   */
  orthogonal?: boolean;
  /**
   * Box (grid-level) mode: render every child as a single box instead of its
   * internals. Forwarded to each `ChildDiagramView`. Defaults to the view the
   * layout was laid out as (`layout.boxMode`: the core engine falls back to box
   * view when too many children are shown for detail view).
   */
  boxMode?: boolean;
  /** Secondary line under each box name (e.g. an integer bus ID). Box mode only. */
  boxSubLabel?: (child: ChildLayout, section?: BoxSection) => string | null;
  /** CSS class per position type; the consumer's stylesheet supplies the colors. */
  tokens?: PositionTokens;
  /** Per-child color class override (e.g. a voltage bucket). */
  childColorClass?: (child: ChildLayout) => string | null;
  /**
   * Per-child override for *connection* colour only, so lines can be coloured on
   * a different axis than the boxes/bars. `undefined` keeps connections on
   * `childColorClass`. Also the colour of box view's outgoing arrows (lines and
   * transformers nothing else draws).
   */
  childConnectionColorClass?: (child: ChildLayout) => string | null;
  /**
   * Per-child override for the *positions* of a drawn child (detail view, an
   * expanded box) only, so e.g. boxes stay voltage-coded while positions show
   * their type: `null` falls back to `tokens[pos.type]`. `undefined` keeps
   * positions on `childColorClass`. Box fills are never affected.
   */
  childPositionColorClass?: (child: ChildLayout) => string | null;
  /** Per-line color class override (e.g. a voltage bucket, when both ends match). */
  lineColorClass?: (line: CompositeLineLayout) => string | null;
  /** Per-element overlay returning an `ElementFormat`, forwarded to every child. */
  formatResolver?: FormatResolver | null;
  /** Numeric presentation config for the children and the composite chrome. */
  style?: SldViewStyle;
  showPositionLabels?: boolean;
  showBusBarLabels?: boolean;
  /** Feeder labels in drawings, and the labels of box view's hanging ties (loads, generators…). */
  showConnectionLabels?: boolean;
  /** The always-on child diagram name (issue #17); on by default. */
  showChildNames?: boolean;
  /**
   * Opt-in zoom-aware line names: when zoomed out, grow each `CompositeLine.name`
   * to at least `minPx` on screen (readable from afar) — but never wider than
   * 90% of its line, so it stays in sync with what it labels; zoomed in it is
   * its layout size, scaling with the drawing (see core `readableLineNameSize`).
   * `null` (default) always draws the layout size. Screen only: the export uses
   * the layout size.
   */
  lineNameScreenSize?: { minPx: number } | null;
  /**
   * Opt-in zoom-aware texts: when zoomed out, grow every line text (rating
   * rows, line names, hanging-tie labels) to at least `minPx` on screen, up to
   * `maxSize` world units (default core `TEXT_GROWTH_MAX_SIZE`, 20: the same
   * ceiling for every kind, so grown texts read as one size), and each only as
   * far as it can before touching its neighbours (core `textGrowthCaps`); a
   * name also stays within its line. Zoomed in, texts keep their layout size.
   * Supersedes `lineNameScreenSize` when both are set. Screen only: the export
   * uses the layout size.
   */
  textScreenSize?: { minPx: number; maxSize?: number } | null;
  /** Fallback text when a child diagram can't be resolved. */
  notFoundLabel?: string;
  /**
   * Per-child decoration the app draws itself (e.g. a "locked" badge), in world
   * coordinates, never hit-testable. Re-called on every zoom, with the current
   * {@link ChildDecorView.pxPerUnit}, so a badge can keep a constant screen
   * size. Return `null` for an undecorated child. Screen only: the export never
   * sees it. Locked children also carry `data-locked="true"` on their group,
   * for pure-CSS styling.
   */
  childDecor?: (child: ChildLayout, view: ChildDecorView) => ChildDecor | null;
  /** Rendered last inside the `<svg>` — where the explorer injects flow overlays. */
  children?: ReactNode;

  onChildDown?: (detail: { id: string; event: React.PointerEvent }) => void;
  /**
   * The child (and, in a split box view, the section box) under the pointer
   * changed; `null` when it leaves every child. Tracked by the canvas and
   * cleared while a button is held (drag, pan), while panning and in draw mode.
   */
  onChildHover?: (detail: ChildHover | null) => void;
  onChildFocus?: (detail: { id: string; event: React.PointerEvent }) => void;
  onElementActivate?: (detail: { instanceId: string; elementId: string }) => void;
  onRotateStart?: (detail: { event: React.PointerEvent }) => void;
  onClearSelection?: () => void;
  /**
   * A marquee was released (see `marquee`): the world rect and the children it
   * covers, in z-order. `event` carries the modifiers (e.g. ⌘/Ctrl to add to
   * the selection rather than replace it — the app decides).
   */
  onMarquee?: (detail: { rect: Rect; ids: string[]; event: React.PointerEvent }) => void;
  /**
   * Viewport culling (default on): draw only the children, lines, links and
   * hanging ties that meet the view plus a buffer around it (`margin`, a
   * fraction of the view's size on each side; default 0.5), like map tiles.
   * The drawn set changes only when the view leaves that region or zooms far
   * in, so a pan inside it costs no render. The SVG export and server
   * rendering always draw everything. `false` draws everything always.
   */
  cull?: boolean | { margin?: number };
  /**
   * Level of detail (default on): a detail drawing whose larger side is under
   * `detailMinPx` on screen (default 12) — too small to make out anything — is
   * drawn as its frame only, tinted like its box. It follows the zoom once the
   * view settles. The SVG export and server rendering always draw everything.
   * `false` draws every drawing in full at every zoom.
   */
  lod?: false | { detailMinPx?: number };
  /**
   * Declutter by how crowded the view is (default on), like a map: a child's
   * own name (box name and sub-label, drawing title) always shows; line
   * ratings and names and hanging-tie labels show while at most `lineTexts`
   * children are in view (default 150); the labels inside drawings (positions,
   * bars, feeders) while at most `elementLabels` are (default 30). See core
   * `declutterTexts`. It never shows a text the label toggles turned off, it
   * follows the view once it settles, and the SVG export draws every text.
   * `false` shows every text at any zoom.
   */
  declutter?: false | DeclutterThresholds;
  /**
   * Called with the new viewBox after every pan, zoom, fly frame or resize —
   * for app chrome positioned over the canvas in screen px (a chip, a
   * popover) that must follow the view. Outside React's render; keep it cheap.
   */
  onViewBoxChange?: (viewBox: ViewBox) => void;
  /**
   * Called with the viewBox once the view settles (still for a moment after a
   * pan, zoom or fly), and once at the start: for work that follows the view
   * but shouldn't run on every frame — e.g. progressive detail (core
   * `progressiveDetail`: open the boxes in view as it zooms in).
   */
  onViewSettle?: (viewBox: ViewBox) => void;
  onLinkDown?: (detail: { connectionId: string; event: React.PointerEvent }) => void;
  onLineDown?: (detail: { id: string; event: React.PointerEvent }) => void;
  /**
   * A pointer went down on a transmission tower (`layout.towers`). Fires in draw
   * mode too, instead of a canvas point, so a line being drawn can pass the tower.
   */
  onTowerDown?: (detail: { id: string; event: React.PointerEvent }) => void;
  onLineVertexDown?: (detail: { id: string; index: number; event: React.PointerEvent }) => void;
  /** Remove an intermediate bend (double-click a vertex handle). */
  onLineVertexDelete?: (detail: { id: string; index: number }) => void;
  /** Add a bend: `index` is the segment (between vertex `index` and `index+1`). */
  onLineSegmentDown?: (detail: { id: string; index: number; point: Point; event: React.PointerEvent }) => void;
  onCanvasPoint?: (detail: { point: Point; snap: { instanceId: string; connectionId: string } | null }) => void;
  onDrawCommit?: () => void;
  /**
   * Box mode: the user clicked a feeder handle on the selected child to override
   * its exit side. `side` is the next side in a clockwise cycle (a child-local
   * {@link ExternalDirection}). Headless — the consumer runs the pin command
   * (e.g. `SetPortDirectionCommand`); undo clears it back to auto/authored.
   */
  onPortDirection?: (detail: { instanceId: string; connectionId: string; side: ExternalDirection }) => void;
}

/** Imperative API, obtained with a `ref` — the analogue of Svelte's `bind:this`. */
export interface CompositeCanvasHandle {
  clientToSvg(clientX: number, clientY: number): Point;
  zoomToFit(): void;
  zoomIn(): void;
  zoomOut(): void;
  /**
   * Smoothly frame an arbitrary world rect (e.g. a child's `worldBounds`).
   * `padding` adds context around it: a fraction of its larger side.
   */
  flyTo(bounds: ContentBounds, opts?: { durationMs?: number; padding?: number }): void;
  /** Smoothly return to the whole-composite fit. */
  flyToFit(opts?: { durationMs?: number }): void;
  /**
   * Export what the canvas shows as a standalone, Office-safe SVG string: every
   * computed style (CSS classes, variables, the app's own rules) baked into
   * presentation attributes, framed on the whole composite (not the viewport),
   * in the current view (box or detail, expanded children, label toggles). The
   * clean view: no selection, hover, handles or `childDecor`; texts at their
   * layout size (no zoom growth); elements of the app's own overlays marked
   * `data-sld-chrome` are left out too. Call it from an event handler (it
   * re-renders synchronously); see `ExportSvgOptions`.
   */
  exportSvg(options?: ExportSvgOptions): Promise<string>;
}

/** The world rect between a marquee's press and its current point. */
function rectOf(b: { start: Point; end: Point }): Rect {
  return {
    x: Math.min(b.start.x, b.end.x),
    y: Math.min(b.start.y, b.end.y),
    width: Math.abs(b.end.x - b.start.x),
    height: Math.abs(b.end.y - b.start.y)
  };
}

/** Snap distance for drawn ends, in composite (SVG) units. */
const SNAP_RADIUS = 16;

/**
 * SVG host of the composite. A sibling of `SldCanvas`, sharing only the pan/zoom
 * mechanics (via `createPanZoom`). Renders the inter-diagram links beneath the
 * children, each child as a rigid transformed group, and the rotation/selection
 * chrome for the active child on top. The flow overlays go in `children`.
 */
export const CompositeCanvas = forwardRef<CompositeCanvasHandle, CompositeCanvasProps>(function CompositeCanvas(
  {
    layout,
    selectedId = null,
    selectedIds = null,
    marquee = false,
    selectedLineId = null,
    selectedLinkId = null,
    selectedTowerId = null,
    hoverFrame = false,
    hoveredChild,
    selectionCorners = 'dots',
    interactive = true,
    explore = false,
    focusedId = null,
    drawMode = false,
    snapTargets = [],
    draftPoints = [],
    orthogonal = false,
    boxMode: boxModeProp,
    boxSubLabel,
    tokens = DEFAULT_POSITION_TOKENS,
    childColorClass = () => null,
    childConnectionColorClass,
    childPositionColorClass,
    lineColorClass = () => null,
    formatResolver = null,
    style = DEFAULT_VIEW_STYLE,
    showPositionLabels = true,
    showBusBarLabels = true,
    showConnectionLabels = true,
    showChildNames = true,
    lineNameScreenSize = null,
    textScreenSize = null,
    notFoundLabel = DEFAULT_CHILD_NOT_FOUND,
    childDecor,
    children,
    onChildDown,
    onChildHover,
    onChildFocus,
    onElementActivate,
    onRotateStart,
    onClearSelection,
    onMarquee,
    onLinkDown,
    onViewBoxChange,
    onViewSettle,
    cull = true,
    lod = {},
    declutter = {},
    onLineDown,
    onTowerDown,
    onLineVertexDown,
    onLineVertexDelete,
    onLineSegmentDown,
    onCanvasPoint,
    onDrawCommit,
    onPortDirection
  },
  ref
) {
  const boxMode = boxModeProp ?? layout.boxMode ?? false;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const suppressNextClick = useRef(false);
  // What the last press landed on: a click clears the selection only when it
  // both started and ended on the background. (An item whose press re-routes
  // the drawing moves out from under the pointer, so its click lands on the svg.)
  const pressTarget = useRef<EventTarget | null>(null);

  const cs = style.composite;

  // `layout` is read lazily through a ref so the pan/zoom instance stays stable
  // for the life of the canvas (recreating it would reset the viewBox).
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const pz = useMemo(
    () =>
      createPanZoom(
        () => svgRef.current,
        () => layoutRef.current.bounds
      ),
    []
  );
  // The view is written straight onto the DOM as it pans / zooms, not through
  // React: a large composite would otherwise re-render on every frame. A pan
  // only translates the content group (`data-sld-view`): the browser moves
  // what it already drew, where a new viewBox makes it lay out every element
  // again. A zoom writes the viewBox (`base`) and drops the translate. React
  // only hears about the (stepped) scale, which zoom-aware texts and
  // `childDecor` need.
  const viewRef = useRef<SVGGElement | null>(null);
  const baseRef = useRef(pz.viewBox.get());
  const needsScale = !!(lineNameScreenSize || textScreenSize || childDecor || lod !== false);
  const needsScaleRef = useRef(needsScale);
  needsScaleRef.current = needsScale;
  const [viewScale, setViewScale] = useState(0);
  const onViewBoxChangeRef = useRef(onViewBoxChange);
  onViewBoxChangeRef.current = onViewBoxChange;
  const onViewSettleRef = useRef(onViewSettle);
  onViewSettleRef.current = onViewSettle;
  /** Show `vb` with a fresh viewBox (no translate): a zoom, and the export's clean view. */
  const commitView = useCallback((vb: ViewBox) => {
    baseRef.current = vb;
    svgRef.current?.setAttribute('viewBox', viewBoxAttr(vb));
    viewRef.current?.removeAttribute('transform');
  }, []);
  const exportingRef = useRef(false);

  // Frame the content before the first view is drawn (and culled).
  useIsoLayoutEffect(() => {
    pz.zoomToFit();
  }, [pz]);

  // Viewport culling (see `cull`): the region drawn, in world units. `undefined`
  // until the first view is known (in a browser, nothing is drawn until then,
  // rather than everything once); `null` draws everything (culling off, or
  // server rendering, which has no view).
  const cullMargin = cull === false ? null : typeof cull === 'object' ? (cull.margin ?? CULL_MARGIN) : CULL_MARGIN;
  const cullMarginRef = useRef(cullMargin);
  cullMarginRef.current = cullMargin;
  const [region, setRegion] = useState<Rect | null | undefined>(() =>
    cullMargin !== null && typeof window !== 'undefined' ? undefined : null
  );
  const regionRef = useRef(region);
  const recull = useCallback((vb: ViewBox) => {
    const margin = cullMarginRef.current;
    let next: Rect | null;
    if (margin === null) next = null;
    else {
      const r = regionRef.current;
      if (r && regionServes(r, vb, margin)) return;
      next = cullRegion(vb, margin);
    }
    if (next === regionRef.current) return;
    regionRef.current = next;
    setRegion(next);
  }, []);
  // Turning culling on or off, or a new margin, redraws for the current view.
  useIsoLayoutEffect(() => {
    regionRef.current = undefined;
    recull(pz.viewBox.get());
  }, [cullMargin, recull, pz]);

  // Decluttering (see `declutter`): which ranks of text the view shows, from
  // how many children it holds. Every text on the server (no view).
  const declutterRef = useRef(declutter);
  declutterRef.current = declutter;
  const declutterKey = declutter === false ? 'off' : `${declutter.lineTexts}/${declutter.elementLabels}`;
  const [shownTexts, setShownTexts] = useState(ALL_TEXTS);
  const declutterView = useCallback((vb: ViewBox) => {
    const d = declutterRef.current;
    const next =
      d === false
        ? ALL_TEXTS
        : declutterTexts(childrenInView(layoutRef.current, { x: vb.x, y: vb.y, width: vb.w, height: vb.h }), d);
    setShownTexts((prev) =>
      prev.lineTexts === next.lineTexts && prev.elementLabels === next.elementLabels ? prev : next
    );
  }, []);
  // A new layout (an import, a filter) or new thresholds can change the count without a view change.
  useIsoLayoutEffect(() => {
    declutterView(pz.viewBox.get());
  }, [layout, declutterKey, declutterView, pz]);

  useIsoLayoutEffect(() => {
    const svg = svgRef.current;
    // The element's size, tracked by a ResizeObserver: reading it after each
    // view write would force a synchronous layout of every element.
    let size = svg ? { w: svg.clientWidth, h: svg.clientHeight } : { w: 0, h: 0 };
    // The scale and the decluttered texts follow once the view has settled (a
    // wheel zoom, a fly), so a zoom frame is only the browser redrawing:
    // re-placing every zoom-aware text on each step would double it. `now`
    // skips the wait (first reading).
    let settle: ReturnType<typeof setTimeout> | undefined;
    const settled = (vb: ViewBox) => {
      if (needsScaleRef.current) {
        setViewScale(vb.w > 0 && vb.h > 0 ? quantiseScale(Math.min(size.w / vb.w, size.h / vb.h)) : 0);
      }
      declutterView(vb);
      onViewSettleRef.current?.(vb);
    };
    const rescale = (vb: ViewBox, now = false) => {
      clearTimeout(settle);
      if (now) settled(vb);
      else settle = setTimeout(() => settled(vb), SCALE_SETTLE_MS);
    };
    const apply = (vb: ViewBox) => {
      const base = baseRef.current;
      if (!exportingRef.current && vb.w === base.w && vb.h === base.h) {
        // Same scale: a pan. Content at world p shows where p + (base − vb) would.
        viewRef.current?.setAttribute('transform', `translate(${base.x - vb.x} ${base.y - vb.y})`);
      } else commitView(vb);
      recull(vb);
      rescale(vb);
      // Pan/zoom notifications for app chrome positioned over the canvas.
      onViewBoxChangeRef.current?.(vb);
    };
    commitView(pz.viewBox.get());
    recull(pz.viewBox.get());
    rescale(pz.viewBox.get(), true);
    const resize =
      svg && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            size = { w: svg.clientWidth, h: svg.clientHeight };
            rescale(pz.viewBox.get());
          })
        : null;
    if (svg) resize?.observe(svg);
    const unsubscribe = pz.viewBox.subscribe(apply);
    return () => {
      unsubscribe();
      resize?.disconnect();
      clearTimeout(settle);
    };
    // `needsScale` turning on needs a first reading.
  }, [pz, needsScale, commitView, recull, declutterView]);
  const spaceDown = useStore(pz.spaceDown);
  const panning = useStore(pz.panning);

  // `exportSvg`: while true, the canvas looks unselected and unhovered, with
  // texts at their layout size, for one synchronous snapshot. Chrome (frames,
  // handles, decorations) stays mounted — no entry animation replays
  // afterwards — and is skipped as `data-sld-chrome`.
  const [exporting, setExporting] = useState(false);
  const live = !exporting;
  // The export snapshots a plain view: the viewBox itself, no pan translate.
  exportingRef.current = exporting;
  useIsoLayoutEffect(() => {
    if (exporting) commitView(pz.viewBox.get());
  }, [exporting, pz, commitView]);

  // ── Zoom-aware line names (opt-in) ────────────────────────────────────────
  // Screen px per world unit (stepped, see `quantiseScale`); the core re-places
  // each name at the size that keeps it readable without outgrowing its line.
  const viewPxPerUnit = needsScale ? viewScale : 0;
  // The export draws texts at their layout size (0 = no zoom growth).
  const pxPerUnit = live ? viewPxPerUnit : 0;
  const minPx = lineNameScreenSize?.minPx;
  // Zoom-aware texts (all kinds): growth caps once per layout, sizes per zoom.
  const textMinPx = textScreenSize?.minPx;
  const textMaxSize = textScreenSize?.maxSize;
  const growth = useMemo(
    () => (textMinPx != null ? textGrowthCaps(layout, textMaxSize) : null),
    [layout, textMinPx, textMaxSize]
  );
  const readable = useMemo(
    () => (growth && textMinPx != null && pxPerUnit > 0 ? readableTexts(layout, growth, pxPerUnit, textMinPx) : null),
    [layout, growth, pxPerUnit, textMinPx]
  );
  const lineNames = useMemo(
    () =>
      readable?.lineNames ??
      layout.lines.map((ln) => {
        if (!ln.nameLabel || minPx == null || !(pxPerUnit > 0)) return ln.nameLabel;
        const size = readableLineNameSize(ln.nameLabel, pxPerUnit, minPx);
        return size === ln.nameLabel.fontSize ? ln.nameLabel : (lineNameLayout(ln, size) ?? ln.nameLabel);
      }),
    [layout, pxPerUnit, minPx, readable]
  );
  const lineLabels = readable?.lineLabels ?? layout.lines.map((ln) => ln.label);
  const hangerLabels = readable?.hangerLabels ?? layout.hangers.map((h) => h.label);

  // ── Hover ─────────────────────────────────────────────────────────────────
  // Children report pointer enter/leave on their hit rects; the canvas masks it
  // while a button is down (dragging / panning) and in draw mode.
  const [rawHover, setRawHover] = useState<ChildHover | null>(null);
  const [pressed, setPressed] = useState(false);
  const reportHover = useCallback(
    (h: ChildHover | null) => setRawHover((prev) => (hoverKey(prev) === hoverKey(h) ? prev : h)),
    []
  );
  useEffect(() => {
    const up = () => setPressed(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);
  const trackedHover =
    rawHover && !drawMode && !panning && !pressed && layout.children.some((c) => c.instance.id === rawHover.id)
      ? rawHover
      : null;
  const shownHover = hoveredChild !== undefined ? hoveredChild : trackedHover;

  // Report changes (not the initial "nothing hovered").
  const onChildHoverRef = useRef(onChildHover);
  onChildHoverRef.current = onChildHover;
  const lastHoverKey = useRef('');
  const trackedKey = hoverKey(trackedHover);
  useEffect(() => {
    if (trackedKey === lastHoverKey.current) return;
    lastHoverKey.current = trackedKey;
    onChildHoverRef.current?.(trackedHover);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the hover's identity
  }, [trackedKey]);

  // Every selected id (primary first), and the primary: `selectedId`, else the
  // only one of `selectedIds`.
  const selectedList = useMemo(() => {
    const ids = selectedIds ? [...selectedIds] : [];
    return selectedId ? [selectedId, ...ids.filter((id) => id !== selectedId)] : ids;
  }, [selectedId, selectedIds]);
  const primaryId = selectedId ?? (selectedList.length === 1 ? selectedList[0] : null);
  const selectedChild = primaryId ? (layout.children.find((c) => c.instance.id === primaryId) ?? null) : null;
  const selectedLine = selectedLineId ? (layout.lines.find((l) => l.line.id === selectedLineId) ?? null) : null;

  useImperativeHandle(
    ref,
    (): CompositeCanvasHandle => ({
      clientToSvg: (x, y) => pz.clientToSvg(x, y),
      zoomToFit: () => pz.zoomToFit(),
      zoomIn: () => pz.zoomIn(),
      zoomOut: () => pz.zoomOut(),
      flyTo: (bounds, opts) => pz.flyTo(bounds, opts),
      flyToFit: (opts) => pz.flyToFit(opts),
      exportSvg: async (options) => {
        const svg = svgRef.current;
        if (!svg) throw new Error('CompositeCanvas.exportSvg: the canvas is not mounted');
        return captureCanvas(
          svg,
          () => flushSync(() => setExporting(true)),
          () => flushSync(() => setExporting(false)),
          options
        );
      }
    }),
    [pz]
  );

  // Keep the viewBox aspect in step with the element, so clicks map exactly
  // after a resize (see `syncAspect`).
  useEffect(() => pz.observeResize(), [pz]);

  // Non-passive wheel: React's synthetic onWheel can't reliably preventDefault.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      pz.handleWheel(e);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pz]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => pz.handleKey(e, true);
    const up = (e: KeyboardEvent) => pz.handleKey(e, false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [pz]);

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

  const handleLinkDown = (connectionId: string, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    onLinkDown?.({ connectionId, event: e });
  };
  const handleLineDown = (id: string, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    onLineDown?.({ id, event: e });
  };
  const handleTowerDown = (id: string, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    // A press on a tower starts a drag, never a text selection.
    e.preventDefault();
    // In draw mode the tower stands in for the canvas point: no extra bend.
    suppressNextClick.current = true;
    onTowerDown?.({ id, event: e });
  };
  const handleVertexDown = (id: string, index: number, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    // A handle gesture re-renders the chrome; swallow the trailing background
    // click so it can't clear the current line selection.
    suppressNextClick.current = true;
    onLineVertexDown?.({ id, index, event: e });
  };
  const handleVertexDblClick = (id: string, index: number, e: React.MouseEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    onLineVertexDelete?.({ id, index });
  };
  const handleSegmentDown = (id: string, index: number, point: Point, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    suppressNextClick.current = true;
    onLineSegmentDown?.({ id, index, point, event: e });
  };

  // Clockwise successor of each box side — the pin cycle a feeder click walks.
  const NEXT_SIDE = { up: 'right', right: 'down', down: 'left', left: 'up' } as const;

  /**
   * Click a feeder handle to override its exit side: derive the tip's current
   * world side (its offset from the child centre), advance it one turn clockwise,
   * un-rotate into the child's own frame, and emit it as a pin. Purely headless —
   * the consumer decides how to persist it.
   */
  const handlePortDirection = (tip: ExternalConnectionTip, child: ChildLayout, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    suppressNextClick.current = true;
    const cx = child.worldBounds.x + child.worldBounds.width / 2;
    const cy = child.worldBounds.y + child.worldBounds.height / 2;
    const dx = tip.point.x - cx;
    const dy = tip.point.y - cy;
    const current: ExternalDirection =
      Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'down' : 'up';
    // The handle shows a world side; the pin is child-local, so un-rotate it.
    const side = rotateSide(NEXT_SIDE[current], -child.instance.angleDeg);
    onPortDirection?.({ instanceId: tip.instanceId, connectionId: tip.connectionId, side });
  };

  // ── Marquee (opt-in) ──────────────────────────────────────────────────────
  // Shift+drag on the background: a world rect from the press to the pointer.
  // The gesture lives in a ref (pointer events can outrun a re-render); the
  // state only drives what's drawn.
  type Band = { pointerId: number; start: Point; end: Point };
  const bandRef = useRef<Band | null>(null);
  const [band, setBandState] = useState<Band | null>(null);
  const setBand = useCallback((b: Band | null) => {
    bandRef.current = b;
    setBandState(b);
  }, []);
  const bandRect = useMemo(() => (band ? rectOf(band) : null), [band]);
  const bandIds = useMemo(() => (bandRect ? childrenInRect(layout, bandRect) : []), [layout, bandRect]);
  const canMarquee = marquee && interactive && !drawMode && !explore;
  useEffect(() => {
    if (!band) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBand(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [band, setBand]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const background = e.target === svgRef.current;
      if (
        canMarquee &&
        background &&
        e.shiftKey &&
        e.button === 0 &&
        e.pointerType !== 'touch' &&
        !pz.spaceDown.get()
      ) {
        const p = pz.clientToSvg(e.clientX, e.clientY);
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
        // The trailing click must neither clear the selection nor reach the app.
        suppressNextClick.current = true;
        setBand({ pointerId: e.pointerId, start: p, end: p });
        return;
      }
      // In draw mode a tap/click places a point, so only pinch/space/middle pan.
      pz.tryStartPan(e.nativeEvent, { panOnDrag: !drawMode, background });
    },
    [pz, drawMode, canMarquee, setBand]
  );
  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const b = bandRef.current;
      if (b && e.pointerId === b.pointerId) {
        setBand({ ...b, end: pz.clientToSvg(e.clientX, e.clientY) });
        return;
      }
      pz.movePan(e.nativeEvent);
    },
    [pz, setBand]
  );
  const handlePointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const b = bandRef.current;
      if (b && e.pointerId === b.pointerId) {
        setBand(null);
        const rect = rectOf({ ...b, end: pz.clientToSvg(e.clientX, e.clientY) });
        // A Shift+click without a drag selects nothing (and clears nothing).
        if (e.type === 'pointerup' && (rect.width > 0 || rect.height > 0)) {
          onMarquee?.({ rect, ids: childrenInRect(layoutRef.current, rect), event: e });
        }
        return;
      }
      const res = pz.endPan(e.nativeEvent);
      if (res.wasPanning) suppressNextClick.current = res.moved;
    },
    [pz, setBand, onMarquee]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (suppressNextClick.current) {
        suppressNextClick.current = false;
        return;
      }
      if (drawMode && interactive) {
        const p = pz.clientToSvg(e.clientX, e.clientY);
        const snap = nearestSnap(p);
        onCanvasPoint?.({
          point: snap ? snap.point : p,
          snap: snap ? { instanceId: snap.instanceId, connectionId: snap.connectionId } : null
        });
        return;
      }
      if (e.target === svgRef.current && pressTarget.current === svgRef.current) onClearSelection?.();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pz, drawMode, interactive, snapTargets, onCanvasPoint, onClearSelection]
  );

  const handleDblClick = useCallback(() => {
    if (drawMode && interactive) onDrawCommit?.();
  }, [drawMode, interactive, onDrawCommit]);

  const cursorClass = band
    ? 'cursor-crosshair'
    : panning
      ? 'cursor-grabbing'
      : drawMode && interactive
        ? 'cursor-crosshair'
        : spaceDown || !drawMode
          ? 'cursor-grab'
          : '';

  const expandedIds = useMemo(
    () => new Set(layout.children.filter((c) => c.expanded).map((c) => c.instance.id)),
    [layout]
  );
  // Whether this render flips the whole view (box ↔ detail), for the morph limit.
  const lastBoxMode = useRef(boxMode);
  const viewFlips = lastBoxMode.current !== boxMode;
  useEffect(() => {
    lastBoxMode.current = boxMode;
  }, [boxMode]);
  const animateMorph = !viewFlips || layout.children.length <= MORPH_MAX_CHILDREN;
  const orderedChildren = useMemo(
    () => [...layout.children.filter((c) => !c.expanded), ...layout.children.filter((c) => c.expanded)],
    [layout]
  );
  // Stable callbacks for the (memoised) children, always calling the latest
  // props — so an app passing fresh closures each render doesn't re-render
  // every child of a large composite.
  const latest = useRef({ onChildDown, onChildFocus, onElementActivate });
  latest.current = { onChildDown, onChildFocus, onElementActivate };
  const childDown = useCallback((d: { id: string; event: React.PointerEvent }) => latest.current.onChildDown?.(d), []);
  const childFocus = useCallback(
    (d: { id: string; event: React.PointerEvent }) => latest.current.onChildFocus?.(d),
    []
  );
  const elementActivate = useCallback(
    (d: { instanceId: string; elementId: string }) => latest.current.onElementActivate?.(d),
    []
  );

  // The memoised line / link / hanging-tie items get stable handlers, and only
  // the children their format reads (`ends`), so an unchanged one skips a render.
  const handlers = useRef({ handleLinkDown, handleLineDown, handleTowerDown });
  handlers.current = { handleLinkDown, handleLineDown, handleTowerDown };
  const towerDown = useCallback((id: string, e: React.PointerEvent) => handlers.current.handleTowerDown(id, e), []);
  const linkDown = useCallback((id: string, e: React.PointerEvent) => handlers.current.handleLinkDown(id, e), []);
  const lineDown = useCallback((id: string, e: React.PointerEvent) => handlers.current.handleLineDown(id, e), []);
  const childById = useMemo(() => new Map(layout.children.map((c) => [c.instance.id, c])), [layout.children]);
  const endsOf = (ids: string[]) => ids.flatMap((id) => childById.get(id) ?? []);
  const lineEnds = (ln: CompositeLineLayout) =>
    endsOf(ln.line.vertices.flatMap((v) => (v.kind === 'anchor' ? [v.instanceId] : [])));

  // What's drawn (see `cull`): every item when exporting or not culling.
  const bounds = useMemo(() => cullBounds(layout), [layout]);
  const shown = useMemo(
    () => (!live || region === null ? null : region === undefined ? CULL_NOTHING : cullSet(bounds, region)),
    [bounds, region, live]
  );
  const lineIdx = shown ? shown.lines : allIndices(layout.lines.length);
  const linkIdx = shown ? shown.links : allIndices(layout.links.length);
  const hangerIdx = shown ? shown.hangers : allIndices(layout.hangers.length);
  const towers = layout.towers ?? [];
  const towerIdx = shown ? shown.towers : allIndices(towers.length);
  // A tower takes its first circuit's colour, like the export.
  const lineIndex = useMemo(() => new Map(layout.lines.map((ln, i) => [ln.line.id, i])), [layout.lines]);
  const towerClass = (i: number): string | null => {
    const first = towers[i].slots[0];
    const k = first ? lineIndex.get(first.lineId) : undefined;
    return k === undefined ? null : (lineClasses[k] ?? lineColorClass(layout.lines[k]));
  };
  // A tie that continues outside (a line, a transformer) takes its feeder's
  // colour, as the child's own drawing gives it; a load or a generator is neutral.
  const hangerClass = (h: HangingTieLayout): string | null => {
    const child = h.arrow && childById.get(h.instanceId);
    return child ? (childConnectionColorClass ?? childColorClass)(child) : null;
  };
  const drawnIds = shown ? new Set(shown.children.map((i) => layout.children[i].instance.id)) : null;
  const drawnChildren = drawnIds ? orderedChildren.filter((c) => drawnIds.has(c.instance.id)) : orderedChildren;
  const lineClasses: (string | null)[] = [];
  for (const i of lineIdx) lineClasses[i] = lineColorClass(layout.lines[i]);

  // Level of detail (see `lod`), from the settled zoom; everything when exporting.
  const lodOn = lod !== false && live && viewPxPerUnit > 0;
  // Decluttered texts (see `declutter`); every text when exporting.
  const texts = live ? shownTexts : ALL_TEXTS;
  const boxTexts = !lodOn || cs.boxNameFontSize * viewPxPerUnit >= BOX_TEXT_MIN_PX;
  const detailMinPx = (lod !== false && lod.detailMinPx) || LOD_DETAIL_MIN_PX;
  const childLod = (child: ChildLayout): ChildLod => {
    if (!lodOn) return 'full';
    const box =
      boxMode &&
      !!child.instance.resolved &&
      !!child.layout &&
      !child.expanded &&
      !(explore && child.instance.id === focusedId);
    return !box && Math.max(child.frame.width, child.frame.height) * viewPxPerUnit < detailMinPx ? 'outline' : 'full';
  };

  // App decorations, asked once per render (they follow the zoom). Screen only:
  // kept as they are while exporting, and left out of the export as chrome.
  const decor = childDecor
    ? drawnChildren.map((child) => ({
        id: child.instance.id,
        ...(childDecor(child, { pxPerUnit: viewPxPerUnit }) ?? {})
      }))
    : null;
  const shownLineId = live ? selectedLineId : null;
  const shownLinkId = live ? selectedLinkId : null;
  const shownTowerId = live ? selectedTowerId : null;
  const fmt = formatResolver ?? undefined;

  return (
    <svg
      ref={svgRef}
      className={`h-full w-full touch-none ${cursorClass}`}
      viewBox={viewBoxAttr(baseRef.current)}
      onPointerDown={handlePointerDown}
      onPointerDownCapture={(e) => {
        pressTarget.current = e.target;
        setPressed(true);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerEnter={() => pz.setPointerInside(true)}
      onPointerLeave={() => pz.setPointerInside(false)}
      onClick={handleClick}
      onDoubleClick={handleDblClick}
    >
      {/* Everything drawn sits in the pan group (see `commitView`); the export flattens it. */}
      <g ref={viewRef} data-sld-view>
        {/* Inter-diagram auto-links (dashed), underneath the children. A commissioning
          overlay on the shared child connection restyles the tie-line; tagging it
          in either diagram is enough (see `linkFormat`). */}
        {linkIdx
          .map((k) => layout.links[k])
          .map((link) => (
            <LinkItem
              key={link.connectionId}
              link={link}
              ends={endsOf([link.a.instanceId, link.b.instanceId])}
              formatResolver={fmt}
              selected={link.connectionId === shownLinkId}
              boxMode={boxMode}
              style={style}
              hitClass={interactive && !drawMode ? 'pointer-events-auto cursor-pointer' : undefined}
              onDown={linkDown}
            />
          ))}

        {/* Manual lines, underneath the children — matches the SVG export. The kind
          drives the stroke (cable → dashed) and any glyph (transformer circles,
          demand triangle); a `curved` line's rounded bends via `connectionPath`. */}
        {lineIdx.map((i) => {
          const ln = layout.lines[i];
          // A line touching an expanded child re-routes (box perimeter ↔ drawing
          // tip); keying on that remounts it with a short fade so the jump reads
          // as part of the morph.
          const reroute = ln.line.vertices.some((v) => v.kind === 'anchor' && expandedIds.has(v.instanceId));
          return (
            <LineItem
              key={`${ln.line.id}:${reroute ? 'x' : 'b'}`}
              ln={ln}
              ends={lineEnds(ln)}
              formatResolver={fmt}
              colorClass={lineClasses[i]}
              selected={ln.line.id === shownLineId}
              reroute={reroute}
              boxMode={boxMode}
              style={style}
            />
          );
        })}

        {/* Transmission towers over their lines (as in the export): a bar across
          the circuits and an open circle, in the first circuit's colour. */}
        {towerIdx.map((i) => (
          <TowerItem
            key={`tower:${towers[i].tower.id}`}
            tower={towers[i]}
            colorClass={towerClass(i)}
            selected={towers[i].tower.id === shownTowerId}
          />
        ))}

        {/* Box view: every feeder (generator, load, transformer…) no line or
          auto-link takes leaves its box: lead + asset glyph, plus an arrowhead when
          it continues outside. Derived by the core layout, like the export. */}
        {hangerIdx
          .map((k) => layout.hangers[k])
          .map((h) => (
            <HangerItem
              key={`hang:${h.instanceId}:${h.connectionId}`}
              hanger={h}
              ends={endsOf([h.instanceId])}
              formatResolver={fmt}
              colorClass={hangerClass(h)}
              style={style}
            />
          ))}

        {/* Children in z-order — an expanded child last, so its drawing sits above
          the neighbouring boxes it may overlap. */}
        {decor?.map(({ id, under }) =>
          under ? (
            <g key={`decor-under:${id}`} className="pointer-events-none" data-sld-chrome>
              {under}
            </g>
          ) : null
        )}

        {drawnChildren.map((child) => (
          <ChildDiagramView
            key={child.instance.id}
            child={child}
            // Not gated on `live`: `interactive` only sets cursors and handlers, and
            // keeping it lets the memoised children skip both export re-renders.
            interactive={interactive && !drawMode}
            explore={explore}
            focused={explore && child.instance.id === focusedId}
            dimmed={live && explore && focusedId !== null && child.instance.id !== focusedId}
            tokens={tokens}
            colorClass={childColorClass(child)}
            connectionColorClass={childConnectionColorClass ? childConnectionColorClass(child) : undefined}
            positionColorClass={childPositionColorClass ? childPositionColorClass(child) : undefined}
            formatResolver={formatResolver}
            style={style}
            showPositionLabels={showPositionLabels && texts.elementLabels}
            showBusBarLabels={showBusBarLabels && texts.elementLabels}
            showConnectionLabels={showConnectionLabels && texts.elementLabels}
            showChildNames={showChildNames}
            boxMode={boxMode}
            boxSubLabel={boxSubLabel}
            notFoundLabel={notFoundLabel}
            animateMorph={animateMorph}
            lod={childLod(child)}
            showBoxTexts={boxTexts}
            onChildDown={onChildDown ? childDown : undefined}
            onChildHover={reportHover}
            onChildFocus={onChildFocus ? childFocus : undefined}
            onElementActivate={onElementActivate ? elementActivate : undefined}
          />
        ))}

        {/* Callout leaders under the line texts (as in the export): a thin stroke
          from a text the layout set away from its line, ending in a dot on it. */}
        {texts.lineTexts &&
          lineIdx.map((i) => (
            <LeadersItem
              key={`leader:${layout.lines[i].line.id}`}
              label={lineLabels[i]}
              name={lineNames[i]}
              colorClass={lineClasses[i]}
            />
          ))}

        {/* Line labels above the children (as in the export), tinted like their
          line. Placement is computed by the core layout — rows + backing box. */}
        {lineIdx.map((i) => {
          const label = texts.lineTexts ? lineLabels[i] : undefined;
          return label ? (
            <LineLabelItem key={`label:${layout.lines[i].line.id}`} label={label} colorClass={lineClasses[i]} />
          ) : null;
        })}

        {/* Line names above the children (as in the export): always on, always
          readable — the core layout resolves position, anchor and rotation
          (re-placed per zoom when `lineNameScreenSize` is set). */}
        {lineIdx.map((i) => {
          const nl = texts.lineTexts ? lineNames[i] : undefined;
          return nl ? <LineNameItem key={`name:${layout.lines[i].line.id}`} name={nl} /> : null;
        })}

        {/* Tower names (their codes), with the line texts. */}
        {texts.lineTexts &&
          towerIdx.map((i) => {
            const name = towers[i].nameLabel;
            return name ? <TowerNameItem key={`tower-name:${towers[i].tower.id}`} name={name} /> : null;
          })}

        {/* Hanging-tie labels above the children (as in the export); feeder labels. */}
        {hangerIdx.map((i) => {
          const h = layout.hangers[i];
          const label = showConnectionLabels && texts.lineTexts ? hangerLabels[i] : null;
          return label ? <HangerLabelItem key={`hang-label:${h.instanceId}:${h.connectionId}`} label={label} /> : null;
        })}

        {/* App decorations above the children (e.g. badges), under the selection. */}
        {decor?.map(({ id, over }) =>
          over ? (
            <g key={`decor-over:${id}`} className="pointer-events-none" data-sld-chrome>
              {over}
            </g>
          ) : null
        )}

        {/* Selection (+ rotation) and hover chrome on top: one frame per child, its
          state in `data-state`. Styleable through its classes and CSS variables
          (see SelectionFrame); hide it with `.sld-selection { display: none }`.
          Keyed by state so CSS entry animations replay on a state change. */}
        {frameSpecs(selectedList, band ? null : shownHover, hoverFrame, bandIds).map((f) => {
          const child = f.id === primaryId ? selectedChild : layout.children.find((c) => c.instance.id === f.id);
          if (!child) return null;
          return (
            <SelectionFrame
              key={`${f.id}:${f.state}`}
              child={child}
              state={f.state}
              hovered={f.hovered}
              section={f.section}
              // A hovered section of a split box gets its own frame; the selection
              // always frames the whole child.
              frameCorners={
                f.state === 'hover' && f.section ? (sectionWorldCorners(child, f.section) ?? undefined) : undefined
              }
              cornerStyle={selectionCorners}
              // Only the primary carries the rotation handle.
              rotateHandle={f.id === primaryId}
              interactive={interactive && f.state === 'selected' && f.id === primaryId}
              colorClass={childColorClass(child)}
              style={style}
              onRotateStart={f.state === 'selected' && f.id === primaryId ? onRotateStart : undefined}
            />
          );
        })}

        {/* Manual-line chrome on top: hit targets for selection. */}
        {!drawMode &&
          lineIdx.map((i) => (
            <LineHitItem
              key={`hit:${layout.lines[i].line.id}`}
              ln={layout.lines[i]}
              strokeWidth={style.hitStrokeWidth}
              className={interactive ? 'pointer-events-auto cursor-pointer' : undefined}
              onDown={lineDown}
            />
          ))}

        {/* Tower hit targets, above the lines' (a tower sits on its lines). Live in
          draw mode too: clicking a tower passes the drawn line through it. */}
        {live &&
          towerIdx.map((i) => (
            <g key={`tower-hit:${towers[i].tower.id}`} data-sld-chrome>
              <TowerHitItem
                tower={towers[i]}
                className={interactive ? 'pointer-events-auto cursor-pointer' : undefined}
                onDown={towerDown}
              />
            </g>
          ))}

        {/* Bend chrome sits on the layout's handles: one per vertex, one "add"
          point per segment on the drawn route (an orthogonal line has corners of
          its own, so its points don't map to its vertices). No handles (some
          vertex didn't resolve) → no chrome, rather than misplaced handles. */}
        {selectedLine?.handles && interactive && !drawMode && (
          <g data-sld-chrome>
            {/* Hollow "add" handles on each segment: click-drag to insert a new
              bend; the segment index maps to a vertex insert position. None
              between two towers: that stretch follows the towers. */}
            {selectedLine.handles.segments.map((mid, i) =>
              selectedLine.handles?.betweenTowers[i] ? null : (
                <circle
                  key={`add:${i}`}
                  cx={mid.x}
                  cy={mid.y}
                  r={cs.addHandleRadius}
                  className="fill-background stroke-primary/50 pointer-events-auto cursor-copy"
                  strokeWidth={cs.handleStrokeWidth}
                  strokeDasharray={cs.addHandleDashArray}
                  onPointerDown={(e) => handleSegmentDown(selectedLine.line.id, i, mid, e)}
                >
                  <title>Click to add a bend</title>
                </circle>
              )
            )}

            {/* Only free bend vertices are draggable; anchored ends follow their
              child. Drawn at the resolved point. Double-click removes. */}
            {selectedLine.handles.vertices.map((at, i) =>
              selectedLine.line.vertices[i]?.kind === 'point' || selectedLine.line.vertices[i]?.kind === 'rel' ? (
                <circle
                  key={`vtx:${i}`}
                  cx={at.x}
                  cy={at.y}
                  r={cs.vertexHandleRadius}
                  className="fill-background stroke-primary pointer-events-auto cursor-grab"
                  strokeWidth={cs.handleStrokeWidth}
                  onPointerDown={(e) => handleVertexDown(selectedLine.line.id, i, e)}
                  onDoubleClick={(e) => handleVertexDblClick(selectedLine.line.id, i, e)}
                >
                  <title>Drag to move · double-click to delete</title>
                </circle>
              ) : null
            )}
          </g>
        )}

        {/* Box-mode feeder handles on the selected child: click one to override its
          exit side (cycles clockwise). Only shown for the selected box so the
          canvas stays uncluttered; auto-facing needs no handle (it's derived). */}
        {boxMode && interactive && !drawMode && selectedChild && selectedList.length <= 1 && onPortDirection && (
          <g data-sld-chrome>
            {snapTargets
              .filter((t) => t.instanceId === selectedChild.instance.id)
              .map((t) => (
                <circle
                  key={`pin:${t.connectionId}`}
                  cx={t.point.x}
                  cy={t.point.y}
                  r={cs.snapHandleRadius}
                  className="fill-background stroke-primary pointer-events-auto cursor-pointer"
                  strokeWidth={cs.handleStrokeWidth}
                  onPointerDown={(e) => handlePortDirection(t, selectedChild, e)}
                >
                  <title>Click to rotate this feeder's exit side</title>
                </circle>
              ))}
          </g>
        )}

        {/* Draw-mode overlay: snap targets + in-progress polyline. */}
        {drawMode && interactive && (
          <g data-sld-chrome>
            {(region ? snapTargets.filter((t) => inRect(t.point, region)) : snapTargets).map((t) => (
              <circle
                key={`snap:${t.instanceId}:${t.connectionId}`}
                cx={t.point.x}
                cy={t.point.y}
                r={cs.snapHandleRadius}
                className="fill-background stroke-primary/60"
                strokeWidth={cs.handleStrokeWidth}
              />
            ))}
            {draftPoints.length > 0 && (
              <>
                {draftPoints.length > 1 && (
                  <path
                    d={connectionPath(
                      orthogonal ? orthogonalizePolyline(draftPoints) : draftPoints,
                      undefined,
                      SLD_LAYOUT.hopRadius
                    )}
                    fill="none"
                    className="stroke-primary"
                    strokeWidth={cs.draftStrokeWidth}
                    strokeDasharray={cs.draftDashArray}
                  />
                )}
                {draftPoints.map((p, i) => (
                  <circle key={`draft:${i}`} cx={p.x} cy={p.y} r={cs.draftPointRadius} className="fill-primary" />
                ))}
              </>
            )}
          </g>
        )}

        {/* Marquee band (screen-constant stroke). Style it through `.sld-marquee`. */}
        {bandRect && (
          <rect
            x={bandRect.x}
            y={bandRect.y}
            width={bandRect.width}
            height={bandRect.height}
            className="sld-marquee pointer-events-none fill-primary/10 stroke-primary"
            strokeWidth={1}
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
            data-sld-chrome
          />
        )}

        {children}
      </g>
    </svg>
  );
});
