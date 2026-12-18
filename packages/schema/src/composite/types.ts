/**
 * The composite ("diagram of diagrams") JSON format: a canvas placing several
 * diagrams by reference (`libraryId`) with rigid transforms, plus manual lines
 * between them. A sibling of the single-diagram format with its own version
 * timeline (see `COMPOSITE_SCHEMA_VERSION`).
 */
import type { ExternalDirection, LabelAnchor } from '../diagram/types';

/**
 * How a composite line's stored vertices are drawn between its endpoints. A
 * presentation choice layered over the logical path (the vertices are unchanged):
 *
 *  - `straight` — segments drawn as-is (the default; free-form polyline).
 *  - `orthogonal` — every segment rewritten to axis-aligned runs with an elbow
 *    (the box-diagram rule).
 *  - `curved` — routed exactly like `orthogonal`, then drawn with rounded
 *    (circular-arc) corners.
 *
 * Open string like the other axes, but these three seed the model.
 * @minLength 1
 */
export type LineRouting = 'straight' | 'orthogonal' | 'curved' | (string & {});

export const DEFAULT_LINE_ROUTING: LineRouting = 'straight';

export interface CompositeMeta {
  /** @minLength 1 */
  id: string;
  /** Display name; may be empty. */
  name: string;
  /** ISO 8601 timestamp. Optional on read (defaults to the load time); writers emit it. */
  createdAt: string;
  /** ISO 8601 timestamp. Optional on read (defaults to the load time); writers emit it. */
  updatedAt: string;
  /**
   * Persisted default render mode. `true` draws every child as a simplified
   * box (name + id, coloured by voltage) instead of its full internals — the
   * grid-level "box" view. Absent/false renders the detailed diagrams.
   */
  boxMode?: boolean;
  /**
   * Default drawing style for lines (and auto-links) that don't set their own
   * `routing`. Absent → `straight`. The box view sets this to `orthogonal`.
   */
  defaultRouting?: LineRouting;
  /**
   * Auto-facing policy. When `true`, a feeder with a peer derives its exit side
   * from the live box positions (the side that faces the peer) — a presentation
   * policy recomputed every layout, so it re-derives during a drag for free.
   * Absent/`false` → strict: feeders keep their authored (physical) direction.
   * A manual pin (`DiagramInstanceJson.portDirections`) still overrides it.
   */
  autoFacing?: boolean;
}

/** Normalize any number to the nearest quarter turn in [0, 360): 0 | 90 | 180 | 270. */
export function normalizeQuarterTurn(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return (((Math.round(deg / 90) * 90) % 360) + 360) % 360;
}

/** One placed diagram: a reference to a library diagram plus a rigid transform. */
export interface DiagramInstanceJson {
  /**
   * Instance id — unique within the composite (distinct from `libraryId`).
   * @minLength 1
   */
  id: string;
  /**
   * The placed diagram's `meta.id`. May name a missing diagram (drawn as a placeholder).
   * @minLength 1
   */
  libraryId: string;
  /** Placement in composite world units (pixels at the default layout config). */
  x: number;
  /** Placement in composite world units (pixels at the default layout config). */
  y: number;
  /** Rotation about the child's center, normalized to [0, 360). */
  angleDeg: number;
  /** Slot the name label snaps to on the child's frame (default `top-left`). */
  labelAnchor?: LabelAnchor;
  /**
   * Extra rotation of the name label relative to the child, in quarter turns
   * (0 | 90 | 180 | 270). Lets the name read along a different axis than the
   * diagram (e.g. vertical). Default 0.
   */
  labelDirection?: number;
  /**
   * Per-feeder exit-direction overrides the *composition* owns, keyed by the
   * child's connection id. A manual "pin" that shadows the feeder's authored
   * (physical) direction — the highest-precedence input when resolving which
   * way a feeder leaves. Omitted when empty.
   */
  portDirections?: Record<string, ExternalDirection>;
  /**
   * The placement is locked: its stored position is exact in every view and no
   * layout algorithm moves it. Omitted when unlocked, the default.
   */
  locked?: boolean;
}

