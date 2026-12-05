import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { flushSync } from 'react-dom';
import type { SldDocument, DiagramLayout, Point } from '@sld-kit/core';
import { BusBarView } from './elements/BusBarView';
import { PositionView } from './elements/PositionView';
import { ConnectionView } from './elements/ConnectionView';
import { createPanZoom, type ViewBox } from './panzoom';
import { useStore } from './useStore';
import { DEFAULT_POSITION_TOKENS, type PositionTokens } from './labels';
import type { FormatResolver } from './format';
import { DEFAULT_VIEW_STYLE, type SldViewStyle } from './style';
import type { FrameCorners } from './composite/frameGeometry';
import { captureCanvas, type ExportSvgOptions } from './snapshot';

export interface SldCanvasProps {
  doc: SldDocument;
  layout: DiagramLayout;
  /**
   * Bump this when the document mutates so the element lists re-derive.
   * Pass the value from `useSldDocument(doc)` — the document mutates in place,
   * so its identity alone cannot signal a change.
   */
  version?: number;
  selectedIds?: Set<string>;
  interactive?: boolean;
  /** Id of the position currently being dragged (renders dimmed). */
  draggingId?: string | null;
  /** Extra cursor override while a tool is active (e.g. 'crosshair'). */
  cursor?: string;
  /**
   * Whether a plain drag pans the canvas: mouse left-drag on empty background,
   * or a single finger on touch. Set to `false` while a placement tool is
   * active so taps/clicks reach the tool instead of panning. Middle-button,
   * space+left, wheel, and two-finger pinch pan/zoom regardless.
   */
  panOnDrag?: boolean;
  /** CSS class per position type; the consumer's stylesheet supplies the colors. */
  tokens?: PositionTokens;
  /**
   * Overrides the per-type token with a single color class for the whole
   * diagram (e.g. a voltage bucket). The class must set `--sld-pos`.
   */
  colorClass?: string | null;
  /**
   * Generic per-element formatting overlay: `(el) => ElementFormat` (stroke
   * width / dash / fill opacity), threaded to every element view. The app owns
   * the policy (e.g. style by a `data` field); `null` (default) leaves rendering
   * unchanged. Pass the same function as the exporter's `theme.resolveElementFormat`.
   */
  formatResolver?: FormatResolver | null;
  /**
   * Numeric presentation config (stroke widths, opacities, selection halo),
   * forwarded to every element view. Defaults reproduce the Svelte adapter's
   * look; override via `resolveViewStyle({...})`.
   */
  style?: SldViewStyle;
  /** Label-visibility toggles, mapped to each element view's `showLabel`. */
  showPositionLabels?: boolean;
  showConnectionLabels?: boolean;
  showBusBarLabels?: boolean;
  /**
   * Draw the selection halo (`sld-halo`, `data-state="hover"`, faded) around the
   * bus bar or position under the pointer too. Default `false`.
   */
  hoverHalo?: boolean;
  /**
   * Corner brackets on the bus bar / position halos (`brackets`, sized by
   * `style.selection.cornerArm` / `hoverCornerArm`); `none` (default) = plain dashes.
   */
  haloCorners?: FrameCorners;
  /** Widen each bus bar's hit area by this many px (bars are thin). Default 0. */
  busBarHitSlop?: number;
  /** Rendered first inside the `<svg>`, under all elements (grid/lane overlays). */
  background?: ReactNode;
  /** Rendered last inside the `<svg>`, on top of all elements (ghost, rubber band). */
  children?: ReactNode;

