import {
  DEFAULT_LINE_NAME_PLACEMENT,
  normalizeQuarterTurn,
  type CompositeLineKind,
  type ExternalAssetKind,
  type ExternalDirection,
  type LabelAnchor,
  type LineNamePlacement,
  type LineNameSide,
  type LineRouting,
  type LineVertexJson
} from '@sld-kit/schema';
import { Connection } from '../elements/Connection';
import { connectionForExternalId, externalBranch } from '../elements/branch';
import { assetSymbolKey, externalEnd } from '../elements/endpoints';
import { SldDocument } from '../SldDocument';
import { Serializer } from '../serialization/Serializer';
import { SLD_LAYOUT, type SldLayoutConfig } from '../layout';
import { LayoutEngine, type DiagramLayout } from '../layout/LayoutEngine';
import { Transform2D } from '../layout/Transform2D';
import type { Point, Rect } from '../layout/geometry';
import { CompositeDocument } from './CompositeDocument';
import { CompositeLine } from './CompositeLine';
import { CompositeTower } from './CompositeTower';
import { isOrthogonalRouting, routePolyline } from './routing';
import { chordFrame } from './lineFrame';
import { DiagramInstance } from './DiagramInstance';
import { joinLegs, OrthogonalRouter, type RouteNode } from './OrthogonalRouter';
import type { Heading } from './avoid';
import {
  axisAt,
  barDir,
  planTowers,
  spaceAlong,
  spanKey,
  spanOffsets,
  towerGlyphBox,
  towerGroups,
  towerLayout,
  type TowerLayout,
  type TowerLineInput,
  type TowerPlan,
  type TowerRouteNode
} from './towerLayout';
import { laneOffsets, sideKey, type BundleMember } from './bundles';
import { PortResolver, feederKey } from './PortResolver';
import { SIDE_VECTORS, facingSide, rotateSide, type BoxSide, type Port } from './ports';
import {
  BOX_SIZE,
  DETAIL_SPREAD_GAP,
  CABLE_DASH_ARRAY,
  CURVE_RADIUS,
  DEMAND_LEAD_LENGTH,
  DEMAND_SYMBOL,
  HANGING_ASSETS,
  HANGING_LABEL_GAP,
  HANGING_STAGGER_ROWS,
  HANGING_STAGGER_STEP,
  HANGING_TAIL_LENGTH,
  TEXT_GROWTH_MAX_SIZE,
  LINE_LABEL_FONT_SIZE,
  LINE_LABEL_GLYPH_CLEARANCE,
  LINE_LABEL_LINE_HEIGHT,
  LINE_LABEL_OFFSET,
  LINE_LABEL_PAD,
  LINE_NAME_ALONG_FRACTION,
  LINE_NAME_FONT_SIZE,
  LINE_NAME_MAX_LINE_FRACTION,
  LINE_NAME_MIN_SCALE,
  LINE_NAME_OFFSET,
  PARALLEL_LANE_SPACING,
  TOWER_LANE_MAX_SPACING,
  TRANSFORMER_SYMBOL,
  TRANSFORMER3W_SYMBOL
} from './layout-constants';
import {
  arcMidpoint,
  nearestPointOn,
  offsetOrthogonal,
  pointAtArc,
  pointAtFraction,
  polylineLength,
  readableAngle,
  roomyPointAtFraction,
  segmentAngleDeg,
  segmentMidpoints,
  simplify
} from './polyline';
import {
  growthCaps,
  resolveLabelCollisions,
  resolveLabelGroups,
  type GrowableText,
  type LabelCandidate,
  type LabelGroup,
  type LabelObstacles,
  type TextSlot
} from './labelCollisions';
import { resolveFormat, type ElementFormat, type ElementFormatResolver, type FormatContext } from '../theme';
import {
  feederBoxCenter,
  layoutSectionBoxes,
  type BoxSectionsResolver,
  type SectionBox,
  type SectionTie
} from './sections';
import { removeOverlaps } from './arrange';

/** Fixed frame for an unresolved child, so it stays selectable and movable. */
export const PLACEHOLDER_FRAME = { width: 360, height: 240 } as const;

/**
 * Compact single-diagram layout used for box-mode children. It hides feeder
 * labels (box mode never shows them), so margins, stems and `externalLabelRoom`
 * shrink and the child frame hugs its connection tips — the box then wraps the
 * bus tightly while lines still anchor to the real, non-overlapping SLD tips.
 */
export const BOX_CHILD_LAYOUT: SldLayoutConfig = {
  ...SLD_LAYOUT,
  margin: 30,
  cellWidth: 74,
  cellHeight: 34,
  cellGapX: 16,
  cellGapY: 16,
  busBarRowHeight: 14,
  busBarThickness: 4,
  busBarOverhang: 10,
  positionBoxWidth: 56,
  positionBoxHeight: 28,
  externalStemLength: 16,
  arrowSize: 6,
  symbolSize: 12,
  externalLabelRoom: 8
};

/** Gap kept between the name label and the frame edge it hugs, in child-local units. */
export const NAME_LABEL_PAD = 6;

/** Name-label font size — larger than element labels, rendered bold, so the
 *  diagram name stands out from the position/bus/connection labels. */
export const NAME_LABEL_FONT_SIZE = 20;

export interface ChildLayout {
  instance: DiagramInstance;
  /** Child-local layout; null when the child is unresolved (placeholder). */
  layout: DiagramLayout | null;
  /** pivot = child layout center. */
  transform: Transform2D;
  /** Child-local frame: { 0, 0, size.width, size.height }. */
  frame: Rect;
  /** AABB of the rotated frame (selection, fit). */
  worldBounds: Rect;
  /** The 4 rotated corners (outline, rotation handle). */
  worldCorners: Point[];
  /**
   * Local flip (0 or 180) applied to every label so it stays aligned with the
   * rotated diagram yet never reads upside-down: 180 when the child sits in the
   * upside-down half turn, 0 otherwise. Labels ride with the child transform,
   * only flipping to be read from the other side. See `labelFlipDeg`.
   */
  labelAngleDeg: number;
  /**
   * Always-on identifying label: the resolved diagram's `meta.name`, or the
   * `libraryId` when unresolved so a placeholder frame stays identifiable.
   */
  name: string;
  /** Resolved geometry of the `name` label — anchor slot, extra rotation, size. */
  nameLabel: NameLabelLayout;
  /**
   * Box view only, when a `boxSections` resolver returned sections: the child's
   * boxes (child-local), side by side inside `frame`. Absent → one box over `frame`.
   */
  boxes?: SectionBox[];
  /** Box view only: muted ties between section boxes (child-local), e.g. an open coupler. */
  ties?: SectionTie[];
  /**
   * Box view only: this child is *expanded* (see `layout(doc, { expanded })`) —
   * drawn with its full detail layout, centred on where its box sits, with its
   * feeders attached at the drawing's tips instead of the box perimeter.
   */
  expanded?: boolean;
  /**
   * Detail view with `detailSpread` on: how far the overlap removal moved this
   * child from its home spot (its drawing centred on its box). Absent when it
   * didn't move. Adding it to the instance's `x`/`y` makes the displayed spot
   * the stored one (e.g. when a drag starts, so the child doesn't jump).
   */
  spreadOffset?: Point;
}

/** Per-call layout request (view state, not document state). */
export interface CompositeLayoutRequest {
  /**
   * Box view: instance ids to show **expanded** — their full detail drawing,
   * centred on their box, while every other child stays a box. Lets a UI open
   * one substation in place (e.g. to operate its switches). Ignored in detail view.
   */
  expanded?: Iterable<string>;
  /**
   * Detail view with `detailSpread` on: instance ids the overlap removal must
   * not move — e.g. the child being dragged, so it stays under the pointer
   * while its neighbours make room. Locked children (`DiagramInstance.locked`)
   * are always fixed, listed here or not.
   */
  fixed?: Iterable<string>;
  /**
   * Treat locked children as unlocked for this pass — for a clean-up that is
   * allowed to move them (e.g. `tidyCommand` with `includeLocked`). Off by
   * default: locked children are always fixed.
   */
  ignoreLocks?: boolean;
  /**
   * Lay out as box view (`true`) or detail view (`false`) for this pass,
   * whatever the document's `meta.boxMode` says (a view choice, not an edit).
   */
  boxMode?: boolean;
  /**
   * The children a view shows (e.g. after a filter); `null` / absent = all.
   * Detail view lays out **only** these: the rest take no part in the spread
   * or the routing, and every line touching one of them is left out (a line
   * still claims its feeders, as with `filterLayout`). It's also what
   * `maxDetailChildren` counts. Box view lays everything out (hide the rest in
   * place with `filterLayout`, so nothing moves).
   */
  visible?: Iterable<string> | null;
  /**
   * Box view: push the `expanded` drawings and their neighbours apart, so an
   * opened drawing never covers a box (e.g. drawings opening as a view zooms
   * in). Only children meeting `within` (e.g. the view, grown a little) may
   * move; the others hold still, so nothing far away jumps. Locked children
   * and `fixed` ids never move. `true` lets every child move. Ignored without
   * `expanded` children, and in detail view (see `detailSpread`).
   */
  spreadExpanded?: boolean | { within?: Rect };
}

/**
 * The most children a detail view lays out (see
 * {@link CompositeLayoutOptions.maxDetailChildren}): beyond that, a view is a
 * grid, and every drawing at once is noise, not detail.
 */
export const DEFAULT_MAX_DETAIL_CHILDREN = 100;

/**
 * The frozen layout state of one composite (see `CompositeLayoutOptions.freeze`):
 * each routed line's last route, and each detail drawing's last spread offset.
 */
interface FrozenState {
  /** Keyed `box:` / `detail:` + `line:<id>` / `link:<connectionId>`: the ports it was routed for, and the route. */
  routes: Map<string, { key: string; points: Point[] }>;
  /** Detail spread, keyed by instance id: the frame it was solved for, and its offset. */
  spread: Map<string, { rect: string; offset: Point }> | null;
}

/** Everything a `ChildLayout` shows, besides its instance and drawing (compared by identity). */
function childKey(c: ChildLayout): string {
  return JSON.stringify([
    c.transform.toSvgTransform(),
    c.frame,
    c.worldBounds,
    c.labelAngleDeg,
    c.name,
    c.nameLabel,
    c.boxes ?? null,
    c.ties ?? null,
    c.expanded ?? false,
    c.spreadOffset ?? null,
    c.instance.locked
  ]);
}

/** Everything a `CompositeLineLayout` shows, besides its `CompositeLine` (compared by identity). */
function lineKey(ln: CompositeLineLayout): string {
  const { line, ...drawn } = ln;
  // The line mutates in place (commands): its own fields go in by value.
  return JSON.stringify([drawn, line.kind, line.routing, line.name, line.namePlacement, line.data]);
}

/** Everything a `TowerLayout` shows, besides its `CompositeTower` (compared by identity). */
function towerKey(t: TowerLayout): string {
  const { tower, ...drawn } = t;
  // The tower mutates in place (commands): its own fields go in by value.
  return JSON.stringify([drawn, tower.toJSON()]);
}

type Shared<T> = Map<string, { key: string; item: T }>;

/** Last pass's layouts of one composite, by id (see `CompositeLayoutEngine.share`). */
interface SharedLayouts {
  children: Shared<ChildLayout>;
  lines: Shared<CompositeLineLayout>;
  links: Shared<CompositeLink>;
  hangers: Shared<HangingTieLayout>;
  towers: Shared<TowerLayout>;
}

/** Last pass's object for `id` when it came out the same (`key`, plus `same`), else `item`; recorded in `next`. */
function keep<T>(
  previous: Shared<T> | undefined,
  next: Shared<T>,
  id: string,
  key: string,
  item: T,
  same: (old: T) => boolean
): T {
  const hit = previous?.get(id);
  const kept = hit && hit.key === key && same(hit.item) ? hit.item : item;
  next.set(id, { key, item: kept });
  return kept;
}

/** Where `makeChildLayout` puts a child's frame relative to its instance position. */
interface ChildPlacement {
  /** Centre the frame on a box of this size at the instance position (instead of at its top-left). */
  centreOn?: { width: number; height: number };
  /** Flag the child as expanded in place (box view). */
  expanded?: boolean;
  /** Extra world translation (the detail spread's offset). */
  shift?: Point;
}

/**
 * Placement of a child's `name` label, in child-local coordinates. Drawn inside
 * the child's transform (so it rides the child's rotation) and additionally
 * rotated by `rotation` about `(x, y)`: the user's quarter-turn `labelDirection`
 * plus a `{0, 180}` readability flip so the text never reads upside-down.
 */
export interface NameLabelLayout {
  x: number;
  y: number;
  /** SVG `text-anchor` for the chosen slot (left→start, center→middle, right→end). */
  textAnchor: 'start' | 'middle' | 'end';
  /** Extra rotation about `(x, y)`, in degrees: `labelDirection` + readability flip. */
  rotation: number;
  fontSize: number;
}

/**
 * Resolve a name label to a placement that stays **inside** the child's frame at
 * any rotation. Slots are semantic to the child's own frame (they ride its
 * rotation); `direction` (quarter turns) plus a `{0, 180}` readability flip give
 * the on-screen rotation. Because the frame and label rotate together, staying
 * inside is a purely local problem: the anchor is pinned to the slot's edge and
 * the `text-anchor` is chosen so the text grows *into* the frame rather than out
 * of the corner. (Very long names may still overflow the far edge, exactly as a
 * horizontal label does today.)
 */
export function resolveNameLabelLayout(
  frame: Rect,
  anchor: LabelAnchor,
  direction: number,
  angleDeg: number
): NameLabelLayout {
  const fontSize = NAME_LABEL_FONT_SIZE;
  const capH = fontSize; // generous cap height incl. padding
  const desc = fontSize * 0.25; // descender / far-side breathing room
  const pad = NAME_LABEL_PAD;
  const ix = NAME_LABEL_PAD + 2; // slightly larger horizontal inset for left/right slots

  const dir = normalizeQuarterTurn(direction);
  const rotation = (dir + labelFlipDeg(angleDeg + dir)) % 360; // 0 | 90 | 180 | 270

  const hpos = anchor.endsWith('left') ? 'left' : anchor.endsWith('right') ? 'right' : 'center';
  const vpos = anchor.startsWith('top') ? 'top' : anchor.startsWith('bottom') ? 'bottom' : 'center';

  // Advance (text flow for anchor `start`) and up (baseline→cap) unit vectors
  // after applying `rotation`, in the child-local axes (y points down).
  const A = ({ 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const)[rotation as 0 | 90 | 180 | 270];
  const U = ({ 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] } as const)[rotation as 0 | 90 | 180 | 270];

  const left = frame.x;
  const right = frame.x + frame.width;
  const topY = frame.y;
  const botY = frame.y + frame.height;
  const midX = (left + right) / 2;
  const midY = (topY + botY) / 2;

  // Pin the anchor along the text's advance axis (grow inward from the slot's
  // edge, or centered when the slot is centered on that axis) and center/inset
  // it along the perpendicular cap axis.
  let x: number;
  let y: number;
  let textAnchor: 'start' | 'middle' | 'end';

  if (A[1] === 0) {
    // Horizontal text: advance along x (pinned by hpos), caps along y (by vpos).
    if (hpos === 'left') {
      textAnchor = A[0] > 0 ? 'start' : 'end';
      x = left + ix;
    } else if (hpos === 'right') {
      textAnchor = A[0] > 0 ? 'end' : 'start';
      x = right - ix;
    } else {
      textAnchor = 'middle';
      x = midX;
    }

    if (vpos === 'top') y = topY + pad + (U[1] < 0 ? capH : desc);
    else if (vpos === 'bottom') y = botY - pad - (U[1] > 0 ? capH : desc);
    else y = midY - (U[1] * capH) / 2;
  } else {
    // Vertical text: advance along y (pinned by vpos), caps along x (by hpos).
    if (vpos === 'top') {
      textAnchor = A[1] > 0 ? 'start' : 'end';
      y = topY + pad;
    } else if (vpos === 'bottom') {
      textAnchor = A[1] > 0 ? 'end' : 'start';
      y = botY - pad;
    } else {
      textAnchor = 'middle';
      y = midY;
    }

    if (hpos === 'left') x = left + ix + (U[0] > 0 ? desc : capH);
    else if (hpos === 'right') x = right - ix - (U[0] > 0 ? capH : desc);
    else x = midX - (U[0] * capH) / 2;
  }

  return { x, y, textAnchor, rotation, fontSize };
}

/**
 * Local label flip keeping text aligned with the diagram axis but never
 * upside-down: 180° when the child's angle falls in the upside-down half
 * `(90, 270)`, else 0°. The label's on-screen orientation is therefore
 * `childAngle + labelAngleDeg`, i.e. always on the diagram's own axis.
 */
export function labelFlipDeg(angleDeg: number): number {
  const a = ((angleDeg % 360) + 360) % 360;
  return a > 90 && a < 270 ? 180 : 0;
}

export interface CompositeLink {
  /** The shared connection id that created the link. */
  connectionId: string;
  a: { instanceId: string; point: Point };
  b: { instanceId: string; point: Point };
  /** Polyline (v1: two points). */
  points: Point[];
  /** Box view only: `transformer` / `transformer3w` when either feeder leads to one. Absent for a plain link. */
  kind?: CompositeLineKind;
  /**
   * Box view only: the transformer glyph at the link's midpoint, since boxes
   * don't draw their feeders' own. Absent when an opened end's drawing shows it.
   */
  glyph?: LineGlyph;
  /**
   * Set only for `curved` routing: draw each bend as a circular arc of this
   * radius (pass it to `connectionPath`). `points` stay the sharp polyline.
   */
  cornerRadius?: number;
}

type Ref = { instanceId: string; connectionId: string };

/** Resolve child `Connection`s (with their owning document) from `(instanceId, connectionId)` references. */
/** Each children list's children by instance id, built once per list (views format every line every render). */
const childrenById = new WeakMap<readonly ChildLayout[], Map<string, ChildLayout>>();

function childById(children: readonly ChildLayout[], instanceId: string): ChildLayout | undefined {
  let byId = childrenById.get(children);
  if (!byId) {
    byId = new Map(children.map((c) => [c.instance.id, c]));
    childrenById.set(children, byId);
  }
  return byId.get(instanceId);
}

