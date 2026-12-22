import type { TowerAxis } from '@sld-kit/schema';
import type { Point, Rect } from '../layout/geometry';
import type { Heading } from './avoid';
import type { CompositeTower } from './CompositeTower';
import {
  PARALLEL_LANE_SPACING,
  TOWER_BAR_MIN_TICK,
  TOWER_BAR_OVERHANG,
  TOWER_CIRCLE_RADIUS,
  TOWER_NAME_FONT_SIZE,
  TOWER_NAME_GAP
} from './layout-constants';
import { pointAtArc, vertexArcPositions } from './polyline';

/**
 * Transmission towers in the layout (ADR 0007): where each circuit crosses a
 * pinned tower, which lines share a span, in what order the circuits run, and
 * where riding towers and every tower's glyph sit. Pure geometry: the engine
 * routes the legs and spans with its router.
 */

/** One node of a line's route as the planner sees it: a point, and the pinned tower it is, if any. */
export interface TowerRouteNode {
  point: Point;
  towerId?: string;
}

/** A line through pinned towers: its route nodes in vertex order (ends, bends, pinned towers). */
export interface TowerLineInput {
  id: string;
  nodes: TowerRouteNode[];
}

/** A pinned tower, planned. */
export interface PinnedTowerPlan {
  id: string;
  at: Point;
  axis: TowerAxis;
  /** The lines across the tower, in bar order (top to bottom for `h`, left to right for `v`). */
  order: string[];
  /** Where each line crosses the tower: its slot on the bar. */
  slots: Map<string, Point>;
  /** Which way each line travels through the tower (along its axis). */
  headings: Map<string, Heading>;
  /** The distance between neighbouring slots. */
  spacing: number;
}

/**
 * The stretch between two pinned towers that are consecutive on one or more
 * lines, in a fixed direction (`from` → `to`, as the first line met runs it).
 * Its lines share one centre route, each drawn offset by its slots.
 */
export interface SpanPlan {
  key: string;
  from: string;
  to: string;
  lines: string[];
  /** The centre route's heading leaving `from` and arriving at `to` (each along its tower's axis). */
  depart: Heading;
  arrive: Heading;
}

export interface TowerPlan {
  towers: Map<string, PinnedTowerPlan>;
  spans: Map<string, SpanPlan>;
}

/** Unordered key of the span between two towers. */
export const spanKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const axisDir = (axis: TowerAxis): Point => (axis === 'h' ? { x: 1, y: 0 } : { x: 0, y: 1 });
/** The tower's bar direction (across its axis): the direction slots are ordered in. */
export const barDir = (axis: TowerAxis): Point => (axis === 'h' ? { x: 0, y: 1 } : { x: 1, y: 0 });
const dot = (p: Point, q: Point) => p.x * q.x + p.y * q.y;
const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });

/** The heading along `axis`, forward when `sign >= 0`. */
const headingAlong = (axis: TowerAxis, sign: number): Heading =>
  axis === 'h' ? (sign >= 0 ? 0 : 2) : sign >= 0 ? 1 : 3;
const opposite = (h: Heading): Heading => ((h + 2) % 4) as Heading;
const isForward = (h: Heading) => h === 0 || h === 1;

/**
 * Which side of a route travelling `h` its bar direction points to: +1 when a
 * positive slot sits on the route's right, -1 on its left. A lane offset to the
 * right is then `slot * sideOf(h, axis)`.
 */
export function sideOf(h: Heading, axis: TowerAxis): number {
  // Right-hand normal of the heading: right → down, down → left, left → up, up → right.
  const normal: Point = [
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 1, y: 0 }
  ][h];
  return Math.sign(dot(normal, barDir(axis))) || 1;
}

/** Above this many circuits on one tower, keep the initial order instead of searching every permutation. */
const MAX_SEARCHED_CIRCUITS = 6;
/**
 * A crossing inside a span weighs more than one where lines leave a tower: a
 * shared corridor stays parallel, and an unavoidable crossing happens where
 * the circuits part.
 */