/**
 * One vertex of a manual composite line.
 *
 * - `anchor` references a child's external connection dot by
 *   `(instanceId, connectionId)` and resolves to a world point at layout time,
 *   so it follows the child when it moves or rotates — the "reference by id,
 *   never by geometry" invariant the single-diagram model uses.
 * - `rel` is a free bend stored **relative to the line's anchored endpoints**:
 *   `t` is a fraction along the chord spanned by the line's first and last
 *   resolvable anchor tips and `(ox, oy)` is a frozen world-space offset from
 *   that chord point. Because the chord is rebuilt every layout, a `rel` bend
 *   translates with its endpoints — it never desyncs when a child moves or the
 *   layout config changes, and the world-space offset means it never rotates
 *   as the chord tilts.
 * - `point` is a free bend fixed in absolute composite coordinates. It's the
 *   fallback for lines that lack two anchored ends (no chord to be relative to),
 *   and the legacy shape for documents authored before `rel` existed.
 * - `tower` attaches the line to a {@link CompositeTowerJson} of the same
 *   composite, by id. A line lists its towers in physical order; a tower is
 *   never a line's first or last vertex. A pinned tower (one with a position)
 *   also routes the line through it; an unpinned one rides the line.
 */
export type LineVertexJson =
  | { kind: 'point'; x: number; y: number }
  | { kind: 'rel'; t: number; ox: number; oy: number }
  | {
      kind: 'anchor';
      /** @minLength 1 */
      instanceId: string;
      /** @minLength 1 */
      connectionId: string;
    }
  | {
      kind: 'tower';
      /** @minLength 1 */
      towerId: string;
    };

/**
 * The corridor direction at a pinned tower: `h` (the lines pass through it
 * left–right) or `v` (top–bottom). Its glyph's bar runs across that direction.
 */
export type TowerAxis = 'h' | 'v';

/**
 * A transmission tower: an identified asset that composite lines are attached
 * to, in order (`{ kind: 'tower', towerId }` vertices). One line through it is
 * a single-circuit tower; two or more lines sharing it are a double (or
 * multi) circuit, drawn tight together between towers they share. Maps to a
 * CIM (IEC 61968) `Tower` whose `Asset.PowerSystemResources` are the lines'
 * segments. See ADR 0007.
 *
 * - **Pinned** (`x` and `y` set): the routes of its lines pass through it.
 * - **Riding** (no position): drawn on its lines, spaced evenly between their
 *   pinned neighbours; it never bends a route. This is how every tower of a
 *   line can be drawn.
 */
export interface CompositeTowerJson {
  /**
   * Tower id — unique among the composite's towers.
   * @minLength 1
   */
  id: string;
  /** The tower's code or label (e.g. `T-32`), drawn beside it. Absent → unnamed. */
  name?: string;
  /** Pinned position in composite world units; give `y` too. Absent → the tower rides its lines. */
  x?: number;
  /** Pinned position in composite world units; give `x` too. */
  y?: number;
  /** Corridor direction at a pinned tower. Absent → derived from its lines. */
  axis?: TowerAxis;
  /**
   * The order of the lines across the tower (line ids), overriding the
   * automatic one. Ids of lines that don't pass the tower are ignored; lines
   * missing from the list follow in the automatic order.
   */
  circuitOrder?: string[];
  /** The pinned position can't be dragged or moved by any layout algorithm. Omitted when unlocked. */
  locked?: boolean;
  /**
   * Opaque consumer-owned metadata (e.g. `cim`: mRID, construction kind,
   * height), roundtripped but never read by the library. Structured-cloneable.
   */
  data?: unknown;
}