function connectionRefs(refs: Ref[], children: ChildLayout[]): { conn: Connection; doc: SldDocument }[] {
  const out: { conn: Connection; doc: SldDocument }[] = [];
  for (const { instanceId, connectionId } of refs) {
    const doc = childById(children, instanceId)?.instance.resolved;
    // A link / anchor id is an external id: a feeder's own id or a three-winding branch id.
    const el = doc ? connectionForExternalId(doc, connectionId) : undefined;
    if (doc && el) out.push({ conn: el, doc });
  }
  return out;
}

/** The external ids a connection exposes: its own id, plus a three-winding branch id. */
function externalIdsOf(conn: Connection): string[] {
  const branch = externalBranch(conn);
  return branch ? [conn.id, branch.id] : [conn.id];
}

/** Resolve child `Connection`s from `(instanceId, connectionId)` references. */
function connectionsFor(refs: Ref[], children: ChildLayout[]): Connection[] {
  return connectionRefs(refs, children).map((r) => r.conn);
}

const linkRefs = (link: CompositeLink): Ref[] => [
  { instanceId: link.a.instanceId, connectionId: link.connectionId },
  { instanceId: link.b.instanceId, connectionId: link.connectionId }
];

const lineRefs = (line: CompositeLine): Ref[] =>
  line.vertices.flatMap((v) =>
    v.kind === 'anchor' ? [{ instanceId: v.instanceId, connectionId: v.connectionId }] : []
  );

/** First format {@link resolveFormat} yields across the backing connections (each with its own document). */
function firstResolved(
  refs: Ref[],
  children: ChildLayout[],
  resolve?: ElementFormatResolver | null,
  theme?: FormatContext['theme']
) {
  for (const { conn, doc } of connectionRefs(refs, children)) {
    const fmt = resolveFormat(conn, resolve, { doc, theme });
    if (fmt) return fmt;
  }
  return undefined;
}

/**
 * The format of an **auto-link**: the first of its backing child connections
 * that the consumer's resolver formats — or, failing that, the default
 * open-connection look when either end touches an open position. Shared by the
 * canvas (both adapters) and the exporter, so screen and export agree.
 */
export function linkFormat(
  link: CompositeLink,
  children: ChildLayout[],
  resolve?: ElementFormatResolver | null,
  theme?: FormatContext['theme']
): ElementFormat | undefined {
  return firstResolved(linkRefs(link), children, resolve, theme);
}

/** The format of a box-view **hanging tie**, from its child feeder (see {@link linkFormat}). */
export function hangerFormat(
  hanger: HangingTieLayout,
  children: ChildLayout[],
  resolve?: ElementFormatResolver | null,
  theme?: FormatContext['theme']
): ElementFormat | undefined {
  return firstResolved(
    [{ instanceId: hanger.instanceId, connectionId: hanger.connectionId }],
    children,
    resolve,
    theme
  );
}

/**
 * Where a renderer draws an auto-link's node dots: every vertex of a sharp link,
 * but only the two ends of a `curved` one — its rounded bends leave the sharp
 * vertices off the drawn line. Shared by both adapters and the exporter.
 */
export function linkNodeDots(link: CompositeLink): Point[] {
  const pts = link.points;
  return link.cornerRadius && pts.length > 2 ? [pts[0], pts[pts.length - 1]] : pts;
}

/** The format of a **manual line**, from the child connections it anchors to (see {@link linkFormat}). */
export function lineFormat(
  line: CompositeLine,
  children: ChildLayout[],
  resolve?: ElementFormatResolver | null,
  theme?: FormatContext['theme']
): ElementFormat | undefined {
  return firstResolved(lineRefs(line), children, resolve, theme);
}

/**
 * The child `Connection`s behind an **auto-link** — both children share the
 * link's `connectionId`. Purely structural (no styling policy): a consumer runs
 * its own `resolveElementFormat` over these (see `firstFormat`) to style the
 * tie-line, so tagging *either* diagram is enough without the core knowing what
 * the tag means.
 */
export function linkConnections(link: CompositeLink, children: ChildLayout[]): Connection[] {
  return connectionsFor(linkRefs(link), children);
}

/**
 * The child `Connection`s a **hand-drawn manual line** anchors to. Its `anchor`
 * vertices reference the same shared `connectionId` (which also suppresses the
 * auto-link). A line with only free `point` vertices returns `[]`.
 */
export function lineConnections(line: CompositeLine, children: ChildLayout[]): Connection[] {
  return connectionsFor(lineRefs(line), children);
}

/** A structural glyph placed on a line: a `SymbolRegistry` key + a placement. */
export interface LineGlyph {
  /** `SymbolRegistry` key, e.g. `external:transformer` / `external:demand`. */
  key: string;
  /** Centre of the glyph box, in world coordinates. */
  at: Point;
  /** Orientation of the local segment the glyph sits on, in degrees. */
  angleDeg: number;
}

export interface CompositeLineLayout {
  line: CompositeLine;
  /**
   * Resolved world polyline. `point` vertices pass through; `anchor` vertices
   * resolve to their child's connection tip. Anchors that can't be resolved are
   * dropped; a line with fewer than two resolvable vertices is omitted entirely.
   */
  points: Point[];
  /** Functional type, mirrored from the line for renderers/exporters. */
  kind: CompositeLineKind;
  /** Structural default dash pattern for the kind (`cable` → dashed); else undefined. */
  dashArray?: string;
  /**
   * The transformer glyph at the polyline's arc-length midpoint — two circles
   * for `kind === 'transformer'`, three for `'transformer3w'`; absent otherwise.
   */
  glyph?: LineGlyph;
  /**
   * The demand triangle at the line's free (non-anchored) end, pointing outward —
   * present only for `kind === 'demand'` with a resolvable free end.
   */
  terminus?: LineGlyph;
  /** Stacked text label beside the line — present only when the `lineLabels` resolver returns rows. */
  label?: LineLabelLayout;
  /** The line's own name (`CompositeLine.name`), placed per its `namePlacement` — present only when named. */
  nameLabel?: LineNameLayout;
  /**
   * Set only when the collision pass moved `label` off its default slot (the
   * arc midpoint, above / right): where it went instead.
   */
  labelSlot?: TextSlot;
  /**
   * Set only when the collision pass moved the name off its stored
   * `namePlacement`: the arc fraction (reading order) and side it went to, and
   * for a callout its `offset` from the line.
   * {@link lineNameLayout} honours it, so a zoom-aware re-placement keeps it.
   */
  nameSlot?: { fraction: number; side: LineNameSide; offset?: number };
  /**
   * Set only for `curved` routing: draw each bend as a circular arc of this
   * radius (pass it to `connectionPath`). `points` stay the sharp polyline, so
   * glyphs, labels and handles sit exactly where they do for `orthogonal`.
   */
  cornerRadius?: number;
  /**
   * Where an editor draws the line's handles, present when every vertex
   * resolves. `vertices[i]` is vertex `i`'s world point (an anchor's attach
   * point, a bend's position), and `segments[i]` a point on the drawn line
   * between vertex `i` and `i + 1` (where "add a bend" goes). Use these, not
   * `points`: an `orthogonal` or `curved` route has corners of its own, so its
   * `points` don't map 1:1 to the vertices. Convert a dragged bend back with
   * `lineChordFrame(line.vertices, handles.vertices)` to store it as `rel`.
   * `betweenTowers[i]` is true when vertices `i` and `i + 1` are both towers:
   * that stretch's route belongs to the towers (move them to re-route it), so
   * an editor offers no bend there.
   */
  handles?: LineHandles;
}

/** See {@link CompositeLineLayout.handles}. */
export interface LineHandles {
  vertices: Point[];
  segments: Point[];
  betweenTowers: boolean[];
}

/**
 * A line's resolved text label: rows of horizontal text (never rotated, like
 * the reference drawings) beside the line's arc-length midpoint — to the right
 * of a vertical run, centred above a horizontal one — plus a backing box.
 * Renderers draw `box` then each row at its baseline; nothing to compute.
 */
export interface LineLabelLayout {
  rows: { text: string; x: number; y: number }[];
  textAnchor: 'start' | 'middle';
  fontSize: number;
  /** Backing box (world), sized from an estimated text width. */
  box: Rect;
  /** Present only for a callout (a label set away from its line): the leader back to it. */
  leader?: TextLeader;
}

/**
 * The leader of a callout: a text the collision pass set away from its line
 * (no clear spot beside it, e.g. a line sandwiched in a tight parallel group).
 * Renderers draw `points` as a thin, subtle stroke and a small dot at `dot`,
 * the point on the text's own line it belongs to.
 */
export interface TextLeader {
  points: Point[];
  dot: Point;
}

/**
 * Consumer hook turning a line into label rows (e.g. `['510/575', '455/370']`
 * formatted from `line.data`). Core never interprets the values — `null`,
 * `undefined` or `[]` means no label ("exceptions are the norm").
 */
export type LineLabelResolver = (line: CompositeLine) => readonly string[] | null | undefined;

/**
 * Place label rows beside a polyline (see {@link LineLabelLayout}): by default
 * at its arc-length midpoint, above a horizontal run or right of a vertical one.
 * `slot` moves it to another `fraction` of the arc length (in point order),
 * the other side (`side: -1`: below / left) and/or out as a callout (`offset`,
 * adding a {@link TextLeader}), as the collision pass does.
 */
export function placeLineLabel(
  points: Point[],
  rows: readonly string[],
  clearance = 0,
  slot: TextSlot = DEFAULT_LABEL_SLOT,
  /** Rows' font size (world units); the row pitch and padding scale with it, the gap to the line doesn't. */
  fontSize: number = LINE_LABEL_FONT_SIZE
): LineLabelLayout | null {
  if (rows.length === 0) return null;
  const mid = slot.fraction === DEFAULT_LABEL_SLOT.fraction ? arcMidpoint(points) : arcPointAt(points, slot.fraction);
  if (!mid) return null;
  const rad = (mid.angleDeg * Math.PI) / 180;
  const horizontal = Math.abs(Math.cos(rad)) >= Math.abs(Math.sin(rad));
  const flipped = slot.side === -1;
  const k = fontSize / LINE_LABEL_FONT_SIZE;
  const lh = LINE_LABEL_LINE_HEIGHT * k;
  const pad = LINE_LABEL_PAD * k;
  const width = Math.max(...rows.map((r) => r.length)) * fontSize * 0.6;
  const height = rows.length * lh;
  const offset = slot.offset ?? 0;
  const gap = LINE_LABEL_OFFSET + pad + clearance + offset;
  // Block top-left (text area, before padding).
  const left = horizontal ? mid.at.x - width / 2 : flipped ? mid.at.x - gap - width : mid.at.x + gap;
  const top = horizontal ? (flipped ? mid.at.y + gap : mid.at.y - gap - height) : mid.at.y - height / 2;
  const x = horizontal ? mid.at.x : left;
  // Baseline of row i: centred in its row pitch (≈0.35em below the row centre).
  const baseline = (i: number) => top + i * lh + lh / 2 + fontSize * 0.35;
  const box = { x: left - pad, y: top - pad, width: width + 2 * pad, height: height + 2 * pad };
  const label: LineLabelLayout = {
    rows: rows.map((text, i) => ({ text, x, y: baseline(i) })),
    textAnchor: horizontal ? 'middle' : 'start',
    fontSize,
    box
  };
  if (offset > 0) {
    // A callout: a straight leader from the line to the box's near edge.
    const end = horizontal
      ? { x: mid.at.x, y: flipped ? box.y : box.y + box.height }
      : { x: flipped ? box.x + box.width : box.x, y: mid.at.y };
    label.leader = { points: [mid.at, end], dot: mid.at };
  }
  return label;
}

/** A label's default slot: the arc-length midpoint, above / right of the line. */
const DEFAULT_LABEL_SLOT: TextSlot = { fraction: 0.5, side: 1 };

/** Point at `fraction` of the arc length with its segment angle (like `arcMidpoint`). */
function arcPointAt(points: Point[], fraction: number): { at: Point; angleDeg: number } | null {
  const p = pointAtFraction(points, fraction);
  return p ? { at: p.at, angleDeg: (Math.atan2(p.dy, p.dx) * 180) / Math.PI } : null;
}

/**
 * A line's resolved name label. Renderers draw one `<text>` at `(x, y)` (its
 * baseline origin) with `textAnchor`, rotated by `rotation` degrees about
 * `(x, y)` — nothing to compute. `rotation` is always in `[-100, 80)` (see
 * `readableAngle`), so the name reads left→right — bottom→top on a (near-)
 * vertical run — whichever way the line was drawn.
 */