  onSelect?: (detail: { id: string; shiftKey: boolean }) => void;
  /**
   * The element under the pointer changed; `null` when it leaves every element.
   * Cleared while a button is held (dragging, panning).
   */
  onElementHover?: (detail: ElementHover | null) => void;
  onClearSelection?: () => void;
  onElementDragStart?: (detail: { id: string; event: React.PointerEvent }) => void;
  onEditLabel?: (detail: { id: string }) => void;
  onCanvasDown?: (detail: { point: Point; event: React.PointerEvent }) => void;
  onCanvasMove?: (detail: { point: Point; event: React.PointerEvent }) => void;
  onCanvasUp?: (detail: { point: Point; event: React.PointerEvent }) => void;
  /**
   * Called with the new viewBox after every pan, zoom, fly frame or resize —
   * for app chrome positioned over the canvas in screen px (a chip, a
   * popover) that must follow the view. Outside React's render; keep it cheap.
   */
  onViewBoxChange?: (viewBox: ViewBox) => void;
}

/** The element under the pointer, as reported by `SldCanvas`'s `onElementHover`. */
export interface ElementHover {
  id: string;
  kind: 'position' | 'busbar' | 'connection';
}

/** Imperative API, obtained with a `ref` — the analogue of Svelte's `bind:this`. */
export interface SldCanvasHandle {
  /** Convert client (mouse) coordinates to SVG user coordinates. */
  clientToSvg(clientX: number, clientY: number): Point;
  /** Convert SVG user coordinates to client (screen) coordinates. */
  svgToClient(svgX: number, svgY: number): Point;
  /** Fit the whole diagram in view with 5% padding. */
  zoomToFit(): void;
  /** Zoom in/out one step about the current view centre (toolbar buttons). */
  zoomIn(): void;
  zoomOut(): void;
  /** Current viewBox, for callers that need to react to pan/zoom. */
  getViewBox(): ViewBox;
  /** The underlying `<svg>`, if mounted. */
  getSvgElement(): SVGSVGElement | null;
  /**
   * Export what the canvas shows as a standalone, Office-safe SVG string: every
   * computed style (CSS classes, variables, the app's own rules) baked into
   * presentation attributes, framed on the whole diagram (not the viewport). The
   * clean view: no selection, hover, halos or other chrome; elements of the
   * app's own overlays marked `data-sld-chrome` are left out too. Call it from
   * an event handler (it re-renders synchronously); see `ExportSvgOptions`.
   */
  exportSvg(options?: ExportSvgOptions): Promise<string>;
}

/**
 * SVG host of the diagram. Owns the viewBox (pan/zoom) and renders the element
 * views; all editing state lives in the parent editor, which receives
 * selection/drag intents as callbacks and passes results back via props.
 *
 * `background` renders under the elements and `children` above them — the two
 * slots the Svelte adapter exposes, where the editor injects grid slots, lane
 * chrome and the drag ghost.
 */