const SPAN_CROSSING_COST = 2;
/** Ordering sweeps over the towers (each can only lower the crossing count). */
const ORDER_SWEEPS = 3;

interface Through {
  line: string;
  prev: TowerRouteNode;
  next: TowerRouteNode;
}

/**
 * Plan every pinned tower the lines pass: its axis (stored, else the dominant
 * direction its lines run through it), its circuit order (stored
 * `circuitOrder` first, else the order with the fewest crossings, on the
 * spans it shares and where the lines leave it), each line's slot and heading,
 * and the spans between consecutive pinned towers. `spacing` is the slot
 * spacing, for every tower or by tower id.
 */
export function planTowers(
  towers: ReadonlyMap<string, CompositeTower>,
  lines: readonly TowerLineInput[],
  spacing: number | ((towerId: string) => number) = PARALLEL_LANE_SPACING
): TowerPlan {
  const spacingOf = typeof spacing === 'number' ? () => spacing : spacing;
  // Who passes each tower, with their neighbouring nodes.
  const through = new Map<string, Through[]>();
  for (const line of lines) {
    line.nodes.forEach((node, i) => {
      if (!node.towerId || i === 0 || i === line.nodes.length - 1) return;
      const at = towers.get(node.towerId)?.position;
      if (!at) return;
      const list = through.get(node.towerId) ?? [];
      list.push({ line: line.id, prev: line.nodes[i - 1], next: line.nodes[i + 1] });
      through.set(node.towerId, list);
    });
  }

  const plans = new Map<string, PinnedTowerPlan>();
  for (const [id, list] of through) {
    const tower = towers.get(id);
    if (!tower?.position) continue;
    const at = tower.position;
    const axis: TowerAxis = tower.axis ?? autoAxis(at, list);
    plans.set(id, { id, at, axis, order: [], slots: new Map(), headings: new Map(), spacing: spacingOf(id) });
  }

  // Spans: consecutive pinned towers on a line, directed as the first line runs them.
  const spans = new Map<string, SpanPlan>();
  for (const line of lines) {
    for (let i = 0; i + 1 < line.nodes.length; i++) {
      const a = line.nodes[i].towerId;
      const b = line.nodes[i + 1].towerId;
      const pa = a ? plans.get(a) : undefined;
      const pb = b ? plans.get(b) : undefined;
      if (!a || !b || !pa || !pb) continue;
      const key = spanKey(a, b);
      const span = spans.get(key);
      if (span) {
        if (!span.lines.includes(line.id)) span.lines.push(line.id);
        continue;
      }
      const d = sub(pb.at, pa.at);
      spans.set(key, {
        key,
        from: a,
        to: b,
        lines: [line.id],
        depart: headingAlong(pa.axis, dot(d, axisDir(pa.axis))),
        arrive: headingAlong(pb.axis, dot(d, axisDir(pb.axis)))
      });
    }
  }

  // Each line's heading through each tower: along its spans when it has one,
  // else the way it runs from its previous node to its next.
  for (const line of lines) {
    line.nodes.forEach((node, i) => {
      const plan = node.towerId ? plans.get(node.towerId) : undefined;
      if (!plan || i === 0 || i === line.nodes.length - 1) return;
      const id = plan.id;
      const next = line.nodes[i + 1].towerId;
      const prev = line.nodes[i - 1].towerId;
      const out = next ? spans.get(spanKey(id, next)) : undefined;
      const inn = prev ? spans.get(spanKey(prev, id)) : undefined;
      let h: Heading;
      if (out) h = out.from === id ? out.depart : opposite(out.arrive);
      else if (inn) h = inn.to === id ? inn.arrive : opposite(inn.depart);
      else {
        const dir = axisDir(plan.axis);
        const along = dot(sub(line.nodes[i + 1].point, line.nodes[i - 1].point), dir);
        h = headingAlong(plan.axis, along || dot(sub(line.nodes[i + 1].point, plan.at), dir));
      }
      plan.headings.set(line.id, h);
    });
  }

  orderCircuits(towers, plans, spans, through);
  return { towers: plans, spans };
}