export interface LineNameLayout {
  text: string;
  x: number;
  y: number;
  /** Rotation about `(x, y)`, degrees: 0 for `horizontal`, else along/across the line. */
  rotation: number;
  textAnchor: 'start' | 'middle' | 'end';
  fontSize: number;
  /**
   * The largest size this name may take on its line — where its estimated width
   * reaches {@link LINE_NAME_MAX_LINE_FRACTION} of the line's longest straight
   * run (never below `fontSize`). A zoom-aware renderer grows the name up to it
   * and no further (see {@link readableLineNameSize}).
   */
  maxFontSize: number;
  /** World AABB of the (estimated) rotated text — for bounds/fit, not hit-testing. */
  box: Rect;
  /** Present only for a callout (a name set away from its line): the leader back to it. */
  leader?: TextLeader;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Estimated advance of one character, in ems (no DOM to measure in; errs wide). */
const NAME_CHAR_WIDTH = 0.6;

/**
 * The font size at which `text` is {@link LINE_NAME_MAX_LINE_FRACTION} (or
 * `fraction`) of the polyline's longest straight run — bends are ignored, so a
 * name always fits on one run. `0` for an empty name or a degenerate line.
 */
export function lineNameFitSize(points: Point[], text: string, fraction: number = LINE_NAME_MAX_LINE_FRACTION): number {
  if (!text) return 0;
  let longest = 0;
  for (let i = 1; i < points.length; i++) {
    longest = Math.max(longest, Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return (fraction * longest) / (text.length * NAME_CHAR_WIDTH);
}

/**
 * A line name's layout size: `baseSize`, shrunk so the name never exceeds
 * {@link LINE_NAME_MAX_LINE_FRACTION} of its line's longest straight run, but
 * never below `baseSize × LINE_NAME_MIN_SCALE` — on a very short line the name
 * overhangs rather than becoming unreadable.
 */
export function fittedLineNameSize(points: Point[], text: string, baseSize: number = LINE_NAME_FONT_SIZE): number {
  return Math.max(Math.min(baseSize, lineNameFitSize(points, text)), baseSize * LINE_NAME_MIN_SCALE);
}

/**
 * Place a line's name. Everything is measured in the line's **reading frame** —
 * the polyline walked left→right (bottom→top when vertical), regardless of
 * vertex order — so swapping the two diagrams a line joins re-derives the same
 * visual spot and keeps the text readable:
 *
 *  - `along` picks the point at 20% / 50% / 80% of the arc length in reading order,
 *    slid onto the nearest segment long enough to hold the name (so it never sits
 *    on a short jog of an orthogonal route);
 *  - `side` picks the normal pointing *above* the text read along the local
 *    segment (up on a horizontal run, left on a vertical one) or its opposite;
 *  - `orientation` rotates the text along the segment (`parallel`), across it
 *    (`perpendicular`) or not at all (`horizontal`).
 *
 * The text keeps `LINE_NAME_OFFSET + clearance` between the stroke and its
 * nearest edge (pass `clearance` to clear a glyph at that point). Text width is
 * estimated (no DOM), so a `parallel` name is centred on its point while the
 * other orientations anchor the edge nearest the line, keeping the gap exact.
 *
 * `fontSize` (world units, default {@link LINE_NAME_FONT_SIZE}) scales the name
 * and its gap together, so a larger name keeps the same proportions — what a
 * zoom-aware renderer passes (see {@link readableLineNameSize}). It is used as
 * given; the layout picks it with {@link fittedLineNameSize}.
 */
export function placeLineName(
  points: Point[],
  text: string,
  placement: LineNamePlacement = DEFAULT_LINE_NAME_PLACEMENT,
  clearance = 0,
  fontSize: number = LINE_NAME_FONT_SIZE,
  /** Arc fraction (reading order) overriding `placement.along` — a collision-resolved slot. */
  fraction?: number,
  /** Extra distance from the line for a callout; > 0 adds a {@link TextLeader} back to it. */
  offset = 0
): LineNameLayout | null {
  if (!text || points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const cdx = last.x - first.x;
  const cdy = last.y - first.y;
  // Reading order: left→right; a vertical chord reads bottom→top.
  const reversed = Math.abs(cdx) > 1e-6 ? cdx < 0 : cdy > 0;
  const reading = reversed ? [...points].reverse() : points;

  const w = text.length * fontSize * NAME_CHAR_WIDTH;
  const h = fontSize;
  const lineGap = (LINE_NAME_OFFSET * fontSize) / LINE_NAME_FONT_SIZE;
  // Sit on a segment with room for the name (never on a short orthogonal jog):
  // its full length when it runs along the line, a few gaps' worth otherwise.
  const need = placement.orientation === 'parallel' ? w + 2 * lineGap : 4 * lineGap;
  const at = roomyPointAtFraction(reading, fraction ?? LINE_NAME_ALONG_FRACTION[placement.along], need);
  if (!at) return null;

  const toRad = Math.PI / 180;
  const segDeg = (Math.atan2(at.dy, at.dx) * 180) / Math.PI;
  // "Above" = the up vector of text read along the local segment.
  const along = readableAngle(segDeg) * toRad;
  const above = { x: Math.sin(along), y: -Math.cos(along) };
  const n = placement.side === 'above' ? above : { x: -above.x, y: -above.y };

  const rotation =
    placement.orientation === 'horizontal'
      ? 0
      : placement.orientation === 'perpendicular'
        ? readableAngle(segDeg + 90)
        : readableAngle(segDeg);
  const r = rotation * toRad;
  const adv = { x: Math.cos(r), y: Math.sin(r) }; // text advance
  const up = { x: Math.sin(r), y: -Math.cos(r) }; // baseline → cap

  const gap = lineGap + clearance + offset;
  const advN = adv.x * n.x + adv.y * n.y;
  const upN = Math.abs(up.x * n.x + up.y * n.y);

  // Mostly-across-the-line text anchors its near edge at the gap (exact even if
  // the width estimate is off); mostly-along text is centred on its point.
  const centred = Math.abs(advN) < 0.5;
  const reach = gap + (upN * h) / 2 + (centred ? (Math.abs(advN) * w) / 2 : 0);
  const textAnchor: LineNameLayout['textAnchor'] = centred ? 'middle' : advN > 0 ? 'start' : 'end';
  const q = { x: at.at.x + n.x * reach, y: at.at.y + n.y * reach }; // text centre (cap axis) at the anchor
  // Baseline sits ≈0.35em below the glyph centre, along the text's own up axis.
  const x = q.x - up.x * fontSize * 0.35;
  const y = q.y - up.y * fontSize * 0.35;

  // Estimated rotated text rect → world AABB.
  const a0 = textAnchor === 'start' ? 0 : textAnchor === 'end' ? -w : -w / 2;
  const corners = [a0, a0 + w].flatMap((s) =>
    [-h / 2, h / 2].map((u) => ({ x: q.x + adv.x * s + up.x * u, y: q.y + adv.y * s + up.y * u }))
  );
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);

  const layout: LineNameLayout = {
    text,
    x: round2(x),
    y: round2(y),
    rotation: round2(rotation) || 0,
    textAnchor,
    fontSize,
    maxFontSize: Math.max(fontSize, lineNameFitSize(points, text)),
    box: { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY }
  };
  if (offset > 0) {
    // A callout: a straight leader from the line to the text's near edge.
    const end = { x: at.at.x + n.x * gap, y: at.at.y + n.y * gap };
    layout.leader = { points: [at.at, end], dot: at.at };
  }
  return layout;
}

/**
 * (Re-)place a laid-out line's name at `fontSize` — exactly what the layout does
 * (same placement, same transformer-glyph clearance), at another size. Lets a
 * renderer resize names with the zoom without re-running the whole layout.
 * Without `fontSize`, the layout size: {@link fittedLineNameSize} of the default
 * {@link LINE_NAME_FONT_SIZE}. `null` when the line has no name.
 */
export function lineNameLayout(line: CompositeLineLayout, fontSize?: number): LineNameLayout | null {
  const { name, namePlacement } = line.line;
  if (!name) return null;
  const stored = namePlacement ?? DEFAULT_LINE_NAME_PLACEMENT;
  // A collision-resolved slot (see `nameSlot`) moves the name off its stored spot.
  const slot = line.nameSlot;
  const placement = slot ? { ...stored, side: slot.side } : stored;
  const atMiddle = slot ? slot.fraction === LINE_NAME_ALONG_FRACTION.middle : placement.along === 'middle';
  const clearance = line.glyph && atMiddle ? LINE_LABEL_GLYPH_CLEARANCE : 0;
  const size = fontSize ?? fittedLineNameSize(line.points, name);
  return placeLineName(line.points, name, placement, clearance, size, slot?.fraction, slot?.offset ?? 0);
}

/**
 * (Re-)place a laid-out line's rating rows at `fontSize`, in the slot the layout
 * chose for them (`labelSlot`, callout and leader included): what a zoom-aware
 * canvas uses to grow them (see {@link readableTexts}). `null` when the line has
 * no label.
 */
export function lineLabelLayout(line: CompositeLineLayout, fontSize?: number): LineLabelLayout | null {
  const label = line.label;
  if (!label) return null;
  const slot = line.labelSlot ?? DEFAULT_LABEL_SLOT;
  const clearance = line.glyph && slot.fraction === DEFAULT_LABEL_SLOT.fraction ? LINE_LABEL_GLYPH_CLEARANCE : 0;
  return placeLineLabel(
    line.points,
    label.rows.map((r) => r.text),
    clearance,
    slot,
    fontSize ?? label.fontSize
  );
}

/**
 * (Re-)place a hanging tie's label at `fontSize` beyond its glyph, keeping the
 * side and alignment the layout chose (staggering included): what a zoom-aware
 * canvas uses to grow it. `null` when the tie has no label.
 */
export function hangingLabelLayout(h: HangingTieLayout, fontSize?: number): HangingTieLabel | null {
  if (!h.label || h.points.length < 2) return null;
  const start = h.points[0];
  const end = h.points[h.points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const side: BoxSide = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  const align = side === 'up' || side === 'down' ? h.label.textAnchor : 'middle';
  const size = fontSize ?? h.label.fontSize ?? SLD_LAYOUT.labelFontSize;
  return hangingLabel(h.label.text, end, side, align, size, hangingReach(h));
}

/** How far past its lead's end a hanging tie draws: half its glyph, or its arrowhead. */
function hangingReach(h: Pick<HangingTieLayout, 'arrow'>): number {
  return h.arrow ? SLD_LAYOUT.arrowSize : SLD_LAYOUT.symbolSize / 2;
}

/**
 * The world size a zoom-aware renderer draws a placed name at: grown so it is at
 * least `minPx` on screen (readable from afar), but never past its line's
 * `maxFontSize` (never wider than {@link LINE_NAME_MAX_LINE_FRACTION} of its
 * line), and never below its layout size (in sync with the drawing up close).
 * Falls back to the layout size when the scale is unknown (e.g. SSR).
 */
export function readableLineNameSize(label: LineNameLayout, pxPerUnit: number, minPx: number): number {
  if (!(pxPerUnit > 0) || !Number.isFinite(pxPerUnit)) return label.fontSize;
  return Math.min(label.maxFontSize, Math.max(label.fontSize, minPx / pxPerUnit));
}

/**
 * A hanging tie's label, just beyond its glyph (or arrowhead, see
 * {@link hangingReach}) along the lead: centred above or
 * below a vertical lead, left- or right-aligned past a horizontal one. On a
 * vertical lead, `align` can lean the label to one side instead: `start` runs
 * it rightward from the glyph's left edge, `end` leftward from its right edge
 * (what a crowded side's staggered labels use, so each spans only the leads on
 * one side of its own).
 */
function hangingLabel(
  text: string,
  end: Point,
  side: BoxSide,
  align: 'middle' | 'start' | 'end' = 'middle',
  fontSize: number = SLD_LAYOUT.labelFontSize,
  past: number = SLD_LAYOUT.symbolSize / 2
): HangingTieLabel {
  const reach = past + HANGING_LABEL_GAP;
  const fs = fontSize;
  const half = SLD_LAYOUT.symbolSize / 2;
  const x = align === 'start' ? end.x - half : align === 'end' ? end.x + half : end.x;
  // Only a resized label carries its size; the layout size stays implicit.
  const size = fs === SLD_LAYOUT.labelFontSize ? {} : { fontSize: fs };
  if (side === 'up') return { text, at: { x, y: end.y - reach }, textAnchor: align, ...size };
  if (side === 'down') return { text, at: { x, y: end.y + reach + fs * 0.8 }, textAnchor: align, ...size };
  if (side === 'right') return { text, at: { x: end.x + reach, y: end.y + fs * 0.35 }, textAnchor: 'start', ...size };
  return { text, at: { x: end.x - reach, y: end.y + fs * 0.35 }, textAnchor: 'end', ...size };
}

/** Estimated extent of a hanging tie's label (no DOM to measure in), for bounds. */
function hangingLabelBox(label: HangingTieLabel): Rect {
  const fs = label.fontSize ?? SLD_LAYOUT.labelFontSize;
  const width = label.text.length * fs * 0.62;
  const left =
    label.textAnchor === 'start'
      ? label.at.x
      : label.textAnchor === 'end'
        ? label.at.x - width
        : label.at.x - width / 2;
  return { x: left, y: label.at.y - fs, width, height: fs * 1.25 };
}

/** The room a line text keeps around a glyph (transformer, demand, a hanging tie's asset). */
function textGlyphBox(g: LineGlyph): Rect {
  const r = LINE_LABEL_GLYPH_CLEARANCE;
  return { x: g.at.x - r, y: g.at.y - r, width: 2 * r, height: 2 * r };
}

/** What a hanging tie draws besides its lead and label: its glyph, and its arrowhead when it has one. */
function hangerGlyphBoxes(h: Pick<HangingTieLayout, 'terminus' | 'arrow'>): Rect[] {
  const boxes = h.terminus ? [textGlyphBox(h.terminus)] : [];
  if (h.arrow) {
    const size = SLD_LAYOUT.arrowSize;
    const a = (h.arrow.angle * Math.PI) / 180;
    const c = { x: h.arrow.at.x - (Math.cos(a) * size) / 2, y: h.arrow.at.y - (Math.sin(a) * size) / 2 };
    boxes.push({ x: c.x - size / 2, y: c.y - size / 2, width: size, height: size });
  }
  return boxes;
}

/** The non-text things line texts keep clear of: child boxes, line glyphs and every line / link. */
function textObstacleParts(lines: CompositeLineLayout[], links: CompositeLink[], children: ChildLayout[]) {
  const childRects: Rect[] = [];
  for (const child of children) {
    if (child.boxes?.length) {
      for (const box of child.boxes) {
        const corners = child.transform.applyRect(box.frame);
        const xs = corners.map((c) => c.x);
        const ys = corners.map((c) => c.y);
        childRects.push({
          x: Math.min(...xs),
          y: Math.min(...ys),
          width: Math.max(...xs) - Math.min(...xs),
          height: Math.max(...ys) - Math.min(...ys)
        });
      }
    } else childRects.push(child.worldBounds);
  }
  const lineGlyphs: Rect[] = [];
  for (const l of lines) for (const g of [l.glyph, l.terminus]) if (g) lineGlyphs.push(textGlyphBox(g));
  for (const l of links) if (l.glyph) lineGlyphs.push(textGlyphBox(l.glyph));
  const linePolylines = [...lines.map((l) => l.points), ...links.map((l) => l.points)];
  return { childRects, lineGlyphs, linePolylines };
}

/**
 * Everything but the texts themselves: boxes, glyphs, lines, links and hanging
 * ties (each tie's lead, glyph and arrowhead tagged with its feeder, so its own
 * label never collides with them).
 */
function staticTextObstacles(
  lines: CompositeLineLayout[],
  links: CompositeLink[],
  hangers: HangingTieLayout[],
  children: ChildLayout[]
): LabelObstacles {
  const { childRects, lineGlyphs, linePolylines } = textObstacleParts(lines, links, children);
  const owner = (h: HangingTieLayout) => feederKey(h.instanceId, h.connectionId);
  const hangerRects = hangers.flatMap((h) => hangerGlyphBoxes(h).map((rect) => ({ rect, owner: owner(h) })));
  return {
    polylines: [...linePolylines, ...hangers.map((h) => h.points)],
    polylineOwners: [...linePolylines.map(() => undefined), ...hangers.map(owner)],
    rects: [...childRects, ...lineGlyphs, ...hangerRects.map((r) => r.rect)],
    rectOwners: [
      ...childRects.map(() => undefined),
      ...lineGlyphs.map(() => undefined),
      ...hangerRects.map((r) => r.owner)
    ]
  };
}

/** How large a zoom-aware canvas may grow each text of a layout (see {@link textGrowthCaps}). */
export interface TextGrowthCaps {
  /** Per `layout.lines[i]`: its rating rows' and name's largest font size (world units). */
  lineLabels: number[];
  lineNames: number[];
  /** Per `layout.hangers[i]`: its label's largest font size (world units). */
  hangerLabels: number[];
}

/**
 * How large each text of a layout (rating rows, line names, hanging-tie
 * labels) may grow when a zoom-aware canvas enlarges it: up to `maxSize`
 * (world units, default {@link TEXT_GROWTH_MAX_SIZE}), the same ceiling for
 * every kind so grown texts read as one consistent size, and only as far as it
 * can before touching something it was clear of (see `growthCaps`). A text
 * already at `maxSize` (the rating rows, by default) doesn't grow; a name is
 * also held to its own line (`maxFontSize`). Compute once per layout; then per
 * zoom, {@link readableTexts}.
 */
export function textGrowthCaps(layout: CompositeLayout, maxSize: number = TEXT_GROWTH_MAX_SIZE): TextGrowthCaps {
  const obstacles = staticTextObstacles(layout.lines, layout.links, layout.hangers, layout.children);
  // Callout leaders don't grow: texts keep clear of them too.
  for (const ln of layout.lines) {
    for (const leader of [ln.label?.leader, ln.nameLabel?.leader]) {
      if (leader) {
        obstacles.polylines.push(leader.points);
        obstacles.polylineOwners?.push(undefined);
      }
    }
  }
  const texts: GrowableText[] = [];
  const slots: { kind: 'label' | 'name' | 'hanger'; at: number }[] = [];
  const range = (base: number, limit = maxSize) => ({ base, max: Math.max(base, Math.min(maxSize, limit)) });
  layout.lines.forEach((ln, i) => {
    const label = ln.label;
    if (label) {
      texts.push({ ...range(label.fontSize), boxAt: (size) => lineLabelLayout(ln, size)?.box ?? null });
      slots.push({ kind: 'label', at: i });
    }
    const name = ln.nameLabel;
    if (name) {
      texts.push({ ...range(name.fontSize, name.maxFontSize), boxAt: (size) => lineNameLayout(ln, size)?.box ?? null });
      slots.push({ kind: 'name', at: i });
    }
  });
  layout.hangers.forEach((h, i) => {
    const label = h.label;
    if (!label) return;
    texts.push({
      ...range(label.fontSize ?? SLD_LAYOUT.labelFontSize),
      owner: feederKey(h.instanceId, h.connectionId),
      boxAt: (size) => {
        const grown = hangingLabelLayout(h, size);
        return grown ? hangingLabelBox(grown) : null;
      }
    });
    slots.push({ kind: 'hanger', at: i });
  });
  const caps = growthCaps(texts, obstacles);
  const out: TextGrowthCaps = {
    lineLabels: layout.lines.map((ln) => ln.label?.fontSize ?? 0),
    lineNames: layout.lines.map((ln) => ln.nameLabel?.fontSize ?? 0),
    hangerLabels: layout.hangers.map((h) => h.label?.fontSize ?? SLD_LAYOUT.labelFontSize)
  };
  slots.forEach((slot, j) => {
    const list = slot.kind === 'label' ? out.lineLabels : slot.kind === 'name' ? out.lineNames : out.hangerLabels;
    list[slot.at] = caps[j];
  });
  return out;
}

/**
 * The world size a zoom-aware canvas draws a text at: grown to at least `minPx`
 * on screen, never past `maxSize`, never below its layout size `base`. The
 * layout size when the scale is unknown (e.g. SSR).
 */
export function readableTextSize(base: number, maxSize: number, pxPerUnit: number, minPx: number): number {
  if (!(pxPerUnit > 0) || !Number.isFinite(pxPerUnit)) return base;
  return Math.max(base, Math.min(maxSize, minPx / pxPerUnit));
}

/** A layout's texts at the sizes a zoom-aware canvas draws them (see {@link readableTexts}). */
export interface ReadableTexts {
  lineLabels: (LineLabelLayout | undefined)[];
  lineNames: (LineNameLayout | undefined)[];
  hangerLabels: (HangingTieLabel | undefined)[];
}

/**
 * Every text of a layout re-placed for the current zoom: rating rows, line
 * names and hanging-tie labels, each grown to at least `minPx` on screen but
 * never past its cap (`caps`, from {@link textGrowthCaps}), so zooming out
 * keeps them readable without letting them overlap. Unchanged texts are the
 * layout's own objects. Indexed like `layout.lines` / `layout.hangers`.
 */
export function readableTexts(
  layout: CompositeLayout,
  caps: TextGrowthCaps,
  pxPerUnit: number,
  minPx: number
): ReadableTexts {
  return {
    lineLabels: layout.lines.map((ln, i) => {
      const label = ln.label;
      if (!label) return undefined;
      const size = readableTextSize(label.fontSize, caps.lineLabels[i] ?? label.fontSize, pxPerUnit, minPx);
      return size === label.fontSize ? label : (lineLabelLayout(ln, size) ?? label);
    }),
    lineNames: layout.lines.map((ln, i) => {
      const name = ln.nameLabel;
      if (!name) return undefined;
      const max = Math.min(name.maxFontSize, caps.lineNames[i] ?? name.fontSize);
      const size = readableTextSize(name.fontSize, max, pxPerUnit, minPx);
      return size === name.fontSize ? name : (lineNameLayout(ln, size) ?? name);
    }),
    hangerLabels: layout.hangers.map((h, i) => {
      const label = h.label;
      if (!label) return undefined;
      const base = label.fontSize ?? SLD_LAYOUT.labelFontSize;
      const size = readableTextSize(base, caps.hangerLabels[i] ?? base, pxPerUnit, minPx);
      return size === base ? label : (hangingLabelLayout(h, size) ?? label);
    })
  };
}

/**
 * The arrangements tried for `n` hanging-tie labels along one box side (sorted
 * along it), first clear one wins (see `resolveLabelGroups`):
 *
 *  1. every lead at its default length, labels centred;
 *  2. alternate leads lengthened one row (a zig-zag), both phases;
 *  3. on a vertical lead, a staircase: labels leaning right with leads
 *     lengthening leftward, or leaning left with leads lengthening rightward,
 *     so each label only spans the shorter leads beside it. This always fits,
 *     however close the ties sit.
 *
 * Horizontal leads (labels already beside their glyph) zig-zag by the widest
 * label instead, so neighbouring labels sit side by side. A lone tie can still
 * lengthen its lead to dodge a line or a box.
 */
function hangerPatterns(n: number, vertical: boolean, widest: number): TextSlot[][] {
  const at = (fraction: number, row: number): TextSlot =>
    row ? { fraction, side: 1, offset: row * HANGING_STAGGER_STEP } : { fraction, side: 1 };
  const all = (f: (i: number) => TextSlot) => Array.from({ length: n }, (_, i) => f(i));
  const patterns: TextSlot[][] = [all(() => at(0.5, 0))];
  if (n === 1) {
    for (let row = 1; row <= HANGING_STAGGER_ROWS; row++) patterns.push([at(0.5, row)]);
    return patterns;
  }
  const zig = vertical ? 1 : Math.ceil((widest + HANGING_LABEL_GAP * 2) / HANGING_STAGGER_STEP);
  patterns.push(
    all((i) => at(0.5, i % 2 ? zig : 0)),
    all((i) => at(0.5, i % 2 ? 0 : zig))
  );
  if (vertical)
    patterns.push(
      all((i) => at(1, n - 1 - i)),
      all((i) => at(0, i))
    );
  return patterns;
}

/** Point at the polyline's arc-length midpoint, plus the angle of the segment it lies on. */
function polylineMidpoint(points: Point[], key: string = TRANSFORMER_SYMBOL): LineGlyph | null {
  const mid = arcMidpoint(points);
  return mid ? { key, at: mid.at, angleDeg: mid.angleDeg } : null;
}

/**
 * An auto-link as box view shows it: a boxed end doesn't draw its feeder's
 * symbol, so a transformer's goes on the link, as it does on a `transformer` line.
 */
function withTransformer(link: CompositeLink, children: ChildLayout[]): CompositeLink {
  let kind: 'transformer' | 'transformer3w' | null = null;
  let drawn = false;
  for (const { instanceId } of [link.a, link.b]) {
    const child = childById(children, instanceId);
    const doc = child?.instance.resolved;
    const conn = doc && connectionForExternalId(doc, link.connectionId);
    const asset = conn && externalEnd(conn)?.asset;
    if (asset !== 'transformer' && asset !== 'transformer3w') continue;
    if (kind !== 'transformer3w') kind = asset;
    if (child?.expanded) drawn = true;
  }
  if (!kind) return link;
  const glyph = drawn ? null : polylineMidpoint(link.points, midGlyphKey(kind) ?? undefined);
  return { ...link, kind, ...(glyph ? { glyph } : {}) };
}

/**
 * The feeders something drawn takes, by {@link feederKey}, and whether it shows
 * a transformer's glyph for them.
 */
function takenFeeders(
  lines: readonly CompositeLineLayout[],
  links: readonly CompositeLink[],
  hangers: readonly HangingTieLayout[] = []
): Map<string, boolean> {
  const taken = new Map<string, boolean>();
  for (const h of hangers) taken.set(feederKey(h.instanceId, h.connectionId), !!h.terminus);
  for (const l of links) for (const e of [l.a, l.b]) taken.set(feederKey(e.instanceId, l.connectionId), !!l.glyph);
  for (const { line, glyph } of lines) {
    for (const v of line.vertices) if (v.kind === 'anchor') taken.set(feederKey(v.instanceId, v.connectionId), !!glyph);
  }
  return taken;
}

/** What was drawn on a feeder until a filter hid its other end: a line, or an auto-link (no name). */
interface CutFeeder {
  name?: string;
  kind?: CompositeLineKind;
  dashArray?: string;
}

/**
 * The hanging ties of a box view: every feeder nothing `taken` draws leaves its
 * box as a lead with the asset glyph and the feeder label, so a consumer never
 * adds a line per load. With `cut`, only the feeders in it: the ones a filter
 * just freed, drawn as what was there. An opened child draws its own feeders.
 *
 * A feeder is taken only by what is drawn **on it**: a line on another child's
 * feeder with the same id, or one that can't be drawn (an end that no longer
 * resolves), leaves it hanging.
 *
 * A three-winding transformer has two ends (its own and its `branch`), and one
 * glyph: with both free it hangs once, labelled with both; with one free, that
 * winding hangs, without the glyph when what takes the other end shows it.
 */
function freeTies(
  children: readonly ChildLayout[],
  portOf: (instanceId: string, connectionId: string) => { point: Point; side?: BoxSide } | null | undefined,
  taken: ReadonlyMap<string, boolean>,
  cut?: ReadonlyMap<string, CutFeeder>
): HangingTieLayout[] {
  const out: HangingTieLayout[] = [];
  for (const { instance, layout, expanded } of children) {
    if (!layout || !instance.resolved || expanded) continue;
    for (const conn of instance.resolved.connections()) {
      const ext = externalEnd(conn);
      if (!ext) continue;
      const ends = [{ id: conn.id, label: ext.label }, ...(ext.branch ? [ext.branch] : [])].map((end) => {
        const key = feederKey(instance.id, end.id);
        return { ...end, was: cut?.get(key), free: !taken.has(key) && (!cut || cut.has(key)), shown: !!taken.get(key) };
      });
      const free = ends.filter((e) => e.free);
      const port = free.length ? portOf(instance.id, free[0].id) : null;
      if (!port?.side) continue;
      const [{ id: connectionId, was }] = free;
      // A plain feeder hangs as the line that was on it; any other, as itself.
      const asset = ext.asset === 'line' ? assetOfKind(was?.kind) : ext.asset;
      out.push(
        hangingTie({
          instanceId: instance.id,
          connectionId,
          asset,
          symbol: ends.some((e) => e.shown) ? null : assetSymbolKey(asset),
          label: free.flatMap((e) => e.was?.name || e.label || []).join(' / '),
          point: port.point,
          side: port.side,
          dashArray: was?.dashArray
        })
      );
    }
  }
  return out;
}

/** The feeder asset a line kind stands for. Kinds are open: any other (a cable, an app's own) is a plain line. */
function assetOfKind(kind: CompositeLineKind | undefined): ExternalAssetKind {
  return (['transformer', 'transformer3w', 'demand'] as const).find((asset) => asset === kind) ?? 'line';
}

/** What {@link hangingTie} draws a tie from: a feeder's port, and what leaves through it. */
interface TieSource extends Pick<HangingTieLayout, 'instanceId' | 'connectionId' | 'asset' | 'dashArray'> {
  /** The glyph to draw, or `null` for none (a line, or a transformer shown elsewhere). */
  symbol: string | null;
  label: string;
  point: Point;
  side: BoxSide;
}

/**
 * A hanging tie at its default length. An asset that ends at its diagram closes
 * the lead with its glyph; anything else ends in an arrowhead, past the glyph
 * when it draws one.
 */
function hangingTie({ symbol, label, point, side, dashArray, ...ref }: TieSource): HangingTieLayout {
  const v = SIDE_VECTORS[side];
  const out = (length: number): Point => ({ x: point.x + v.x * length, y: point.y + v.y * length });
  const at = out(DEMAND_LEAD_LENGTH);
  const angle = segmentAngleDeg(point, at);
  const ends = HANGING_ASSETS.includes(ref.asset);
  const length = DEMAND_LEAD_LENGTH + (symbol && !ends ? HANGING_TAIL_LENGTH : 0);
  const arrow = ends ? {} : { arrow: { at: out(length + SLD_LAYOUT.arrowSize), angle } };
  return {
    ...ref,
    points: [point, out(length)],
    ...(symbol ? { terminus: { key: symbol, at, angleDeg: angle } } : {}),
    ...arrow,
    ...(dashArray ? { dashArray } : {}),
    ...(label ? { label: hangingLabel(label, out(length), side, 'middle', undefined, hangingReach(arrow)) } : {})
  };
}

/** The mid-line glyph a line kind carries: two circles (`transformer`) or three (`transformer3w`). */
function midGlyphKey(kind: CompositeLineKind): string | null {
  if (kind === 'transformer') return TRANSFORMER_SYMBOL;
  if (kind === 'transformer3w') return TRANSFORMER3W_SYMBOL;
  return null;
}

/** An external connection tip in world coordinates — snap/convert targets for the UI. */
export interface ExternalConnectionTip {
  instanceId: string;
  connectionId: string;
  point: Point;
  /** The world side the feeder leaves on. Absent with fixed connectors (straight routing outside box view). */
  side?: BoxSide;
}

/** A hanging tie's label: text at its baseline origin. */
export interface HangingTieLabel {
  text: string;
  at: Point;
  textAnchor: 'start' | 'middle' | 'end';
  /** World font size; absent = `SLD_LAYOUT.labelFontSize` (the layout size). */
  fontSize?: number;
}

/**
 * Box view: a feeder no line or auto-link takes, drawn leaving its box: a lead
 * off the feeder's port, the asset glyph and the feeder label beyond it. An
 * asset that ends at its diagram (see {@link HANGING_ASSETS}) closes the lead
 * with its glyph; a transformer or a line carries on to an arrowhead, since the
 * grid continues outside the composite. Also what a line or auto-link becomes
 * when a filter hides the box at its other end (see `filterLayout`). Derived from the child's own feeders
 * every layout; nothing is stored in the composite.
 */
export interface HangingTieLayout {
  instanceId: string;
  /** The child's external id: a feeder's connection id, or a three-winding branch id. */
  connectionId: string;
  /** The feeder's asset kind, or the kind of the line a filter cut (drives the glyph). */
  asset: string;
  /** The lead, from the box-perimeter port outward: to the glyph's centre, or to the base of `arrow`. */
  points: Point[];
  /**
   * The asset glyph: centred on the lead's free end, or on the lead itself when
   * it carries on to an `arrow`. Absent on a transmission line, which has none,
   * and on a three-winding end whose transformer is drawn at the other one.
   */
  terminus?: LineGlyph;
  /**
   * The outward arrowhead (tip and angle in degrees, for `arrowheadPath`) of a
   * tie that continues outside the composite, such as a line to another region.
   * Absent when the asset ends at the diagram.
   */
  arrow?: { at: Point; angle: number };
  /** Structural dash pattern: a `cable` line cut by a filter keeps its dashes. */
  dashArray?: string;
  /** The feeder label beyond the glyph or arrowhead; absent when the feeder has none. */
  label?: HangingTieLabel;
  /**
   * Set only when the collision pass lengthened the lead (world px past
   * `DEMAND_LEAD_LENGTH`) so its label clears a neighbour's: staggered leads on
   * a crowded box side. `points`, `terminus`, `arrow` and `label` already include it.
   */
  stagger?: number;
}

export interface CompositeLayout {
  children: ChildLayout[];
  links: CompositeLink[];
  /** Manually-drawn lines, resolved to world polylines. */
  lines: CompositeLineLayout[];
  /**
   * Box view only: every feeder no line or auto-link takes, drawn leaving its
   * box. Empty in detail view, where each child's own drawing shows its feeders.
   */
  hangers: HangingTieLayout[];
  /**
   * The transmission towers to draw (ADR 0007): every pinned tower, and every
   * riding tower placed along a drawn line, each with its glyph. Absent on
   * layouts built by hand.
   */
  towers?: TowerLayout[];
  /** Union of every child's worldBounds, every link point and every line point. */
  bounds: Rect;
  /**
   * The active view's draw-mode snap targets — one per resolvable external
   * feeder. Each sits exactly where a line anchored to that feeder attaches: a
   * box-perimeter point in box mode, the SLD arrow tip in detail mode, on the
   * feeder's effective side (`pin ?? facing ?? authored`). Rebuilt every layout.
   */
  snapTips: ExternalConnectionTip[];
  /** The view this was laid out as: box (`true`) or detail. Absent on layouts built by hand. */
  boxMode?: boolean;
  /**
   * Detail view was asked for but more than `maxDetailChildren` children are
   * shown, so this is the box view instead. A UI can say why (e.g. "filter to
   * at most 100 to see their drawings").
   */
  detailLimited?: boolean;
}

/** A resolved floating-line endpoint: a floating port (anchored) or a free point. */
type BoxEnd = { port: Port; point?: undefined } | { port?: undefined; point: Point } | null;

/** An auto-link to draw: a shared external id with its two floating ports. */
interface FloatingLinkPair {
  connectionId: string;
  firstId: string;
  secondId: string;
  pa: Port;
  pb: Port;
}

/** What a route depends on at one end: where the port is, which way it leaves, and the drawing it leaves. */
const portKey = (p: Port): string =>
  `${p.point.x},${p.point.y},${p.side}${p.owner ? `@${p.owner.x},${p.owner.y},${p.owner.width},${p.owner.height}` : ''}`;

/** The world point a resolved floating endpoint attaches at (port attach point or free point). */
const floatingEndPoint = (e: NonNullable<BoxEnd>): Point => (e.port ? e.port.point : e.point);

/**
 * The composite's towers by id. With `ride`, every tower rides its lines: a
 * copy without its position, for a view whose coordinates aren't the ones the
 * positions were stored in (the spread detail view).
 */
function towersById(doc: CompositeDocument, ride = false): Map<string, CompositeTower> {
  return new Map(
    doc
      .allTowers()
      .map((t) => [
        t.id,
        ride && t.position ? new CompositeTower(t.id, t.name, undefined, t.axis, t.circuitOrder, t.locked, t.data) : t
      ])
  );
}

/** A riding tower vertex: a tower without a position (or one the document lacks). */
function isRidingVertex(v: LineVertexJson, towers: ReadonlyMap<string, CompositeTower>): boolean {
  return v.kind === 'tower' && !towers.get(v.towerId)?.position;
}

/**
 * The tower planner's view of a line (see `planTowers`): its resolved vertices
 * as route nodes, pinned towers at their position, riding ones left out.
 * `null` unless it passes a pinned tower between two resolved nodes.
 */
function towerInput(
  line: CompositeLine,
  points: readonly (Point | null)[],
  towers: ReadonlyMap<string, CompositeTower>
): TowerLineInput | null {
  if (line.kind === 'demand') return null;
  const nodes: TowerRouteNode[] = [];
  let pinned = false;
  line.vertices.forEach((v, i) => {
    if (v.kind === 'tower') {
      const at = towers.get(v.towerId)?.position;
      if (at) nodes.push({ point: at, towerId: v.towerId });
      pinned ||= !!at;
      return;
    }
    const p = points[i];
    if (p) nodes.push({ point: p });
  });
  return pinned && nodes.length >= 3 ? { id: line.id, nodes } : null;
}

/**
 * Each pinned tower's lane spacing, by corridor (see `towerGroups`): the
 * spacing of the ports two or more of its lines leave one box side from, so
 * they run straight out of it (the tightest such side when there are several),
 * kept within `PARALLEL_LANE_SPACING`…`TOWER_LANE_MAX_SPACING`.
 * `PARALLEL_LANE_SPACING` when the lines leave from different sides.
 */
function towerSpacing(
  inputs: readonly TowerLineInput[],
  lines: readonly CompositeLine[],
  endsOf: ReadonlyMap<string, readonly BoxEnd[]>
): (towerId: string) => number {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const spacing = new Map<string, number>();
  for (const group of towerGroups(inputs)) {
    const sides = new Map<string, number[]>();
    for (const id of group.lines) {
      const line = byId.get(id);
      const ends = endsOf.get(id);
      if (!line || !ends) continue;
      for (const i of new Set([0, line.vertices.length - 1])) {
        const v = line.vertices[i];
        const port = ends[i]?.port;
        if (v?.kind !== 'anchor' || !port) continue;
        const key = sideKey(v.instanceId, port);
        sides.set(key, [...(sides.get(key) ?? []), port.axis === 'h' ? port.point.y : port.point.x]);
      }
    }
    let pitch = Infinity;
    for (const along of sides.values()) {
      const sorted = [...along].sort((a, b) => a - b);
      for (let k = 1; k < sorted.length; k++) {
        const gap = sorted[k] - sorted[k - 1];
        if (gap > 0.5) pitch = Math.min(pitch, gap);
      }
    }
    const s = Number.isFinite(pitch)
      ? Math.min(TOWER_LANE_MAX_SPACING, Math.max(PARALLEL_LANE_SPACING, pitch))
      : PARALLEL_LANE_SPACING;
    for (const t of group.towers) spacing.set(t, s);
  }
  return (towerId) => spacing.get(towerId) ?? PARALLEL_LANE_SPACING;
}

/** A line's vertex points with each planned tower at the line's own slot there. */
function atSlots<T extends Point | BoxEnd>(
  line: CompositeLine,
  ends: readonly T[],
  plan: TowerPlan,
  slot: (p: Point) => T
): T[] {
  return ends.map((e, i) => {
    const v = line.vertices[i];
    const at = v?.kind === 'tower' ? plan.towers.get(v.towerId)?.slots.get(line.id) : undefined;
    return at ? slot(at) : e;
  });
}

/** The heading of the dominant axis from `p` towards `q`. */
function headingToward(p: Point, q: Point): Heading {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3;
}

/**
 * Attach `handles` (see `CompositeLineLayout.handles`): every vertex's point,
 * riding towers (`null`) spaced along the drawn route between their placed
 * neighbours. Left off when any other vertex didn't resolve.
 */
function withHandles(layout: CompositeLineLayout, vertices: readonly (Point | null)[]): CompositeLineLayout {
  const kinds = layout.line.vertices;
  if (vertices.length !== kinds.length || vertices.some((v, i) => !v && kinds[i].kind !== 'tower')) return layout;
  const all: Point[] = [];
  for (const v of spaceAlong(layout.points, vertices)) {
    if (!v) return layout;
    all.push(v);
  }
  const betweenTowers = kinds.slice(1).map((v, i) => v.kind === 'tower' && kinds[i].kind === 'tower');
  return { ...layout, handles: { vertices: all, segments: segmentMidpoints(layout.points, all), betweenTowers } };
}

/** What a stop of a line through towers is, for routing it (see `routeThroughTowers`). */
type Stop =
  { kind: 'port'; port: Port } | { kind: 'point'; point: Point } | { kind: 'tower'; id: string; node: RouteNode };

const stopPoint = (s: Stop): Point => (s.kind === 'port' ? s.port.point : s.kind === 'point' ? s.point : s.node.at);

/**
 * Lays out a composite by reusing the existing single-diagram `LayoutEngine`
 * per child, unchanged: each resolved child is laid out in its own local
 * coordinate space exactly as the single-diagram editor would, and the
 * composite merely wraps that geometry in the instance's `Transform2D`.
 */
export interface CompositeLayoutOptions {
  /**
   * Box-view frame size. Defaults to {@link BOX_SIZE} so every box is uniform;
   * `null` keeps the content-derived compact frame (the child's own layout size).
   */
  boxSize?: { width: number; height: number } | null;
  /** Numeric/text labels per line (see {@link LineLabelResolver}); placed by the layout so screen and export agree. */
  lineLabels?: LineLabelResolver;
  /**
   * Split a child into several boxes in box view (see {@link BoxSectionsResolver}),
   * e.g. one per electrically separate bus section. Feeders attach to their own
   * section's box. Ignored in detail view.
   */
  boxSections?: BoxSectionsResolver;
  /** Corner radius of `curved` lines and links (default {@link CURVE_RADIUS}). */
  cornerRadius?: number;
  /**
   * Normal font size of line names (`CompositeLine.name`), world units (default
   * {@link LINE_NAME_FONT_SIZE}) — match it to the labels around the lines. A
   * name shrinks below it only to stay within its line (see
   * {@link fittedLineNameSize}); the export uses the result, and a zoom-aware
   * canvas starts from it (see {@link readableLineNameSize}).
   */
  lineNameFontSize?: number;
  /**
   * Detail view: keep the detail drawings from overlapping. A child's stored
   * position is its *box* position; with this on, detail view centres each
   * drawing on its box and pushes overlapping drawings apart (order-preserving,
   * see `removeOverlaps`) — at layout time only, nothing is persisted. So the
   * box view stays compact while the detail view never overlaps, and the
   * export (same engine) matches. `gap` defaults to {@link DETAIL_SPREAD_GAP}.
   * Off by default: detail drawings sit at the instance's top-left, as before.
   */
  detailSpread?: { gap?: number } | false;
  /**
   * Freeze the layout between edits, so it changes only where the document did:
   * - a line keeps its last route until one of its own end ports changes —
   *   another box moving across it doesn't re-route it;
   * - in detail view (with `detailSpread`), a drawing whose frame didn't change
   *   keeps its spread offset and holds still; only moved or new drawings are
   *   placed, around the rest.
   * A drag then moves only what is dragged, and a large composite stays fast
   * (unchanged children are shared either way; see `layout`). The state is
   * kept per document; {@link CompositeLayoutEngine.invalidate}
   * (e.g. a "Tidy" — see `tidyCommand`) re-solves everything from scratch.
   * Off by default: every layout is solved from scratch.
   */
  freeze?: boolean;
  /**
   * The most children detail view lays out (default
   * {@link DEFAULT_MAX_DETAIL_CHILDREN}, counting `visible` when given): with
   * more, the layout is the box view, flagged `detailLimited`. `Infinity`
   * lifts the limit.
   */
  maxDetailChildren?: number;
  /** Show transmission towers' names (their codes) beside their glyphs (default `true`). */
  towerNames?: boolean;
}

export class CompositeLayoutEngine {
  private boxChildEngine: LayoutEngine;
  private readonly boxSize: { width: number; height: number } | null;
  private readonly lineLabels?: LineLabelResolver;
  private readonly boxSections?: BoxSectionsResolver;
  private readonly cornerRadius: number;
  private readonly lineNameFontSize: number;
  private readonly spreadGap: number | null;
  private readonly freeze: boolean;
  private readonly maxDetailChildren: number;
  private readonly towerNames: boolean;
  /**
   * The lines this pass draws (`visible` in detail view leaves some out);
   * `null` = every line of the document. Set for the length of one `layout`.
   */
  private passLines: CompositeLine[] | null = null;
  /** Frozen layout state per composite (`freeze`); a WeakMap, so a dropped document takes its state with it. */
  private frozen = new WeakMap<CompositeDocument, FrozenState>();
  /** Last spread of opened drawings in box view (`spreadExpanded`), keyed by its inputs. */
  private openedMemo: { key: string; offsets: Map<string, Point> } | null = null;
  /** Last detail spread, keyed by its inputs, so re-renders don't re-solve it. */
  private spreadMemo: { key: string; offsets: Map<string, Point> } | null = null;
  /**
   * Detail-view child layouts with swapped directions, per child document and
   * direction signature; dropped when the document changes (see `changesOf`).
   */
  private detailLayoutCache = new WeakMap<SldDocument, { changes: number; layouts: Map<string, DiagramLayout> }>();
  /** Each child document's drawing per child engine, until the document changes (see `changesOf`). */
  private docLayouts = new WeakMap<SldDocument, { changes: number; layouts: Map<LayoutEngine, DiagramLayout> }>();
  /** How many changes each child document has notified since this engine first drew it. */
  private changeCounts = new WeakMap<SldDocument, { n: number }>();
  /** Last pass's layouts per composite (see `share`). */
  private lastShared = new WeakMap<CompositeDocument, SharedLayouts>();

  constructor(
    private childEngine: LayoutEngine = new LayoutEngine(),
    boxChildEngine?: LayoutEngine,
    /** Floating-connector router used for the box view's `orthogonal`/auto lines. */
    private readonly router: OrthogonalRouter = new OrthogonalRouter(),
    options: CompositeLayoutOptions = {}
  ) {
    this.boxChildEngine = boxChildEngine ?? new LayoutEngine(BOX_CHILD_LAYOUT);
    this.boxSize = options.boxSize === undefined ? BOX_SIZE : options.boxSize;
    this.lineLabels = options.lineLabels;
    this.boxSections = options.boxSections;
    this.cornerRadius = options.cornerRadius ?? CURVE_RADIUS;
    this.lineNameFontSize = options.lineNameFontSize ?? LINE_NAME_FONT_SIZE;
    this.spreadGap = options.detailSpread ? (options.detailSpread.gap ?? DETAIL_SPREAD_GAP) : null;
    this.freeze = options.freeze ?? false;
    this.maxDetailChildren = options.maxDetailChildren ?? DEFAULT_MAX_DETAIL_CHILDREN;
    this.towerNames = options.towerNames ?? true;
  }

  /** The lines this pass lays out (see `passLines`). */
  private linesOf(doc: CompositeDocument): CompositeLine[] {
    return this.passLines ?? doc.allLines();
  }

  /**
   * Forget the frozen layout (see `CompositeLayoutOptions.freeze`) of `doc`, or
   * of every document: the next layout re-routes every line and re-solves the
   * detail spread from scratch. Without `freeze` there is nothing to forget.
   */
  invalidate(doc?: CompositeDocument): void {
    if (doc) this.frozen.delete(doc);
    else this.frozen = new WeakMap();
    this.spreadMemo = null;
  }

  /** The frozen state of `doc`, created on first use; `null` unless `freeze` is on. */
  private frozenState(doc: CompositeDocument): FrozenState | null {
    if (!this.freeze) return null;
    let state = this.frozen.get(doc);
    if (!state) {
      state = { routes: new Map(), spread: null };
      this.frozen.set(doc, state);
    }
    return state;
  }

  /**
   * A route, reused from the frozen state while `key` (the ports and lane it was
   * routed for) is unchanged; computed and remembered otherwise. Without
   * `freeze`, always computed.
   */
  private frozenRoute(
    state: FrozenState | null,
    id: string,
    key: string,
    compute: () => Point[] | null
  ): Point[] | null {
    if (!state) return compute();
    // Copies in and out: a layout's points are its own, never the remembered ones.
    const hit = state.routes.get(id);
    if (hit && hit.key === key) return hit.points.map((p) => ({ ...p }));
    const points = compute();
    if (points) state.routes.set(id, { key, points: points.map((p) => ({ ...p })) });
    else state.routes.delete(id);
    return points;
  }

  /**
   * Lay out a composite for the current view (`meta.boxMode`).
   *
   * **Structurally shared:** a child that comes out the same as in this
   * engine's previous layout of `doc` keeps the very same `ChildLayout` object
   * (and drawing), so a renderer can skip it by identity — React `memo`, Vue
   * `shallowRef`, Svelte `immutable`. Treat layouts as read-only.
   */
  layout(doc: CompositeDocument, request: CompositeLayoutRequest = {}): CompositeLayout {
    const visible = request.visible ? new Set(request.visible) : null;
    const all = doc.allChildren();
    const shown = visible ? all.filter((c) => visible.has(c.id)) : all;
    const asked = request.boxMode ?? doc.meta.boxMode ?? false;
    // Detail view of too many children is a grid: lay out the box view instead.
    const detailLimited = !asked && shown.length > this.maxDetailChildren;
    const boxMode = asked || detailLimited;
    const instances = !boxMode && visible ? shown : all;
    this.passLines =
      !boxMode && visible
        ? doc.allLines().filter((l) => l.vertices.every((v) => v.kind !== 'anchor' || visible.has(v.instanceId)))
        : null;
    try {
      const layout = this.layoutPass(doc, request, boxMode, instances);
      return detailLimited ? { ...layout, boxMode, detailLimited } : { ...layout, boxMode };
    } finally {
      this.passLines = null;
    }
  }

  private layoutPass(
    doc: CompositeDocument,
    request: CompositeLayoutRequest,
    boxMode: boolean,
    instances: DiagramInstance[]
  ): CompositeLayout {
    const defaultRouting = doc.meta.defaultRouting;
    // Box mode lays children out compactly so the box hugs its connection tips.
    const engine = boxMode ? this.boxChildEngine : this.childEngine;
    // Box view can expand some children in place: their detail drawing, centred
    // on the box they replace (so the camera can fly onto the same spot).
    const expanded = new Set(boxMode ? (request.expanded ?? []) : []);
    // Detail spread: every detail drawing starts centred on its box (then the
    // overlap removal below moves it), like an expanded child in box view.
    const spread = !boxMode && this.spreadGap !== null;
    const placeOf = (instance: DiagramInstance): ChildPlacement =>
      expanded.has(instance.id)
        ? { centreOn: this.boxFrameSize(instance), expanded: true }
        : spread
          ? { centreOn: this.boxFrameSize(instance) }
          : {};
    let children = instances.map((instance) => {
      if (expanded.has(instance.id) && instance.resolved) {
        return this.makeChildLayout(
          instance,
          this.drawingOf(this.childEngine, instance.resolved),
          false,
          placeOf(instance)
        );
      }
      const drawing = instance.resolved ? this.drawingOf(engine, instance.resolved) : null;
      return this.makeChildLayout(instance, drawing, boxMode, placeOf(instance));
    });

    // The floating-connector model (attach-per-view, node-relative leads,
    // orthogonal auto-routing) runs whenever the composite shows boxes OR uses
    // orthogonal (or curved) routing — the box epic. `boxMode` then only selects perimeter
    // (box) vs SLD-tip (detail) attach, so a box composite stays consistent
    // across the box↔detail toggle. Plain composites (straight routing, no box
    // mode) keep the legacy fixed-connector path untouched.
    const floating = boxMode || isOrthogonalRouting(defaultRouting);
    if (floating) {
      const autoFacing = doc.meta.autoFacing ?? false;
      // Peers face each other from their home spots (box centres), so a feeder
      // leaves on the same side in both views, spread or not.
      const peerCenterOf = autoFacing ? this.buildPeerCenters(doc, children) : undefined;
      // Detail view renders real child geometry, so a feeder whose effective
      // direction differs from its authored one needs the child *re-laid-out* with
      // that endpoint swapped — physically moving the arrow tip. Box view keeps
      // the rectangle and only re-picks the perimeter side, so it is untouched.
      if (!boxMode) children = this.applyEffectiveDirections(doc, children, engine, autoFacing, peerCenterOf, placeOf);
      // An expanded child is real detail geometry too: same arrow re-layout.
      else if (expanded.size)
        children = this.applyEffectiveDirections(
          doc,
          children,
          this.childEngine,
          autoFacing,
          peerCenterOf,
          placeOf,
          expanded
        );
      // Opened drawings make room around them (box view).
      if (boxMode && expanded.size && request.spreadExpanded) children = this.spreadOpened(children, request, placeOf);
      // Spread on the final frames (the arrow re-layout may have resized them).
      if (spread) children = this.spreadDetail(doc, children, request, placeOf);
      return this.share(
        doc,
        this.layoutFloating(doc, children, boxMode, defaultRouting, autoFacing, peerCenterOf, spread)
      );
    }

    if (spread) children = this.spreadDetail(doc, children, request, placeOf);
    const towers = towersById(doc, spread);
    const { lines, plan } = this.resolveLines(this.linesOf(doc), children, defaultRouting, towers);
    // A manual line for a shared id takes precedence: suppress its auto-link.
    const claimed = new Set<string>();
    for (const l of doc.allLines()) for (const id of l.anchoredConnectionIds()) claimed.add(id);
    const links = this.detectLinks(children, claimed, defaultRouting);
    const towerLayouts = this.towerLayouts(doc, towers, plan, lines, new Map());
    this.resolveTextCollisions(lines, links, [], children, towerLayouts);
    const bounds = unionLayoutBounds(children, links, lines, [], towerLayouts);
    return this.share(doc, {
      children,
      links,
      lines,
      hangers: [],
      towers: towerLayouts,
      bounds,
      snapTips: this.externalConnectionTips(children)
    });
  }

  /**
   * Wrap a child's (possibly null) diagram layout in its instance transform +
   * frame. In box mode a resolved child gets the uniform `boxSize` frame (when
   * set); its compact layout is still kept, since the port resolver reads the
   * feeder tips from it to order same-side slots along the box edge.
   *
   * `placement.centreOn`: lay the frame out centred on a box of this size at the
   * instance position (an expanded child replacing its box, or a spread detail
   * drawing) instead of at its top-left; `placement.shift` then moves it further.
   */
  private makeChildLayout(
    instance: DiagramInstance,
    layout: DiagramLayout | null,
    boxMode = false,
    placement: ChildPlacement = {}
  ): ChildLayout {
    const { centreOn, shift } = placement;
    const size = !layout ? PLACEHOLDER_FRAME : boxMode && this.boxSize ? this.boxSize : layout.size;
    let frame: Rect = { x: 0, y: 0, width: size.width, height: size.height };
    // Box view: a consumer split lays several same-size boxes side by side; the
    // child's frame becomes their union (so selection, drag and bounds still work).
    let boxes: SectionBox[] | undefined;
    let ties: SectionTie[] | undefined;
    const split = boxMode && layout && instance.resolved ? this.boxSections?.(instance) : undefined;
    if (split?.sections.length) {
      const laid = layoutSectionBoxes(split, size);
      ({ boxes, ties, frame } = laid);
    }
    const pivot: Point = { x: frame.width / 2, y: frame.height / 2 };
    // Centring keeps the world centre where the box's was: (x + bw/2, y + bh/2).
    const dx = (centreOn ? (centreOn.width - frame.width) / 2 : 0) + (shift?.x ?? 0);
    const dy = (centreOn ? (centreOn.height - frame.height) / 2 : 0) + (shift?.y ?? 0);
    const transform = new Transform2D(instance.x + dx, instance.y + dy, instance.angleDeg, pivot);
    return {
      instance,
      layout,
      transform,
      frame,
      worldBounds: transform.boundsOf(frame),
      worldCorners: transform.applyRect(frame),
      labelAngleDeg: labelFlipDeg(instance.angleDeg),
      name: instance.resolved?.meta.name || instance.libraryId,
      nameLabel: resolveNameLabelLayout(frame, instance.labelAnchor, instance.labelDirection, instance.angleDeg),
      ...(boxes ? { boxes, ties } : {}),
      ...(placement.expanded ? { expanded: true } : {}),
      ...(shift && (shift.x || shift.y) ? { spreadOffset: { ...shift } } : {})
    };
  }

  /**
   * Detail spread: push overlapping detail drawings apart (see
   * `CompositeLayoutOptions.detailSpread`), keeping `fixed` ids put, and
   * re-wrap the moved children. Memoised on the inputs (ids, frames, fixed),
   * so a re-render with nothing moved reuses the last solution.
   */
  private spreadDetail(
    doc: CompositeDocument,
    children: ChildLayout[],
    request: CompositeLayoutRequest,
    placeOf: (instance: DiagramInstance) => ChildPlacement
  ): ChildLayout[] {
    const gap = this.spreadGap ?? DETAIL_SPREAD_GAP;
    // Locked placements never move, like the request's `fixed` ids (unless a
    // clean-up asked to include them).
    const locked = request.ignoreLocks ? [] : children.filter((c) => c.instance.locked).map((c) => c.instance.id);
    const fixedIds = [...new Set([...(request.fixed ?? []), ...locked])].sort();
    const items = children.map((c) => ({ id: c.instance.id, rect: c.worldBounds }));
    const rectKey = (r: Rect) => `${r.x},${r.y},${r.width},${r.height}`;
    const key = [gap, fixedIds.join(','), ...items.map(({ id, rect }) => `${id}:${rectKey(rect)}`)].join('|');
    const state = this.frozenState(doc);
    let offsets = !state && this.spreadMemo?.key === key ? this.spreadMemo.offsets : null;
    if (!offsets) {
      const previous = state?.spread;
      if (previous) {
        // Frozen: a drawing whose frame didn't change holds its last spot and
        // stays put; only moved / new drawings are placed, around the rest.
        const zero = { x: 0, y: 0 };
        const keptOffset = (id: string, rect: Rect) => {
          const prev = previous.get(id);
          return prev && prev.rect === rectKey(rect) ? prev.offset : null;
        };
        const kept = items.filter((it) => keptOffset(it.id, it.rect)).map((it) => it.id);
        const shifted = items.map((it) => {
          const d = keptOffset(it.id, it.rect) ?? zero;
          return { id: it.id, rect: { ...it.rect, x: it.rect.x + d.x, y: it.rect.y + d.y } };
        });
        const placed = removeOverlaps(shifted, { gap, fixed: [...kept, ...fixedIds], expand: false });
        offsets = new Map(items.map((it) => [it.id, keptOffset(it.id, it.rect) ?? placed.get(it.id) ?? zero]));
      } else {
        // No crowd expansion: it scales about the fixed child when there is one
        // and about the centroid otherwise, so starting a drag would shift the
        // whole drawing. Pairwise pushes alone give the same answer either way.
        offsets = removeOverlaps(items, { gap, fixed: fixedIds, expand: false });
      }
      const solved = offsets;
      if (state) {
        state.spread = new Map(
          items.map((it) => [it.id, { rect: rectKey(it.rect), offset: solved.get(it.id) ?? { x: 0, y: 0 } }])
        );
      } else {
        this.spreadMemo = { key, offsets };
      }
    }
    const solved = offsets;
    return children.map((child) => {
      const d = solved.get(child.instance.id);
      if (!d || (!d.x && !d.y)) return child;
      return this.makeChildLayout(child.instance, child.layout, false, { ...placeOf(child.instance), shift: d });
    });
  }

  /**
   * Box view with drawings opened in place (`spreadExpanded`): push them and
   * their neighbours apart, moving only children that meet `within`. Shifted
   * boxes stay boxes. Memoised on its inputs; not frozen, since the opened set
   * changes as the view moves.
   */
  private spreadOpened(
    children: ChildLayout[],
    request: CompositeLayoutRequest,
    placeOf: (instance: DiagramInstance) => ChildPlacement
  ): ChildLayout[] {
    const gap = this.spreadGap ?? DETAIL_SPREAD_GAP;
    const within = typeof request.spreadExpanded === 'object' ? (request.spreadExpanded.within ?? null) : null;
    const meets = (r: Rect) =>
      !within ||
      (r.x <= within.x + within.width &&
        within.x <= r.x + r.width &&
        r.y <= within.y + within.height &&
        within.y <= r.y + r.height);
    const pinned = new Set(request.fixed ?? []);
    const fixedIds = children
      .filter((c) => pinned.has(c.instance.id) || (!request.ignoreLocks && c.instance.locked) || !meets(c.worldBounds))
      .map((c) => c.instance.id);
    const items = children.map((c) => ({ id: c.instance.id, rect: c.worldBounds }));
    const key = [
      gap,
      fixedIds.join(','),
      ...items.map(({ id, rect: r }) => `${id}:${r.x},${r.y},${r.width},${r.height}`)
    ].join('|');
    let offsets = this.openedMemo?.key === key ? this.openedMemo.offsets : null;
    if (!offsets) {
      offsets = removeOverlaps(items, { gap, fixed: fixedIds, expand: false });
      this.openedMemo = { key, offsets };
    }
    const solved = offsets;
    return children.map((child) => {
      const d = solved.get(child.instance.id);
      if (!d || (!d.x && !d.y)) return child;
      return this.makeChildLayout(child.instance, child.layout, !child.expanded, {
        ...placeOf(child.instance),
        shift: d
      });
    });
  }

  /** The frame size a child has as a (single) box: the uniform `boxSize`, else its compact layout's. */
  private boxFrameSize(instance: DiagramInstance): { width: number; height: number } {
    if (this.boxSize) return this.boxSize;
    return instance.resolved ? this.boxChildEngine.layout(instance.resolved).size : PLACEHOLDER_FRAME;
  }

  /**
   * Detail-view effective directions: for each child whose feeders' effective
   * exit directions differ from what the child authored, re-lay-out the child
   * from a clone with those endpoint `direction`s swapped — physically moving the
   * arrow tips so the SLD matches the composition (a pin, or the auto-facing
   * side). Children with no effective change keep their original layout (shared,
   * zero cost); the swapped ones are memoised per `(libraryId, direction
   * signature)` so repeated identical instances and repeated drag frames reuse
   * one child layout.
   */
  private applyEffectiveDirections(
    doc: CompositeDocument,
    children: ChildLayout[],
    engine: LayoutEngine,
    autoFacing: boolean,
    peerCenterOf: Map<string, Point> | undefined,
    /** How each child's frame sits on its instance position (centred, expanded…). */
    placeOf: (instance: DiagramInstance) => ChildPlacement,
    /** Restrict to these instance ids (box view: just the expanded children). */
    only?: ReadonlySet<string>
  ): ChildLayout[] {
    return children.map((child) => {
      const { instance, layout, worldBounds } = child;
      if (!layout || !instance.resolved) return child;
      if (only && !only.has(instance.id)) return child;

      const childCenter = { x: worldBounds.x + worldBounds.width / 2, y: worldBounds.y + worldBounds.height / 2 };
      const overrides = new Map<string, ExternalDirection>();
      for (const conn of instance.resolved.connections()) {
        if (!(conn instanceof Connection)) continue;
        if (conn.from.kind !== 'external' && conn.to.kind !== 'external') continue;
        const peerCenter = peerCenterOf?.get(feederKey(instance.id, conn.id)) ?? null;
        const facing =
          autoFacing && peerCenter ? rotateSide(facingSide(childCenter, peerCenter), -instance.angleDeg) : null;
        const effective = instance.effectiveDirection(conn.id, { facing });
        if (effective && effective !== instance.authoredDirection(conn.id)) overrides.set(conn.id, effective);
      }
      if (overrides.size === 0) return child; // no effective change → share the cached layout

      const relaid = this.relaidChildLayout(instance.resolved, engine, overrides);
      return this.makeChildLayout(instance, relaid, false, placeOf(instance));
    });
  }

  /**
   * Lay out a child with swapped endpoint directions, memoised per child document
   * and direction signature until the document changes.
   */
  private relaidChildLayout(
    resolved: SldDocument,
    engine: LayoutEngine,
    overrides: Map<string, ExternalDirection>
  ): DiagramLayout {
    const signature = [...overrides.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, dir]) => `${id}=${dir}`)
      .join(',');
    let entry = this.detailLayoutCache.get(resolved);
    const changes = this.changesOf(resolved);
    if (!entry || entry.changes !== changes) {
      entry = { changes, layouts: new Map() };
      this.detailLayoutCache.set(resolved, entry);
    }
    const cached = entry.layouts.get(signature);
    if (cached) return cached;

    const clone = Serializer.fromJSON(Serializer.toJSON(resolved));
    for (const conn of clone.connections()) {
      const dir = overrides.get(conn.id);
      if (!dir) continue;
      const ext = externalEnd(conn);
      if (ext) ext.direction = dir;
    }
    const relaid = engine.layout(clone);
    entry.layouts.set(signature, relaid);
    return relaid;
  }

  /**
   * How many changes `doc` has notified since this engine first saw it: a
   * private change counter (the engine subscribes once per child document), so
   * caches keyed by a document's state need nothing from `SldDocument` itself.
   */
  private changesOf(doc: SldDocument): number {
    let count = this.changeCounts.get(doc);
    if (!count) {
      const c = { n: 0 };
      doc.subscribe(() => c.n++);
      this.changeCounts.set(doc, c);
      count = c;
    }
    return count.n;
  }

  /**
   * A child document's drawing, reused until the document changes — so an
   * unchanged child keeps the very same drawing from one layout to the next.
   */
  private drawingOf(engine: LayoutEngine, doc: SldDocument): DiagramLayout {
    const changes = this.changesOf(doc);
    let entry = this.docLayouts.get(doc);
    if (!entry || entry.changes !== changes) {
      entry = { changes, layouts: new Map() };
      this.docLayouts.set(doc, entry);
    }
    let drawing = entry.layouts.get(engine);
    if (!drawing) {
      drawing = engine.layout(doc);
      entry.layouts.set(engine, drawing);
    }
    return drawing;
  }

  /**
   * Structural sharing: hand back last pass's object for every child, line,
   * auto-link and hanging tie that came out the same (a child: same instance
   * and drawing, same placement; a line: same `CompositeLine`, same route,
   * glyphs and texts), so a view can skip re-rendering what didn't change
   * (React.memo, Vue shallowRef, Svelte `immutable`). Values are identical
   * either way; only object identity is kept. Kept per composite. Every pass
   * (collision placement included) builds new objects before this runs, so a
   * kept object is never changed afterwards.
   */
  private share(doc: CompositeDocument, layout: CompositeLayout): CompositeLayout {
    const previous = this.lastShared.get(doc);
    const next: SharedLayouts = {
      children: new Map(),
      lines: new Map(),
      links: new Map(),
      hangers: new Map(),
      towers: new Map()
    };
    const children = layout.children.map((child) =>
      keep(
        previous?.children,
        next.children,
        child.instance.id,
        childKey(child),
        child,
        (old) => old.instance === child.instance && old.layout === child.layout
      )
    );
    const lines = layout.lines.map((ln) =>
      keep(previous?.lines, next.lines, ln.line.id, lineKey(ln), ln, (old) => old.line === ln.line)
    );
    const links = layout.links.map((link) =>
      keep(previous?.links, next.links, link.connectionId, JSON.stringify(link), link, () => true)
    );
    const hangers = layout.hangers.map((h) =>
      keep(previous?.hangers, next.hangers, `${h.instanceId}/${h.connectionId}`, JSON.stringify(h), h, () => true)
    );
    const towers = layout.towers?.map((t) =>
      keep(previous?.towers, next.towers, t.tower.id, towerKey(t), t, (old) => old.tower === t.tower)
    );
    this.lastShared.set(doc, next);
    return { ...layout, children, lines, links, hangers, ...(towers ? { towers } : {}) };
  }

  /**
   * Floating-connector layout (the box epic, both views): resolve every line/link
   * endpoint to a floating {@link Port} on the active view's frame — box perimeter
   * when `boxMode`, else the SLD arrow tip — and route the bends orthogonally, so
   * the same document lays out cleanly in both views with no stored pixel
   * geometry. `straight` lines still draw their resolved points as-is.
   */
  private layoutFloating(
    doc: CompositeDocument,
    children: ChildLayout[],
    boxMode: boolean,
    defaultRouting: LineRouting | undefined,
    autoFacing: boolean,
    peerCenterOf: Map<string, Point> | undefined,
    /** The spread detail view: tower positions are box-view coordinates, so every tower rides its lines. */
    spread = false
  ): CompositeLayout {
    const resolver = new PortResolver(children, boxMode, { autoFacing, peerCenterOf });
    const routingDefault = defaultRouting ?? 'straight';
    // Frozen layout: routes are remembered per view, keyed by their ports.
    const frozen = this.frozenState(doc);
    const view = boxMode ? 'box' : 'detail';
    // Every child box is an obstacle the auto router keeps its lines out of.
    const obstacles = this.obstacles(children);

    // A manual line for a shared id takes precedence: suppress its auto-link.
    const claimed = new Set<string>();
    for (const l of doc.allLines()) for (const id of l.anchoredConnectionIds()) claimed.add(id);
    const linkPairs = this.floatingLinkPairs(children, resolver, claimed);

    // Parallel routes joining the same two box sides each get their own lane
    // for the mid-line jog, so they don't overlap (lines and auto-links alike).
    const offsets = this.bundleOffsets(doc, resolver, linkPairs, routingDefault, obstacles);

    // Towers (ADR 0007): plan the pinned ones the lines pass (axis, circuit
    // order, slots), then route each shared span's centre once.
    const towers = towersById(doc, spread);
    const centreOf = (id: string) => towers.get(id)?.position;
    const passLines = this.linesOf(doc);
    const endsOf = new Map(passLines.map((line) => [line.id, this.resolveFloatingEnds(line, resolver, centreOf)]));
    const inputs = passLines.flatMap((line) => {
      const input = towerInput(
        line,
        (endsOf.get(line.id) ?? []).map((e) => (e ? floatingEndPoint(e) : null)),
        towers
      );
      return input ? [input] : [];
    });
    const plan = planTowers(towers, inputs, towerSpacing(inputs, passLines, endsOf));
    const routingOf = new Map(passLines.map((l) => [l.id, l.routing ?? routingDefault]));
    const spanRoutes = this.spanRoutes(plan, routingOf, obstacles, (key, k, compute) =>
      this.frozenRoute(frozen, `${view}:span:${key}`, k, compute)
    );

    const lines: CompositeLineLayout[] = [];
    for (const line of passLines) {
      const routed = this.routeFloatingLine(
        line,
        atSlots(line, endsOf.get(line.id) ?? [], plan, (point): BoxEnd => ({ point })),
        line.routing ?? routingDefault,
        obstacles,
        offsets.get(`line:${line.id}`) ?? 0,
        (key, compute) => this.frozenRoute(frozen, `${view}:line:${line.id}`, key, compute),
        { plan, spans: spanRoutes }
      );
      if (routed) lines.push(routed);
    }

    // The remaining auto-links go through the same floating router.
    const routedLinks = this.routeFloatingLinks(linkPairs, routingDefault, obstacles, offsets, (id, key, compute) =>
      this.frozenRoute(frozen, `${view}:link:${id}`, key, compute)
    );
    const links = boxMode ? routedLinks.map((link) => withTransformer(link, children)) : routedLinks;
    const hangers = boxMode
      ? freeTies(children, (child, id) => resolver.resolve(child, id), takenFeeders(lines, links))
      : [];
    const towerLayouts = this.towerLayouts(doc, towers, plan, lines, spanRoutes);
    this.resolveTextCollisions(lines, links, hangers, children, towerLayouts);

    // Snap targets come from the same resolver that attached the lines, so a
    // ring always sits on the line end it would create (view + effective side).
    return {
      children,
      links,
      lines,
      hangers,
      towers: towerLayouts,
      bounds: unionLayoutBounds(children, links, lines, hangers, towerLayouts),
      snapTips: resolver.tips()
    };
  }

  /**
   * World rects the auto router routes around: each child's box (each section
   * box when split), its detail or expanded frame, or its placeholder frame.
   * A line's own diagrams stay obstacles too: a detail-view port carries its
   * frame (`Port.owner`) and the router leaves it with a straight escape stem.
   */
  private obstacles(children: ChildLayout[]): Rect[] {
    return children.flatMap((c) =>
      c.boxes?.length ? c.boxes.map((b) => c.transform.boundsOf(b.frame)) : [c.worldBounds]
    );
  }

  /** The routed line's `cornerRadius` field: only for `curved`. */
  private corner(routing: LineRouting): { cornerRadius?: number } {
    return routing === 'curved' && this.cornerRadius > 0 ? { cornerRadius: this.cornerRadius } : {};
  }

  /**
   * For auto-facing: map each anchored feeder to its peer child's world centre —
   * the other end of its line, or the far side of its auto-link. Feeders with no
   * peer (a demand's lead, an unresolved end) are absent, so they fall back to
   * their authored direction. Rebuilt every layout from live centres, so a drag
   * re-derives facing for free.
   */
  private buildPeerCenters(doc: CompositeDocument, children: ChildLayout[]): Map<string, Point> {
    const byId = new Map(children.map((c) => [c.instance.id, c]));
    // A feeder's centre is its own box's — the section box when the child is
    // split — so each section faces its own peer.
    const centerOf = (instanceId: string, connectionId: string): Point | undefined => {
      const c = byId.get(instanceId);
      return c ? feederBoxCenter(c, connectionId) : undefined;
    };

    const out = new Map<string, Point>();
    const pair = (ia: string, ca: string, ib: string, cb: string) => {
      const pa = centerOf(ia, ca);
      const pb = centerOf(ib, cb);
      if (!pa || !pb || ia === ib) return;
      out.set(feederKey(ia, ca), pb);
      out.set(feederKey(ib, cb), pa);
    };

    // Explicit lines: the two ends the router joins are the first and last anchor.
    for (const line of this.linesOf(doc)) {
      const anchors = line.vertices.filter(
        (v): v is Extract<LineVertexJson, { kind: 'anchor' }> => v.kind === 'anchor'
      );
      if (anchors.length < 2) continue;
      const a = anchors[0];
      const b = anchors[anchors.length - 1];
      pair(a.instanceId, a.connectionId, b.instanceId, b.connectionId);
    }

    // Auto-links: the same shared external id on two children (unclaimed by a line).
    const claimed = new Set<string>();
    for (const l of doc.allLines()) for (const id of l.anchoredConnectionIds()) claimed.add(id);
    const byConn = new Map<string, string[]>();
    for (const child of children) {
      const { layout, instance } = child;
      if (!layout || !instance.resolved) continue;
      for (const conn of instance.resolved.connections()) {
        if (claimed.has(conn.id)) continue;
        const isExternal = conn.from.kind === 'external' || conn.to.kind === 'external';
        if (!isExternal) continue;
        if (!this.externalTip(child, conn.id)) continue;
        const arr = byConn.get(conn.id) ?? [];
        arr.push(instance.id);
        byConn.set(conn.id, arr);
      }
    }
    for (const [connectionId, insts] of byConn) {
      if (insts.length >= 2) pair(insts[0], connectionId, insts[1], connectionId);
    }
    return out;
  }

  /**
   * Route one line from its resolved vertices (`ends`, one per vertex: a
   * floating port, a free point, a tower slot, or `null` when unresolved or a
   * riding tower) into its drawn polyline.
   */
  private routeFloatingLine(
    line: CompositeLine,
    ends: BoxEnd[],
    routing: LineRouting,
    obstacles: Rect[],
    laneOffset = 0,
    /** Reuse a remembered route while its key (ports + lane) holds (frozen layout). */
    remember: (key: string, compute: () => Point[] | null) => Point[] | null = (_key, compute) => compute(),
    /** The tower plan and its span centre routes (see `planTowers`). */
    towers: { plan: TowerPlan; spans: ReadonlyMap<string, Point[]> } | null = null
  ): CompositeLineLayout | null {
    const first = ends[0];
    const last = ends[ends.length - 1];
    const vertexPoints = ends.map((e) => (e ? floatingEndPoint(e) : null));

    // A demand's free end is a node-relative lead: recomputed off its feeder's
    // port every layout, so it stays attached and vertical in both views — it is
    // never the stored coordinate (that's the view-specific hack this replaces).
    if (line.kind === 'demand') {
      const anchored = first?.port ? first : last?.port ? last : null;
      if (!anchored?.port) return null;
      return this.decorateFloatingLine(line, this.router.lead(anchored.port, DEMAND_LEAD_LENGTH));
    }

    // Non-orthogonal styles draw every resolved vertex as-is (ports at their
    // attach point), preserving intermediate free bends.
    if (!isOrthogonalRouting(routing)) {
      const pts = vertexPoints.flatMap((p) => (p ? [p] : []));
      return pts.length >= 2 ? withHandles(this.decorateFloatingLine(line, simplify(pts)), vertexPoints) : null;
    }

    // Through pinned towers: legs between the slots, shared spans offset.
    const throughTowers =
      towers &&
      line.vertices.some((v) => v.kind === 'tower' && towers.plan.towers.get(v.towerId)?.headings.has(line.id));
    if (towers && throughTowers) {
      const points = this.routeThroughTowers(line, ends, towers, obstacles, remember);
      return points
        ? withHandles({ ...this.decorateFloatingLine(line, points), ...this.corner(routing) }, vertexPoints)
        : null;
    }

    // Orthogonal / curved: leave and enter each port along its side, passing
    // exactly through every free bend in between (leg by leg, see
    // `OrthogonalRouter.routeLegs`). Without bends, one L/Z between the ends.
    const bends = ends.slice(1, -1).flatMap((e) => (e?.point ? [e.point] : []));
    const key = (pts: Point[]) => pts.map((p) => `${p.x},${p.y}`).join(';');
    let points: Point[] | null = null;
    if (first?.port && last?.port) {
      const [a, b] = [first.port, last.port];
      points = bends.length
        ? remember(`via|${portKey(a)}|${key(bends)}|${portKey(b)}`, () =>
            joinLegs(this.router.routeLegs(a, bends, b, obstacles))
          )
        : remember(`route|${portKey(a)}|${portKey(b)}|${laneOffset}`, () =>
            this.router.route(a, b, obstacles, { laneOffset })
          );
    } else if (first?.port && last?.point) {
      const [a, via] = [first.port, [...bends, last.point]];
      points = remember(`to|${portKey(a)}|${key(via)}`, () => joinLegs(this.router.routeLegs(a, via, null, obstacles)));
    } else if (first?.point && last?.port) {
      // Route from the port end, then read it back in vertex order.
      const [a, via] = [last.port, [...bends].reverse().concat(first.point)];
      points =
        remember(`to|${portKey(a)}|${key(via)}`, () => joinLegs(this.router.routeLegs(a, via, null, obstacles)))
          ?.slice()
          .reverse() ?? null;
    } else {
      // No floating end: draw the resolved free points straight (manual polyline).
      const raw = ends.flatMap((e) => (e?.point ? [e.point] : []));
      points = raw.length >= 2 ? simplify(raw) : null;
    }

    return points
      ? withHandles({ ...this.decorateFloatingLine(line, points), ...this.corner(routing) }, vertexPoints)
      : null;
  }

  /**
   * An orthogonal route through pinned towers: each line crosses a tower at its
   * slot along the tower's axis; between two consecutive towers (a span) it
   * follows the span's shared centre route at its lane offset; the other legs
   * (ends, bends) route as usual, through the slots.
   */
  private routeThroughTowers(
    line: CompositeLine,
    ends: BoxEnd[],
    towers: { plan: TowerPlan; spans: ReadonlyMap<string, Point[]> },
    obstacles: Rect[],
    remember: (key: string, compute: () => Point[] | null) => Point[] | null
  ): Point[] | null {
    const { plan, spans } = towers;
    const stops: Stop[] = [];
    line.vertices.forEach((v, i) => {
      const e = ends[i];
      if (!e) return;
      if (v.kind === 'tower') {
        const t = plan.towers.get(v.towerId);
        const slot = t?.slots.get(line.id);
        const heading = t?.headings.get(line.id);
        if (t && slot && heading !== undefined) {
          // Its own jog on the legs in and out: its offset across the tower.
          const lane = (slot.x - t.at.x) * barDir(t.axis).x + (slot.y - t.at.y) * barDir(t.axis).y;
          stops.push({ kind: 'tower', id: v.towerId, node: { at: slot, heading, lane } });
          return;
        }
      }
      stops.push(e.port ? { kind: 'port', port: e.port } : { kind: 'point', point: e.point });
    });
    if (stops.length < 2) return null;

    // Which consecutive stops are a span with a routed centre, and its lane path.
    const spanPath = (a: Stop, b: Stop): Point[] | null => {
      if (a.kind !== 'tower' || b.kind !== 'tower') return null;
      const span = plan.spans.get(spanKey(a.id, b.id));
      const centre = span && spans.get(span.key);
      if (!span || !centre) return null;
      const [d1, d2] = spanOffsets(plan, span, line.id);
      const lane = offsetOrthogonal(centre, d1, d2);
      const path = span.from === a.id ? lane : lane.reverse();
      return simplify([a.node.at, ...path, b.node.at]);
    };
    const paths = stops.slice(1).map((b, i) => spanPath(stops[i], b));
    const key = JSON.stringify([
      stops.map((st) =>
        st.kind === 'port' ? portKey(st.port) : st.kind === 'tower' ? [st.node.at, st.node.heading] : st.point
      ),
      paths
    ]);
    return remember(`towers|${key}`, () => {
      const legs: Point[][] = [];
      let from = 0;
      paths.forEach((path, i) => {
        if (!path) return;
        if (i > from) legs.push(...this.routeRun(stops.slice(from, i + 1), obstacles));
        legs.push(path);
        from = i + 1;
      });
      if (stops.length - 1 > from) legs.push(...this.routeRun(stops.slice(from), obstacles));
      return legs.length ? joinLegs(legs) : null;
    });
  }

  /** Route a run of stops (no span inside) leg by leg: from a port or tower slot to a port, slot or free end. */
  private routeRun(stops: Stop[], obstacles: Rect[]): Point[][] {
    const first = stops[0];
    const last = stops[stops.length - 1];
    const a: Port | RouteNode =
      first.kind === 'port'
        ? first.port
        : first.kind === 'tower'
          ? first.node
          : { at: first.point, heading: headingToward(first.point, stopPoint(stops[1])) };
    const b = last.kind === 'port' ? last.port : last.kind === 'tower' ? last.node : null;
    const via = stops.slice(1, -1).map((st) => (st.kind === 'tower' ? st.node : stopPoint(st)));
    if (!b) via.push(stopPoint(last));
    return this.router.routeLegs(a, via, b, obstacles);
  }

  /**
   * Each span's centre route: from tower to tower, leaving and arriving along
   * their axes, around the boxes. Only for spans whose lines all route
   * orthogonally (a straight line draws slot to slot).
   */
  private spanRoutes(
    plan: TowerPlan,
    routingOf: ReadonlyMap<string, LineRouting>,
    obstacles: Rect[],
    remember: (span: string, key: string, compute: () => Point[] | null) => Point[] | null
  ): Map<string, Point[]> {
    const out = new Map<string, Point[]>();
    for (const span of plan.spans.values()) {
      const from = plan.towers.get(span.from);
      const to = plan.towers.get(span.to);
      if (!from || !to || !span.lines.every((id) => isOrthogonalRouting(routingOf.get(id) ?? 'straight'))) continue;
      const a: RouteNode = { at: from.at, heading: span.depart };
      const b: RouteNode = { at: to.at, heading: span.arrive };
      const route = remember(span.key, JSON.stringify([a, b]), () =>
        joinLegs(this.router.routeLegs(a, [], b, obstacles))
      );
      if (route) out.set(span.key, route);
    }
    return out;
  }

  /**
   * Every tower to draw: pinned towers at their position with their planned
   * slots (one with lines, none of them drawn, is left out), and riding towers
   * placed along their drawn lines — on a shared span's centre route when all
   * their lines ride the same span, else on their first line.
   */
  private towerLayouts(
    doc: CompositeDocument,
    towers: ReadonlyMap<string, CompositeTower>,
    plan: TowerPlan,
    lines: readonly CompositeLineLayout[],
    spanRoutes: ReadonlyMap<string, Point[]>
  ): TowerLayout[] {
    if (!towers.size) return [];
    // Every drawn line by the towers it passes, and every tower some line passes.
    const drawn = new Map<string, CompositeLineLayout[]>();
    for (const l of lines) {
      for (const v of l.line.vertices)
        if (v.kind === 'tower') drawn.set(v.towerId, [...(drawn.get(v.towerId) ?? []), l]);
    }
    const used = new Set<string>();
    for (const line of doc.allLines()) for (const id of line.towerIds()) used.add(id);

    const out: TowerLayout[] = [];
    for (const tower of towers.values()) {
      const on = drawn.get(tower.id) ?? [];
      if (tower.position) {
        const planned = plan.towers.get(tower.id);
        const shown = new Set(on.map((l) => l.line.id));
        const slots = (planned?.order ?? []).flatMap((lineId) => {
          const at = planned?.slots.get(lineId);
          return at && shown.has(lineId) ? [{ lineId, at }] : [];
        });
        if (!slots.length && used.has(tower.id)) continue;
        out.push(
          towerLayout(
            tower,
            tower.position,
            planned?.axis ?? tower.axis ?? 'h',
            slots,
            this.towerNames,
            planned?.spacing
          )
        );
        continue;
      }
      const riding = this.ridingTower(tower, towers, plan, on, spanRoutes);
      // A tower made to ride for this view is drawn as the document's own.
      const own = doc.getTower(tower.id);
      if (riding) out.push(own && own !== tower ? { ...riding, tower: own } : riding);
    }
    return out;
  }

  /** A riding tower placed along the drawn lines through it (`lines`), or `null` when none is drawn. */
  private ridingTower(
    tower: CompositeTower,
    towers: ReadonlyMap<string, CompositeTower>,
    plan: TowerPlan,
    lines: readonly CompositeLineLayout[],
    spanRoutes: ReadonlyMap<string, Point[]>
  ): TowerLayout | null {
    const indexIn = (l: CompositeLineLayout) =>
      l.line.vertices.findIndex((v) => v.kind === 'tower' && v.towerId === tower.id);
    const on = lines.filter((l) => l.handles);
    if (!on.length) return null;

    // A line's stretch around the tower: the pinned towers before and after it,
    // with only riding towers between, and how far along it the tower is.
    const stretch = (l: CompositeLineLayout) => {
      const vs = l.line.vertices;
      const i = indexIn(l);
      let p = i - 1;
      while (p >= 0 && isRidingVertex(vs[p], towers)) p--;
      let q = i + 1;
      while (q < vs.length && isRidingVertex(vs[q], towers)) q++;
      const a = vs[p];
      const b = vs[q];
      if (a?.kind !== 'tower' || b?.kind !== 'tower') return null;
      if (!plan.towers.has(a.towerId) || !plan.towers.has(b.towerId)) return null;
      return { key: spanKey(a.towerId, b.towerId), from: a.towerId, fraction: (i - p) / (q - p) };
    };
    const first = stretch(on[0]);
    const shared = first && on.every((l) => stretch(l)?.key === first.key) ? first : null;
    const span = shared ? plan.spans.get(shared.key) : undefined;
    const centre = span ? spanRoutes.get(span.key) : undefined;

    let route: Point[];
    let at: Point | null;
    if (shared && span && centre) {
      const f = span.from === shared.from ? shared.fraction : 1 - shared.fraction;
      route = centre;
      at = pointAtArc(centre, f * polylineLength(centre))?.at ?? null;
    } else {
      route = on[0].points;
      at = on[0].handles?.vertices[indexIn(on[0])] ?? null;
    }
    if (!at) return null;
    const point = at;
    const slots = on.flatMap((l) => {
      const slot = nearestPointOn(l.points, point);
      return slot ? [{ lineId: l.line.id, at: slot }] : [];
    });
    // Its circuits' spacing: the pinned tower its lanes come from, if any.
    const near = shared?.from ?? stretch(on[0])?.from;
    const spacing = near ? plan.towers.get(near)?.spacing : undefined;
    return towerLayout(tower, point, tower.axis ?? axisAt(route, point), slots, this.towerNames, spacing);
  }

  /**
   * Resolve a line's vertices against the floating ports: an anchor to its
   * port, a `point` bend as stored, a `rel` bend against the chord between the
   * first and last anchored port (the same frame `lineChordFrame` builds from
   * `handles.vertices`, so an editor's conversion round-trips). Unresolvable
   * vertices (a missing child or feeder; a `rel` bend without a chord) are `null`.
   */
  private resolveFloatingEnds(
    line: CompositeLine,
    resolver: PortResolver,
    towerAt: (towerId: string) => Point | undefined
  ): BoxEnd[] {
    const ports = line.vertices.map((v) =>
      v.kind === 'anchor' ? resolver.resolve(v.instanceId, v.connectionId) : null
    );
    const anchored = ports.filter((p): p is Port => !!p);
    const frame = anchored.length >= 2 ? chordFrame(anchored[0].point, anchored[anchored.length - 1].point) : null;
    return line.vertices.map((v, i): BoxEnd => {
      if (v.kind === 'anchor') {
        const port = ports[i];
        return port ? { port } : null;
      }
      if (v.kind === 'point') return { point: { x: v.x, y: v.y } };
      if (v.kind === 'rel') return frame ? { point: frame.toWorld({ t: v.t, ox: v.ox, oy: v.oy }) } : null;
      // A pinned tower is a point the route passes; a riding one is placed after routing.
      const at = towerAt(v.towerId);
      return at ? { point: at } : null;
    });
  }

  /** Attach the kind's stroke/glyph presentation to a routed floating-line polyline. */
  private decorateFloatingLine(line: CompositeLine, points: Point[]): CompositeLineLayout {
    const layout: CompositeLineLayout = { line, points, kind: line.kind };

    if (line.kind === 'cable') layout.dashArray = CABLE_DASH_ARRAY;

    const midKey = midGlyphKey(line.kind);
    if (midKey) {
      const mid = arcMidpoint(points);
      if (mid) layout.glyph = { key: midKey, at: mid.at, angleDeg: mid.angleDeg };
    }

    // The lead always emits `[feeder, freeEnd]`, so the triangle sits on the last
    // point outward — independent of vertex order.
    if (line.kind === 'demand' && points.length >= 2) {
      const b = points[points.length - 1];
      const a = points[points.length - 2];
      layout.terminus = { key: DEMAND_SYMBOL, at: b, angleDeg: segmentAngleDeg(a, b) };
    }

    return this.withName(this.withLabel(layout));
  }

  /** Attach the consumer's label rows (if any), clearing the transformer glyph. */
  private withLabel(layout: CompositeLineLayout): CompositeLineLayout {
    const rows = this.lineLabels?.(layout.line);
    if (!rows?.length) return layout;
    const label = placeLineLabel(layout.points, rows, layout.glyph ? LINE_LABEL_GLYPH_CLEARANCE : 0);
    if (label) layout.label = label;
    return layout;
  }

  /** Attach the line's own name (if any), clearing the transformer glyph when it sits at the midpoint. */
  private withName(layout: CompositeLineLayout): CompositeLineLayout {
    const name = layout.line.name;
    if (!name) return layout;
    const nameLabel = lineNameLayout(layout, fittedLineNameSize(layout.points, name, this.lineNameFontSize));
    if (nameLabel) layout.nameLabel = nameLabel;
    return layout;
  }

  /**
   * Floating auto-links: same shared-id detection as {@link detectLinks}, but
   * each end resolves to a floating {@link Port} and the tie routes through the
   * orthogonal router (matching the floating lines) when the default routing is
   * `orthogonal`, instead of a straight tip chord.
   */
  /**
   * The auto-links to draw: each shared external id found on two children
   * (claimed ids excepted), with both floating ports resolved.
   */
  private floatingLinkPairs(
    children: ChildLayout[],
    resolver: PortResolver,
    suppressed: Set<string>
  ): FloatingLinkPair[] {
    const index = new Map<string, string[]>();
    for (const child of children) {
      const { layout, instance } = child;
      if (!layout || !instance.resolved) continue;
      for (const conn of instance.resolved.connections()) {
        const isExternal = conn.from.kind === 'external' || conn.to.kind === 'external';
        if (!isExternal) continue;
        for (const id of externalIdsOf(conn)) {
          if (suppressed.has(id)) continue;
          if (!resolver.resolve(instance.id, id)) continue;
          const ends = index.get(id) ?? [];
          ends.push(instance.id);
          index.set(id, ends);
        }
      }
    }

    const pairs: FloatingLinkPair[] = [];
    for (const [connectionId, ends] of index) {
      if (ends.length < 2) continue;
      const [firstId, secondId] = ends;
      const pa = resolver.resolve(firstId, connectionId);
      const pb = resolver.resolve(secondId, connectionId);
      if (pa && pb) pairs.push({ connectionId, firstId, secondId, pa, pb });
    }
    return pairs;
  }

  /** Route the auto-links, each in its bundle lane (see {@link bundleOffsets}). */
  private routeFloatingLinks(
    pairs: FloatingLinkPair[],
    routingDefault: LineRouting,
    obstacles: Rect[],
    offsets: Map<string, number>,
    /** Reuse a remembered route while its key (ports + lane) holds (frozen layout). */
    remember: (id: string, key: string, compute: () => Point[] | null) => Point[] | null = (_id, _key, compute) =>
      compute()
  ): CompositeLink[] {
    const orthogonal = isOrthogonalRouting(routingDefault);
    return pairs.map(({ connectionId, firstId, secondId, pa, pb }) => {
      const laneOffset = offsets.get(`link:${connectionId}`) ?? 0;
      const key = `route|${firstId}|${portKey(pa)}|${secondId}|${portKey(pb)}|${laneOffset}`;
      const routed = orthogonal
        ? remember(connectionId, key, () => this.router.route(pa, pb, obstacles, { laneOffset }))
        : null;
      return {
        connectionId,
        a: { instanceId: firstId, point: pa.point },
        b: { instanceId: secondId, point: pb.point },
        points: routed ?? simplify([pa.point, pb.point]),
        ...this.corner(routingDefault)
      };
    });
  }

  /**
   * Lane offsets for every orthogonally routed line and auto-link with a
   * floating port at both ends, keyed `line:<id>` / `link:<connectionId>`.
   * Routes alone on their pair of box sides get none (they route as before).
   */
  private bundleOffsets(
    doc: CompositeDocument,
    resolver: PortResolver,
    linkPairs: FloatingLinkPair[],
    routingDefault: LineRouting,
    obstacles: Rect[]
  ): Map<string, number> {
    const members: BundleMember[] = [];
    for (const line of this.linesOf(doc)) {
      if (line.kind === 'demand' || !isOrthogonalRouting(line.routing ?? routingDefault)) continue;
      // Bends and pinned towers fix the route: no lane to take.
      if (
        line.vertices.some(
          (v) => v.kind === 'point' || v.kind === 'rel' || (v.kind === 'tower' && doc.getTower(v.towerId)?.pinned)
        )
      )
        continue;
      const first = line.vertices[0];
      const last = line.vertices[line.vertices.length - 1];
      if (first?.kind !== 'anchor' || last?.kind !== 'anchor') continue;
      const a = resolver.resolve(first.instanceId, first.connectionId);
      const b = resolver.resolve(last.instanceId, last.connectionId);
      if (!a || !b) continue;
      members.push({
        key: `line:${line.id}`,
        a,
        b,
        aEnd: sideKey(first.instanceId, a),
        bEnd: sideKey(last.instanceId, b)
      });
    }
    if (isOrthogonalRouting(routingDefault)) {
      for (const p of linkPairs) {
        members.push({
          key: `link:${p.connectionId}`,
          a: p.pa,
          b: p.pb,
          aEnd: sideKey(p.firstId, p.pa),
          bEnd: sideKey(p.secondId, p.pb)
        });
      }
    }
    return laneOffsets(members, (m, off) => this.router.preview(m.a, m.b, obstacles, off));
  }

  /**
   * World position of a child's external connection tip (the arrowhead `at`),
   * or null when the connection is absent, not external, or has no arrow. Shared
   * by auto-link detection and manual-line anchor resolution, so an anchored
   * line end lands exactly where the auto-link would.
   */
  private externalTip(child: ChildLayout, connectionId: string): Point | null {
    const { layout, instance, transform } = child;
    if (!layout || !instance.resolved) return null;
    const el = connectionForExternalId(instance.resolved, connectionId);
    if (!el) return null;
    const isExternal = el.from.kind === 'external' || el.to.kind === 'external';
    if (!isExternal) return null;
    const geo = layout.geometry.get(el.id);
    if (geo?.kind !== 'connection') return null;
    // A branch id resolves to the third winding's arrow tip, not the feeder's.
    if (el.id !== connectionId) return geo.branch ? transform.apply(geo.branch.arrow.at) : null;
    if (!geo.arrow) return null;
    return transform.apply(geo.arrow.at);
  }

  /** Resolve every manual line's vertices to a world polyline (see `CompositeLineLayout`). */
  private resolveLines(
    lines: CompositeLine[],
    children: ChildLayout[],
    defaultRouting: LineRouting | undefined,
    towers: ReadonlyMap<string, CompositeTower>
  ): { lines: CompositeLineLayout[]; plan: TowerPlan } {
    const byId = new Map(children.map((c) => [c.instance.id, c]));
    const resolved = lines.map((line) => {
      // First pass: resolve every anchor to its world tip. This also fixes the
      // chord frame that `rel` bends live in — the segment between the line's
      // first and last resolvable anchor, rebuilt each layout so the bends
      // follow the endpoints under any move, rotation or config change.
      const anchorTips = new Map<number, Point>();
      let firstAnchor: Point | null = null;
      let lastAnchor: Point | null = null;
      line.vertices.forEach((v, i) => {
        if (v.kind !== 'anchor') return;
        const child = byId.get(v.instanceId);
        const tip = child ? this.externalTip(child, v.connectionId) : null;
        if (!tip) return;
        anchorTips.set(i, tip);
        if (!firstAnchor) firstAnchor = tip;
        lastAnchor = tip;
      });
      const frame = firstAnchor && lastAnchor ? chordFrame(firstAnchor, lastAnchor) : null;

      // Second pass: each vertex's world point, `null` when it doesn't resolve
      // (`rel` bends without a frame, like an unresolvable anchor, are dropped)
      // or is a riding tower (placed along the drawn line afterwards).
      const points = line.vertices.map((v, i): Point | null => {
        if (v.kind === 'point') return { x: v.x, y: v.y };
        if (v.kind === 'rel') return frame ? frame.toWorld({ t: v.t, ox: v.ox, oy: v.oy }) : null;
        if (v.kind === 'tower') return towers.get(v.towerId)?.position ?? null;
        return anchorTips.get(i) ?? null;
      });
      return { line, points };
    });

    const plan = planTowers(
      towers,
      resolved.flatMap(({ line, points }) => {
        const input = towerInput(line, points, towers);
        return input ? [input] : [];
      })
    );

    const out: CompositeLineLayout[] = [];
    for (const { line, points } of resolved) {
      const vertexPoints = atSlots(line, points, plan, (p) => p);
      const drawnPoints = vertexPoints.flatMap((p) => (p ? [p] : []));
      if (drawnPoints.length < 2) continue;
      // Apply the drawing style (per-line, else the composite default) to the
      // resolved world path before decorating, so glyphs sit on the drawn line.
      const routing = line.routing ?? defaultRouting ?? 'straight';
      const drawn: CompositeLineLayout = {
        ...this.decorateLine(line, routePolyline(drawnPoints, routing)),
        ...this.corner(routing)
      };
      out.push(withHandles(drawn, vertexPoints));
    }
    return { lines: out, plan };
  }

  /**
   * Attach the kind-driven presentation to a resolved polyline: the cable dash
   * default, the transformer glyph at the arc-length midpoint, and the demand
   * triangle at the line's free (non-anchored) end pointing outward.
   */
  private decorateLine(line: CompositeLine, points: Point[]): CompositeLineLayout {
    const layout: CompositeLineLayout = { line, points, kind: line.kind };

    if (line.kind === 'cable') layout.dashArray = CABLE_DASH_ARRAY;

    const midKey = midGlyphKey(line.kind);
    if (midKey) {
      const glyph = polylineMidpoint(points, midKey);
      if (glyph) layout.glyph = glyph;
    }

    if (line.kind === 'demand') {
      const n = line.vertices.length;
      const lastFree = n > 0 && line.vertices[n - 1].kind !== 'anchor';
      const firstFree = n > 0 && line.vertices[0].kind !== 'anchor';
      if (lastFree) {
        const b = points[points.length - 1];
        const a = points[points.length - 2];
        layout.terminus = { key: DEMAND_SYMBOL, at: b, angleDeg: segmentAngleDeg(a, b) };
      } else if (firstFree) {
        const b = points[0];
        const a = points[1];
        layout.terminus = { key: DEMAND_SYMBOL, at: b, angleDeg: segmentAngleDeg(a, b) };
      }
    }

    return this.withName(this.withLabel(layout));
  }

  /** Every child's external connection tips in world coordinates — the legacy (fixed-connector) snap targets. */
  private externalConnectionTips(children: ChildLayout[]): ExternalConnectionTip[] {
    const tips: ExternalConnectionTip[] = [];
    for (const child of children) {
      const { layout, instance } = child;
      if (!layout || !instance.resolved) continue;
      for (const conn of instance.resolved.connections()) {
        const isExternal = conn.from.kind === 'external' || conn.to.kind === 'external';
        if (!isExternal) continue;
        for (const id of externalIdsOf(conn)) {
          const point = this.externalTip(child, id);
          if (point) tips.push({ instanceId: instance.id, connectionId: id, point });
        }
      }
    }
    return tips;
  }

  /**
   * Two external connections in different children that carry the same id are
   * the same physical asset — link them. Only external endpoints participate;
   * each child contributes at most one endpoint per id (the serializer rejects
   * duplicate ids within a document), so two ends always come from distinct
   * instances. When more than two children share an id, the first two (in
   * insertion order) link, the rest are skipped (documented v1 limitation).
   */
  private detectLinks(
    children: ChildLayout[],
    suppressed: Set<string> = new Set(),
    defaultRouting?: LineRouting
  ): CompositeLink[] {
    const index = new Map<string, { instanceId: string; tip: Point }[]>();

    for (const child of children) {
      const { layout, instance } = child;
      if (!layout || !instance.resolved) continue;
      for (const conn of instance.resolved.connections()) {
        const isExternal = conn.from.kind === 'external' || conn.to.kind === 'external';
        if (!isExternal) continue;
        for (const id of externalIdsOf(conn)) {
          if (suppressed.has(id)) continue;
          const tip = this.externalTip(child, id);
          if (!tip) continue;
          const ends = index.get(id) ?? [];
          ends.push({ instanceId: instance.id, tip });
          index.set(id, ends);
        }
      }
    }

    const links: CompositeLink[] = [];
    for (const [connectionId, ends] of index) {
      if (ends.length < 2) continue;
      const [first, second] = ends;
      // Auto-links have no per-line override, so they follow the composite default.
      const routing = defaultRouting ?? 'straight';
      const points = routePolyline([first.tip, second.tip], routing);
      links.push({
        connectionId,
        a: { instanceId: first.instanceId, point: first.tip },
        b: { instanceId: second.instanceId, point: second.tip },
        points,
        ...this.corner(routing)
      });
    }
    return links;
  }

  /**
   * Keep line texts readable: move each numeric label and name whose default
   * slot overlaps another text, a line, a glyph, a tower (and its name) or a
   * child box to the cheapest
   * clear slot along its line (see `labelCollisions.ts`). Runs after every line
   * is placed, in document order; a text with a clear default slot is untouched.
   */
  private resolveTextCollisions(
    lines: CompositeLineLayout[],
    links: CompositeLink[],
    hangers: HangingTieLayout[],
    children: ChildLayout[],
    towers: TowerLayout[] = []
  ): void {
    // Round 1: hanging-tie labels, arranged per box side. A crowded side makes
    // room by lengthening leads (staggered heights); each lead is its own
    // label's leader.
    const groups = hangerGroups(hangers);
    if (groups.length) resolveLabelGroups(groups, staticTextObstacles(lines, links, hangers, children));
    const { childRects, lineGlyphs, linePolylines } = textObstacleParts(lines, links, children);

    // Round 2: line texts, clear of the final hanging ties and their labels.
    const rects: Rect[] = [...childRects, ...lineGlyphs];
    for (const h of hangers) {
      rects.push(...hangerGlyphBoxes(h));
      if (h.label) rects.push(hangingLabelBox(h.label));
    }
    for (const t of towers) {
      rects.push(towerGlyphBox(t));
      if (t.nameLabel) rects.push(t.nameLabel.box);
    }
    const polylines = [...linePolylines, ...hangers.map((h) => h.points)];

    const texts: LabelCandidate[] = [];
    for (const layout of lines) {
      const label = layout.label;
      if (label) {
        const rows = label.rows.map((r) => r.text);
        const clearance = (slot: TextSlot) => (layout.glyph && slot.fraction === 0.5 ? LINE_LABEL_GLYPH_CLEARANCE : 0);
        const place = (slot: TextSlot) => placeLineLabel(layout.points, rows, clearance(slot), slot);
        texts.push({
          slot: { fraction: 0.5, side: 1 },
          place: (slot) => place(slot),
          apply: (slot) => {
            const moved = place(slot);
            if (!moved) return;
            layout.label = moved;
            layout.labelSlot = slot;
          }
        });
      }
      const name = layout.nameLabel;
      if (name) {
        const stored = layout.line.namePlacement ?? DEFAULT_LINE_NAME_PLACEMENT;
        const sideOf = (slot: TextSlot): LineNameSide =>
          slot.side === 1 ? stored.side : stored.side === 'above' ? 'below' : 'above';
        const place = (slot: TextSlot) => {
          const glyph =
            layout.glyph && slot.fraction === LINE_NAME_ALONG_FRACTION.middle ? LINE_LABEL_GLYPH_CLEARANCE : 0;
          return placeLineName(
            layout.points,
            name.text,
            { ...stored, side: sideOf(slot) },
            glyph,
            name.fontSize,
            slot.fraction,
            slot.offset ?? 0
          );
        };
        texts.push({
          slot: { fraction: LINE_NAME_ALONG_FRACTION[stored.along], side: 1 },
          place: (slot) => place(slot),
          apply: (slot) => {
            layout.nameSlot = {
              fraction: slot.fraction,
              side: sideOf(slot),
              ...(slot.offset ? { offset: slot.offset } : {})
            };
            const moved = lineNameLayout(layout, name.fontSize);
            if (moved) layout.nameLabel = moved;
          }
        });
      }
    }
    resolveLabelCollisions(texts, { polylines, rects });
  }
}

/**
 * The hanging-tie labels as collision-pass groups, one per box side (ties
 * leaving the same box edge), sorted along it. A tie makes room by
 * lengthening its lead `HANGING_STAGGER_STEP` at a time, carrying its glyph,
 * arrowhead and label outward: a free leader (the lead is drawn anyway), and the moved
 * glyph must stay clear too. Each group tries whole-side patterns (see
 * {@link hangerPatterns}).
 */
function hangerGroups(hangers: HangingTieLayout[]): LabelGroup[] {
  const groups = new Map<string, { along: number; width: number; vertical: boolean; text: LabelCandidate }[]>();
  for (const h of hangers) {
    const label = h.label;
    if (!label || h.points.length < 2) continue;
    const start = h.points[0];
    const end = h.points[h.points.length - 1];
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len === 0) continue;
    const dir = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
    const side: BoxSide =
      Math.abs(dir.x) > Math.abs(dir.y) ? (dir.x > 0 ? 'right' : 'left') : dir.y > 0 ? 'down' : 'up';
    const vertical = side === 'up' || side === 'down';
    const reach = hangingReach(h);
    /** The tie's parts with its lead lengthened by `e`. */
    const lengthened = (e: number) => {
      const out = (p: Point): Point => ({ x: p.x + dir.x * e, y: p.y + dir.y * e });
      return {
        tip: out(end),
        ...(h.terminus ? { terminus: { ...h.terminus, at: out(h.terminus.at) } } : {}),
        ...(h.arrow ? { arrow: { ...h.arrow, at: out(h.arrow.at) } } : {})
      };
    };
    // `fraction` encodes the label's alignment on a vertical lead: centred
    // (0.5), leaning right (1) or left (0). A horizontal lead keeps its own.
    const alignOf = (s: TextSlot) => (s.fraction === 1 ? 'start' : s.fraction === 0 ? 'end' : 'middle');
    const text: LabelCandidate = {
      slot: { fraction: 0.5, side: 1 },
      owner: feederKey(h.instanceId, h.connectionId),
      place: (s) => {
        const e = s.offset ?? 0;
        const moved = lengthened(e);
        const box = hangingLabelBox(hangingLabel(label.text, moved.tip, side, alignOf(s), undefined, reach));
        if (!e) return { box };
        return { box, leader: { points: [end, moved.tip], free: true }, extra: hangerGlyphBoxes(moved) };
      },
      apply: (s) => {
        const e = s.offset ?? 0;
        const { tip, terminus, arrow } = lengthened(e);
        h.points = [start, tip];
        if (terminus) h.terminus = terminus;
        if (arrow) h.arrow = arrow;
        h.label = hangingLabel(label.text, tip, side, alignOf(s), undefined, reach);
        if (e) h.stagger = e;
      }
    };
    // One box edge: same child, same side, same edge coordinate (section boxes differ).
    const key = `${h.instanceId}:${side}:${Math.round(vertical ? start.y : start.x)}`;
    const entry = { along: vertical ? start.x : start.y, width: hangingLabelBox(label).width, vertical, text };
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.values()].map((entries) => {
    entries.sort((a, b) => a.along - b.along);
    return {
      texts: entries.map((e) => e.text),
      patterns: hangerPatterns(entries.length, entries[0].vertical, Math.max(...entries.map((e) => e.width)))
    };
  });
}

/**
 * What a filter leaves of the lines and auto-links to a box it hides: the line
 * isn't hidden itself, so each end on a shown box becomes a hanging tie, leaving
 * where the line did, with the line's name (else the feeder's label). `shown` is
 * the filtered layout so far; the ties are arranged around it and move nothing.
 *
 * Box view only: an opened child, like every child in detail view, draws its own
 * feeders. A feeder something still drawn takes gets no tie. Internal (not
 * exported from the package): used by the filters.
 */
export function cutTies(
  layout: CompositeLayout,
  shown: Pick<CompositeLayout, 'children' | 'lines' | 'links' | 'hangers' | 'towers'>,
  cut: { lines: readonly CompositeLineLayout[]; links: readonly CompositeLink[] }
): HangingTieLayout[] {
  if (!layout.boxMode || (!cut.lines.length && !cut.links.length)) return [];
  const tips = new Map(layout.snapTips.map((t) => [feederKey(t.instanceId, t.connectionId), t]));
  const freed = new Map<string, CutFeeder>();
  for (const { connectionId, a, b, kind } of cut.links) {
    for (const end of [a, b]) freed.set(feederKey(end.instanceId, connectionId), { kind });
  }
  for (const { line, kind, dashArray } of cut.lines) {
    for (const v of line.vertices) {
      if (v.kind === 'anchor') freed.set(feederKey(v.instanceId, v.connectionId), { name: line.name, kind, dashArray });
    }
  }
  const out = freeTies(
    shown.children,
    (child, id) => tips.get(feederKey(child, id)),
    takenFeeders(shown.lines, shown.links, shown.hangers),
    freed
  );

  // Everything on screen keeps its spot, its texts included, so they are all fixed here.
  const obstacles = staticTextObstacles(shown.lines, shown.links, [...shown.hangers, ...out], shown.children);
  const texts = [
    ...shown.lines.flatMap((l) => [l.label?.box, l.nameLabel?.box]),
    ...shown.hangers.map((h) => h.label && hangingLabelBox(h.label)),
    ...(shown.towers ?? []).map((t) => t.nameLabel?.box)
  ].filter((r): r is Rect => !!r);
  // A tower's bar is a line, not a box: a text keeps off it, a lead may cross it.
  const bars = (shown.towers ?? []).map((t): Point[] => t.bar);
  // Appended untagged: owners line up by index, and these belong to no tie.
  resolveLabelGroups(hangerGroups(out), {
    ...obstacles,
    polylines: [...obstacles.polylines, ...bars],
    rects: [...obstacles.rects, ...texts]
  });
  return out;
}

/**
 * Union of every child's worldBounds, every link point, every line point (with
 * its label and name boxes) and every hanging tie (with its label): a layout's
 * `bounds`. Internal (not exported from the package): shared by the engine and
 * `filterLayout`, so a filtered layout frames exactly what it still draws.
 */
export function unionLayoutBounds(
  children: readonly ChildLayout[],
  links: readonly CompositeLink[],
  lines: readonly CompositeLineLayout[],
  hangers: readonly HangingTieLayout[],
  towers: readonly TowerLayout[] = []
): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const extend = (p: Point) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const child of children) {
    const b = child.worldBounds;
    extend({ x: b.x, y: b.y });
    extend({ x: b.x + b.width, y: b.y + b.height });
  }
  for (const link of links) for (const p of link.points) extend(p);
  for (const line of lines) {
    for (const p of line.points) extend(p);
    for (const b of [line.label?.box, line.nameLabel?.box]) {
      if (!b) continue;
      extend({ x: b.x, y: b.y });
      extend({ x: b.x + b.width, y: b.y + b.height });
    }
  }
  for (const h of hangers) {
    for (const p of h.points) extend(p);
    if (h.arrow) extend(h.arrow.at);
    if (h.label) {
      const b = hangingLabelBox(h.label);
      extend({ x: b.x, y: b.y });
      extend({ x: b.x + b.width, y: b.y + b.height });
    }
  }

  for (const t of towers) {
    for (const p of t.bar) extend(p);
    const { at, r } = t.circle;
    extend({ x: at.x - r, y: at.y - r });
    extend({ x: at.x + r, y: at.y + r });
    const b = t.nameLabel?.box;
    if (b) {
      extend({ x: b.x, y: b.y });
      extend({ x: b.x + b.width, y: b.y + b.height });
    }
  }

  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