export const SldCanvas = forwardRef<SldCanvasHandle, SldCanvasProps>(function SldCanvas(
  {
    doc,
    layout,
    version = 0,
    selectedIds,
    interactive = true,
    draggingId = null,
    cursor = '',
    panOnDrag = true,
    tokens = DEFAULT_POSITION_TOKENS,
    colorClass = null,
    formatResolver = null,
    style = DEFAULT_VIEW_STYLE,
    showPositionLabels = true,
    showConnectionLabels = true,
    showBusBarLabels = true,
    hoverHalo = false,
    haloCorners = 'none',
    busBarHitSlop = 0,
    background,
    children,
    onSelect,
    onElementHover,
    onClearSelection,
    onElementDragStart,
    onEditLabel,
    onCanvasDown,
    onCanvasMove,
    onCanvasUp,
    onViewBoxChange
  },
  ref
) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const suppressNextClick = useRef(false);

  // `layout` is read lazily through a ref so the pan/zoom instance stays stable
  // for the life of the canvas (recreating it would reset the viewBox).
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const pz = useMemo(
    () =>
      createPanZoom(
        () => svgRef.current,
        () => layoutRef.current.size
      ),
    []
  );

  const viewBox = useStore(pz.viewBox);
  // Pan/zoom notifications for app chrome positioned over the canvas.
  const onViewBoxChangeRef = useRef(onViewBoxChange);
  onViewBoxChangeRef.current = onViewBoxChange;
  useEffect(() => pz.viewBox.subscribe((vb) => onViewBoxChangeRef.current?.(vb)), [pz]);
  const spaceDown = useStore(pz.spaceDown);
  const panning = useStore(pz.panning);

  const selection = selectedIds ?? EMPTY_SELECTION;

  // `exportSvg`: while true, elements look unselected, unhovered and undragged
  // for one synchronous snapshot. Chrome (halos, overlays) stays mounted — no
  // entry animation replays afterwards — and is skipped as `data-sld-chrome`.
  const [exporting, setExporting] = useState(false);
  const live = !exporting;

  // ── Hover ─────────────────────────────────────────────────────────────────
  // Element views report enter/leave; the canvas keeps the latest and masks it
  // while a button is down (drag, pan), like `CompositeCanvas`.
  const [rawHover, setRawHover] = useState<ElementHover | null>(null);
  const [pressed, setPressed] = useState(false);
  const hoverHandler = useCallback(
    (kind: ElementHover['kind']) =>
      ({ id, hovered }: { id: string; hovered: boolean }) =>
        setRawHover((prev) => (hovered ? (prev?.id === id ? prev : { id, kind }) : prev?.id === id ? null : prev)),
    []
  );
  const onPositionHover = useMemo(() => hoverHandler('position'), [hoverHandler]);
  const onBusBarHover = useMemo(() => hoverHandler('busbar'), [hoverHandler]);
  const onConnectionHover = useMemo(() => hoverHandler('connection'), [hoverHandler]);
  useEffect(() => {
    const up = () => setPressed(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);
  const masked = pressed || panning;
  const hover = masked ? null : rawHover;
  const onElementHoverRef = useRef(onElementHover);
  onElementHoverRef.current = onElementHover;
  const lastHoverId = useRef<string | null>(null);
  useEffect(() => {
    const id = hover?.id ?? null;
    if (id === lastHoverId.current) return;
    lastHoverId.current = id;
    onElementHoverRef.current?.(hover);
  }, [hover]);
  const haloOnHover = hoverHalo && !masked;

  // `version` looks redundant to the exhaustive-deps rule — it is not. `doc`
  // mutates in place, so its identity never changes; the counter from
  // `useSldDocument` is the only thing that says "the element lists moved".
  // Dropping it would leave the canvas painting a stale document.
  /* eslint-disable react-hooks/exhaustive-deps */
  const connectionItems = useMemo(
    () =>
      doc.connections().flatMap((el) => {
        const geo = layout.geometry.get(el.id);
        return geo?.kind === 'connection' ? [{ el, geo }] : [];
      }),
    [doc, layout, version]
  );
  const busBarItems = useMemo(
    () =>
      doc.busBars().flatMap((el) => {
        const geo = layout.geometry.get(el.id);
        return geo?.kind === 'busbar' ? [{ el, geo }] : [];
      }),
    [doc, layout, version]
  );
  const positionItems = useMemo(
    () =>
      doc.positions().flatMap((el) => {
        const geo = layout.geometry.get(el.id);
        return geo?.kind === 'position' ? [{ el, geo }] : [];
      }),
    [doc, layout, version]
  );
  /* eslint-enable react-hooks/exhaustive-deps */

  useImperativeHandle(
    ref,
    (): SldCanvasHandle => ({
      clientToSvg: (x, y) => pz.clientToSvg(x, y),
      svgToClient: (x, y) => pz.svgToClient(x, y),
      zoomToFit: () => pz.zoomToFit(),
      zoomIn: () => pz.zoomIn(),
      zoomOut: () => pz.zoomOut(),
      getViewBox: () => pz.viewBox.get(),
      getSvgElement: () => svgRef.current,
      exportSvg: async (options) => {
        const svg = svgRef.current;
        if (!svg) throw new Error('SldCanvas.exportSvg: the canvas is not mounted');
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

  // Fit once the <svg> has a measured size. Mirrors the Svelte onMount call.
  useEffect(() => {
    pz.zoomToFit();
  }, [pz]);

  // Keep the viewBox aspect in step with the element, so clicks map exactly
  // after a resize (see `syncAspect`).
  useEffect(() => pz.observeResize(), [pz]);

  // Wheel must be non-passive: React's synthetic onWheel cannot reliably
  // preventDefault, so Ctrl/Cmd+wheel would zoom the whole page instead.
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

  // Space is the pan modifier; it is a window-level concern (Svelte used <svelte:window>).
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

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (pz.tryStartPan(e.nativeEvent, { panOnDrag, background: e.target === svgRef.current })) return;
      if (e.button === 0) {
        onCanvasDown?.({ point: pz.clientToSvg(e.clientX, e.clientY), event: e });
      }
    },
    [pz, panOnDrag, onCanvasDown]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (pz.movePan(e.nativeEvent)) return;
      onCanvasMove?.({ point: pz.clientToSvg(e.clientX, e.clientY), event: e });
    },
    [pz, onCanvasMove]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const res = pz.endPan(e.nativeEvent);
      if (res.wasPanning) {
        // A drag-pan ends with a synthetic click on the background; swallow it
        // so the pan doesn't also clear the selection.
        suppressNextClick.current = res.moved;
        return;
      }
      onCanvasUp?.({ point: pz.clientToSvg(e.clientX, e.clientY), event: e });
    },
    [pz, onCanvasUp]
  );

  /** Click on empty background clears the selection (unless we just panned). */
  const handleClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (suppressNextClick.current) {
        suppressNextClick.current = false;
        return;
      }
      if (e.target === svgRef.current) onClearSelection?.();
    },
    [onClearSelection]
  );

  const cursorClass = panning
    ? 'cursor-grabbing'
    : cursor === 'crosshair'
      ? 'cursor-crosshair'
      : spaceDown || panOnDrag
        ? 'cursor-grab'
        : '';

  return (
    <svg
      ref={svgRef}
      className={`h-full w-full touch-none ${cursorClass}`}
      viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
      onPointerDown={handlePointerDown}
      onPointerDownCapture={() => setPressed(true)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerEnter={() => pz.setPointerInside(true)}
      onPointerLeave={() => pz.setPointerInside(false)}
      onClick={handleClick}
    >
      {background}
      {connectionItems.map(({ el, geo }) => (
        <ConnectionView
          key={el.id}
          conn={el}
          geo={geo}
          selected={live && selection.has(el.id)}
          interactive={interactive && live}
          colorClass={colorClass}
          formatResolver={formatResolver}
          doc={doc}
          style={style}
          showLabel={showConnectionLabels}
          onHover={onConnectionHover}
          onSelect={onSelect}
          onEditLabel={onEditLabel}
        />
      ))}
      {busBarItems.map(({ el, geo }) => (
        <BusBarView
          key={el.id}
          bar={el}
          geo={geo}
          selected={selection.has(el.id)}
          interactive={interactive && live}
          colorClass={colorClass}
          formatResolver={formatResolver}
          style={style}
          showLabel={showBusBarLabels}
          hoverHalo={haloOnHover}
          haloCorners={haloCorners}
          hitSlop={busBarHitSlop}
          onHover={onBusBarHover}
          onSelect={onSelect}
          onEditLabel={onEditLabel}
        />
      ))}
      {positionItems.map(({ el, geo }) => (
        <PositionView
          key={el.id}
          pos={el}
          geo={geo}
          selected={selection.has(el.id)}
          dragging={live && draggingId === el.id}
          interactive={interactive && live}
          tokens={tokens}
          colorClass={colorClass}
          formatResolver={formatResolver}
          style={style}
          showLabel={showPositionLabels}
          hoverHalo={haloOnHover}
          haloCorners={haloCorners}
          onHover={onPositionHover}
          onSelect={onSelect}
          onDragStart={onElementDragStart}
          onEditLabel={onEditLabel}
        />
      ))}
      {children}
    </svg>
  );
});

/** Stable empty set, so an omitted `selectedIds` doesn't churn memo deps. */
const EMPTY_SELECTION: ReadonlySet<string> = new Set<string>();