/**
 * The groups of pinned towers that spans join (consecutive on some line), each
 * with the lines through it: a corridor, whose lanes keep one spacing.
 */
export function towerGroups(lines: readonly TowerLineInput[]): { towers: Set<string>; lines: Set<string> }[] {
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    let r = id;
    while (parent.get(r) !== r) r = parent.get(r) ?? r;
    parent.set(id, r);
    return r;
  };
  const add = (id: string) => {
    if (!parent.has(id)) parent.set(id, id);
  };
  for (const line of lines) {
    let prev: string | undefined;
    for (const node of line.nodes) {
      if (node.towerId) {
        add(node.towerId);
        if (prev) parent.set(root(node.towerId), root(prev));
      }
      prev = node.towerId;
    }
  }
  const groups = new Map<string, { towers: Set<string>; lines: Set<string> }>();
  for (const id of parent.keys()) {
    const r = root(id);
    const g = groups.get(r) ?? { towers: new Set<string>(), lines: new Set<string>() };
    g.towers.add(id);
    groups.set(r, g);
  }
  for (const line of lines) {
    for (const node of line.nodes) if (node.towerId) groups.get(root(node.towerId))?.lines.add(line.id);
  }
  return [...groups.values()];
}

/**
 * A pinned tower's derived axis: the one its lines go *through* it along, with
 * their neighbours on either side of it. Along an axis, a line whose previous
 * and next nodes lie on opposite sides scores the nearer one's distance; one
 * whose neighbours lie on the same side (it would have to double back to
 * cross the bar) loses it. Ties go to the dominant direction from each line's
 * previous node to its next.
 */
function autoAxis(at: Point, list: readonly Through[]): TowerAxis {
  const score = (axis: TowerAxis) =>
    list.reduce((sum, t) => {
      const dir = axisDir(axis);
      const dp = dot(sub(t.prev.point, at), dir);
      const dn = dot(sub(t.next.point, at), dir);
      const reach = Math.min(Math.abs(dp), Math.abs(dn));
      return sum + (dp * dn < 0 ? reach : -reach);
    }, 0);
  const h = score('h');
  const v = score('v');
  if (Math.abs(h - v) > 1e-6) return v > h ? 'v' : 'h';
  let sx = 0;
  let sy = 0;
  for (const t of list) {
    const d = sub(t.next.point, t.prev.point);
    sx += Math.abs(d.x);
    sy += Math.abs(d.y);
  }
  return sy > sx ? 'v' : 'h';
}