/**
 * The functional type of a composite line — drives its stroke style and any
 * structural glyph the layout places on it. Open string, mirroring
 * `PositionType`: the five defaults seed autocompletion, but any non-empty
 * string is accepted and renders as a plain solid line.
 *
 *  - `line` — overhead line: a plain solid stroke (the default).
 *  - `cable` — underground cable: a dashed stroke.
 *  - `transformer` — a solid stroke with the two-circle transformer glyph at
 *    its midpoint.
 *  - `transformer3w` — the same, with the three-circle three-winding
 *    transformer glyph.
 *  - `demand` — a solid stroke ending in a filled triangle (a simplified
 *    distribution demand) at its free (non-anchored) end.
 * @minLength 1
 */
export type CompositeLineKind = 'line' | 'cable' | 'transformer' | 'transformer3w' | 'demand' | (string & {});

export const DEFAULT_LINE_KIND: CompositeLineKind = 'line';

/**
 * How a line's name reads relative to the line it labels:
 *  - `parallel` — along the segment it sits on, a small gap off the stroke;
 *  - `perpendicular` — across the segment, growing away from the line;
 *  - `horizontal` — never rotated, placed beside the line.
 * Rotated text is always flipped to read left→right (bottom→top when vertical).
 */
export type LineNameOrientation = 'parallel' | 'perpendicular' | 'horizontal';
/** Where along the line its name sits, in reading order (left→right, bottom→top). */
export type LineNameAlong = 'start' | 'middle' | 'end';
/** Which side of the line its name sits on, relative to the reading direction. */
export type LineNameSide = 'above' | 'below';

export const LINE_NAME_ORIENTATIONS: readonly LineNameOrientation[] = ['parallel', 'perpendicular', 'horizontal'];
export const LINE_NAME_ALONGS: readonly LineNameAlong[] = ['start', 'middle', 'end'];
export const LINE_NAME_SIDES: readonly LineNameSide[] = ['above', 'below'];

/**
 * Slot + orientation of a line's name label — the line analogue of a child's
 * label placement. Measured in the line's *reading* frame, never in vertex
 * order, so swapping the two diagrams it joins keeps the label where it was
 * visually and still readable.
 */
export interface LineNamePlacement {
  along: LineNameAlong;
  side: LineNameSide;
  orientation: LineNameOrientation;
}

export const DEFAULT_LINE_NAME_PLACEMENT: LineNamePlacement = {
  along: 'middle',
  side: 'above',
  orientation: 'parallel'
};

/** A manually drawn line between diagrams (an auto-link needs no line: shared connection ids link by themselves). */
export interface CompositeLineJson {
  /**
   * Line id — unique within the composite (namespaced separately from children).
   * @minLength 1
   */
  id: string;
  /** Functional type; drives stroke style + glyph. Default `line`. */
  kind?: CompositeLineKind;
  /**
   * Drawing style for the stored vertices. Absent → the composite's
   * `meta.defaultRouting` (itself defaulting to `straight`). See {@link LineRouting}.
   */
  routing?: LineRouting;
  /**
   * Ordered vertices of the polyline; at least two.
   * @minItems 2
   */
  vertices: LineVertexJson[];
  /**
   * Opaque consumer-owned metadata (e.g. ratings from an electrical model),
   * mirroring an element's `data`: roundtripped (deep-copied) but never read by
   * the library. Must be structured-cloneable.
   */
  data?: unknown;
  /**
   * The line's own name (e.g. `L-400 kV West-South 1`), drawn along the line by
   * the layout. Absent → no name label. Never empty.
   */
  name?: string;
  /** Where the name sits; absent → {@link DEFAULT_LINE_NAME_PLACEMENT}. Ignored without `name`. */
  namePlacement?: LineNamePlacement;
}

/**
 * A composite file: several diagrams placed on one canvas by reference, plus
 * manual lines between them. Children whose external connections share an id
 * are linked automatically.
 */
export interface CompositeDocumentJson {
  /**
   * Format version (currently 2).
   * @asType integer
   */
  version: number;
  kind: 'composite';
  meta: CompositeMeta;
  children: DiagramInstanceJson[];
  /** Manual lines. Optional on read (default `[]`); writers emit it. */
  lines: CompositeLineJson[];
  /** Transmission towers the lines attach to. Optional (default `[]`); writers omit it when empty. */
  towers?: CompositeTowerJson[];
}