/** Set each tower's `order` and `slots`: stored orders as given, the rest by crossing count. */
function orderCircuits(
  towers: ReadonlyMap<string, CompositeTower>,
  plans: Map<string, PinnedTowerPlan>,
  spans: Map<string, SpanPlan>,
  through: Map<string, Through[]>
): void {
  // Slot offsets along each tower's bar, by line.
  const offset = new Map<string, Map<string, number>>();
  const setOrder = (plan: PinnedTowerPlan, order: string[]) => {
    plan.order = order;
    const n = order.length;
    offset.set(plan.id, new Map(order.map((line, k) => [line, (k - (n - 1) / 2) * plan.spacing])));
  };
  const s = (towerId: string, line: string) => offset.get(towerId)?.get(line) ?? 0;

  /** Where a line's neighbouring node sits across a tower's bar (a pinned tower: the line's slot there). */
  const lateral = (plan: PinnedTowerPlan, node: TowerRouteNode, line: string): number => {
    const other = node.towerId ? plans.get(node.towerId) : undefined;
    const p = other
      ? {
          x: other.at.x + barDir(other.axis).x * s(other.id, line),
          y: other.at.y + barDir(other.axis).y * s(other.id, line)
        }
      : node.point;
    return dot(sub(p, plan.at), barDir(plan.axis));
  };

  /** Crossings where the lines leave a tower on the same side towards different places. */
  const exitCost = (id: string): number => {
    const plan = plans.get(id);
    const list = through.get(id);
    if (!plan || !list) return 0;
    let cost = 0;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        for (const forward of [true, false]) {
          const xa = isForward(plan.headings.get(a.line) ?? 0) === forward ? a.next : a.prev;
          const xb = isForward(plan.headings.get(b.line) ?? 0) === forward ? b.next : b.prev;
          if (xa.towerId && xa.towerId === xb.towerId) continue; // a shared span: counted there
          const ds = s(id, a.line) - s(id, b.line);
          const dl = lateral(plan, xa, a.line) - lateral(plan, xb, b.line);
          if (ds * dl < -1e-6) cost++;
        }
      }
    }
    return cost;
  };

  /** Crossings within a span: two lines in one order at one end, the other order at the other. */
  const spanCost = (span: SpanPlan): number => {
    const from = plans.get(span.from);
    const to = plans.get(span.to);
    if (!from || !to) return 0;
    const flip = sideOf(span.depart, from.axis) * sideOf(span.arrive, to.axis);
    let cost = 0;
    for (let i = 0; i < span.lines.length; i++) {
      for (let j = i + 1; j < span.lines.length; j++) {
        const [a, b] = [span.lines[i], span.lines[j]];
        const d1 = s(from.id, a) - s(from.id, b);
        const d2 = s(to.id, a) - s(to.id, b);
        if (d1 * d2 * flip < -1e-6) cost += SPAN_CROSSING_COST;
      }
    }
    return cost;
  };

  const spansAt = new Map<string, SpanPlan[]>();
  for (const span of spans.values()) {
    for (const id of [span.from, span.to]) spansAt.set(id, [...(spansAt.get(id) ?? []), span]);
  }
  const neighbours = new Map<string, Set<string>>();
  for (const [id, list] of through) {
    const set = new Set<string>();
    for (const t of list) for (const n of [t.prev, t.next]) if (n.towerId && plans.has(n.towerId)) set.add(n.towerId);
    neighbours.set(id, set);
  }
  /** Every crossing a tower's order affects. */
  const costAround = (id: string): number =>
    (spansAt.get(id) ?? []).reduce((sum, span) => sum + spanCost(span), 0) +
    exitCost(id) +
    [...(neighbours.get(id) ?? [])].reduce((sum, n) => sum + exitCost(n), 0);

  // Initial orders: stored ones as given (missing lines after, unknown ids
  // dropped); the rest by where each line's neighbours sit across the bar.
  const free: PinnedTowerPlan[] = [];
  for (const plan of plans.values()) {
    const list = through.get(plan.id) ?? [];
    const lines = list.map((t) => t.line);
    const key = new Map(
      list.map((t) => [
        t.line,
        (dot(sub(t.prev.point, plan.at), barDir(plan.axis)) + dot(sub(t.next.point, plan.at), barDir(plan.axis))) / 2
      ])
    );
    const byKey = (a: string, b: string) =>
      (key.get(a) ?? 0) - (key.get(b) ?? 0) || lines.indexOf(a) - lines.indexOf(b);
    const stored = towers.get(plan.id)?.circuitOrder;
    if (stored) {
      const fixed = stored.filter((l, i) => lines.includes(l) && stored.indexOf(l) === i);
      setOrder(plan, [...fixed, ...lines.filter((l) => !fixed.includes(l)).sort(byKey)]);
    } else {
      setOrder(plan, [...lines].sort(byKey));
      if (lines.length >= 2 && lines.length <= MAX_SEARCHED_CIRCUITS) free.push(plan);
    }
  }

  // Coordinate descent: each free tower in turn takes the order with the
  // fewest crossings around it, the others held; stop when nothing improves.
  for (let sweep = 0; sweep < ORDER_SWEEPS; sweep++) {
    let changed = false;
    for (const plan of free) {
      const current = plan.order;
      let best = current;
      let bestCost = costAround(plan.id);
      if (bestCost === 0) continue;
      for (const order of permutations(current)) {
        setOrder(plan, order);
        const cost = costAround(plan.id);
        if (cost < bestCost) {
          bestCost = cost;
          best = order;
          if (cost === 0) break;
        }
      }
      setOrder(plan, best);
      if (best !== current) changed = true;
    }
    if (!changed) break;
  }

  for (const plan of plans.values()) {
    const b = barDir(plan.axis);
    for (const line of plan.order) {
      const o = s(plan.id, line);
      plan.slots.set(line, { x: plan.at.x + b.x * o, y: plan.at.y + b.y * o });
    }
  }
}

/** All orderings of `items`, the identity first. */
function* permutations<T>(items: T[]): Generator<T[]> {
  if (items.length <= 1) {
    yield items;
    return;
  }
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permutations(rest)) yield [items[i], ...tail];
  }
}

/**
 * A line's lane offsets on a span, to the right of the span's centre route in
 * its `from` → `to` direction: at the start and at the end (see
 * `offsetOrthogonal`). They differ when the line sits elsewhere in each
 * tower's order.
 */
export function spanOffsets(plan: TowerPlan, span: SpanPlan, line: string): [number, number] {
  const from = plan.towers.get(span.from);
  const to = plan.towers.get(span.to);
  if (!from || !to) return [0, 0];
  const across = (p: PinnedTowerPlan) => {
    const slot = p.slots.get(line);
    return slot ? dot(sub(slot, p.at), barDir(p.axis)) : 0;
  };
  return [across(from) * sideOf(span.depart, from.axis), across(to) * sideOf(span.arrive, to.axis)];
}

/**
 * Fill in the unplaced vertices of a drawn line (riding towers, `null`):
 * spaced evenly along the route between the nearest placed vertices around
 * them. `vertices` is one entry per line vertex; placed ones lie on `points`.
 */
export function spaceAlong(points: Point[], vertices: readonly (Point | null)[]): (Point | null)[] {
  const placed = vertices.flatMap((v, i) => (v ? [{ i, v }] : []));
  if (placed.length < 2) return [...vertices];
  const arcs = vertexArcPositions(
    points,
    placed.map((p) => p.v)
  );
  if (arcs.length !== placed.length) return [...vertices];
  const out = [...vertices];
  for (let k = 0; k + 1 < placed.length; k++) {
    const [lo, hi] = [placed[k], placed[k + 1]];
    const m = hi.i - lo.i - 1;
    for (let j = 1; j <= m; j++) {
      const at = pointAtArc(points, arcs[k] + ((arcs[k + 1] - arcs[k]) * j) / (m + 1));
      if (at) out[lo.i + j] = at.at;
    }
  }
  return out;
}

/** The axis of the route's segment nearest `p`: `h` when it runs more across than down. */
export function axisAt(points: readonly Point[], p: Point): TowerAxis {
  let best = Infinity;
  let axis: TowerAxis = 'h';
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
    if (d < best - 1e-9) {
      best = d;
      axis = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
    }
  }
  return axis;
}

/** Where a tower's name sits: beyond its bar's far end. */
export interface TowerNameLayout {
  x: number;
  y: number;
  textAnchor: 'start' | 'middle' | 'end';
  fontSize: number;
  text: string;
  /** Approximate extent, for bounds. */
  box: Rect;
}

/** A transmission tower as drawn (see `CompositeLayout.towers`). */
export interface TowerLayout {
  tower: CompositeTower;
  /** The tower's point: its pinned position, or where it rides its lines. */
  at: Point;
  /** The direction its circuits run through it. */
  axis: TowerAxis;
  pinned: boolean;
  /** Each circuit's crossing point, in bar order (top to bottom for `h`, left to right for `v`). */
  slots: { lineId: string; at: Point }[];
  /**
   * The bar across every circuit, a little past the outermost ones. Never
   * longer than its circuits need a lane apart: a circuit whose route strays
   * from the tower (a line re-routed off a shared stretch) doesn't stretch it.
   */
  bar: [Point, Point];
  /** The open circle, in the middle of the bar. */
  circle: { at: Point; r: number };
  /** The tower's name (its code), when it has one and names are shown. */
  nameLabel?: TowerNameLayout;
}

const NAME_CHAR_WIDTH = 0.6;

/**
 * A tower's glyph from its point, axis and circuits: a bar across the axis
 * spanning every slot plus {@link TOWER_BAR_OVERHANG} (and at least
 * {@link TOWER_BAR_MIN_TICK} past the circle), and the open circle in the bar's
 * middle. Slots are ordered along the bar.
 *
 * The glyph keeps its proportions: a slot further from the tower than its
 * circuits' lanes reach (the line runs elsewhere) doesn't widen the bar, which
 * then takes its natural length, `spacing` per circuit gap, centred on the
 * slots that do pass the tower.
 */
export function towerLayout(
  tower: CompositeTower,
  at: Point,
  axis: TowerAxis,
  slots: { lineId: string; at: Point }[],
  showName: boolean,
  spacing: number = PARALLEL_LANE_SPACING
): TowerLayout {
  const b = barDir(axis);
  const across = slots.map((sl) => dot(sub(sl.at, at), b));
  // How far the circuits' lanes reach either side of the tower, plus a lane's slack.
  const half = (Math.max(slots.length - 1, 0) * spacing) / 2;
  const reach = half + spacing;
  const near = across.filter((t, i) => Math.hypot(slots[i].at.x - at.x, slots[i].at.y - at.y) <= reach);
  let lo = across.length ? Math.min(...across) : 0;
  let hi = across.length ? Math.max(...across) : 0;
  if (near.length < across.length) {
    const centre = near.length ? near.reduce((sum, t) => sum + t, 0) / near.length : 0;
    lo = centre - half;
    hi = centre + half;
  }
  const point = (t: number): Point => ({ x: at.x + b.x * t, y: at.y + b.y * t });
  const ordered = slots.map((sl, i) => ({ sl, t: across[i] })).sort((p, q) => p.t - q.t);
  // Past the outermost circuits, and always a tick past the circle (a single circuit).
  const overhang = Math.max(TOWER_BAR_OVERHANG, TOWER_CIRCLE_RADIUS + TOWER_BAR_MIN_TICK - (hi - lo) / 2);
  const bar: [Point, Point] = [point(lo - overhang), point(hi + overhang)];
  const layout: TowerLayout = {
    tower,
    at,
    axis,
    pinned: tower.pinned,
    slots: ordered.map((o) => o.sl),
    bar,
    circle: { at: point((lo + hi) / 2), r: TOWER_CIRCLE_RADIUS }
  };
  if (showName && tower.name) layout.nameLabel = towerName(tower.name, axis, bar);
  return layout;
}

/** The name beyond the bar's first end: above a vertical bar, left of a horizontal one. */
/** A tower glyph's bounds (bar + circle), e.g. as an obstacle for line texts. */
export function towerGlyphBox(t: TowerLayout): Rect {
  const { at, r } = t.circle;
  const xs = [t.bar[0].x, t.bar[1].x, at.x - r, at.x + r];
  const ys = [t.bar[0].y, t.bar[1].y, at.y - r, at.y + r];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function towerName(text: string, axis: TowerAxis, bar: [Point, Point]): TowerNameLayout {
  const fontSize = TOWER_NAME_FONT_SIZE;
  const width = text.length * fontSize * NAME_CHAR_WIDTH;
  const [end] = bar;
  if (axis === 'h') {
    const y = end.y - TOWER_NAME_GAP;
    return {
      x: end.x,
      y,
      textAnchor: 'middle',
      fontSize,
      text,
      box: { x: end.x - width / 2, y: y - fontSize, width, height: fontSize * 1.2 }
    };
  }
  const x = end.x - TOWER_NAME_GAP;
  const y = end.y + fontSize * 0.35;
  return {
    x,
    y,
    textAnchor: 'end',
    fontSize,
    text,
    box: { x: x - width, y: y - fontSize, width, height: fontSize * 1.2 }
  };
}
