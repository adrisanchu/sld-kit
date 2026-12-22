import type { Point, Rect } from '../layout/geometry';
import { headingOf, inflate, insideRect, orthogonalPath, polylineHitsAny, straightenJogs, type Heading } from './avoid';
import { ALIGN_TOLERANCE, MIN_JOG, OBSTACLE_CLEARANCE, STUB_LENGTH } from './layout-constants';
import { Port, type BoxSide } from './ports';
import { simplify } from './polyline';

/** Obstacle-avoidance knobs for {@link OrthogonalRouter}. */
export interface OrthogonalRouterOptions {
  /** Route around obstacle rects passed to `route`/`toPoint` (default `true`). */
  avoidObstacles?: boolean;
  /** Gap kept between a routed line and every obstacle (default {@link OBSTACLE_CLEARANCE}). */
  clearance?: number;
  /** Jogs shorter than this are straightened away when possible (default {@link MIN_JOG}; `0` disables). */
  minJog?: number;
}

/** Per-route options for {@link OrthogonalRouter.route}. */
export interface RouteOptions {
  /** Shift of a Z's mid-line jog off the midpoint, in world px (default 0). */
  laneOffset?: number;
}

const SIDE_HEADING: Record<BoxSide, Heading> = { right: 0, down: 1, left: 2, up: 3 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Orthogonal connector router for floating connectors. Each end leaves its port perpendicular to its edge by a
 * fixed stub, then the two stub ends are joined with a Manhattan L or Z chosen
 * from their exit axes. Aligned facing ports collapse to a straight line; offset
 * ones get a single mid-line jog.
 *
 * Obstacle avoidance: given obstacle rects (the composite's child boxes), a
 * route whose L/Z would cut through one is re-routed around them by a
 * minimal-bend orthogonal search (see `avoid.ts`). When nothing is in the way
 * the L/Z is returned unchanged — the fast path — so avoidance never perturbs
 * an already-clean route. Deterministic: same input, same path.
 */
export class OrthogonalRouter {
  constructor(
    private readonly stub = STUB_LENGTH,
    /** Near-alignment snap distance; `0` disables the snap (exact geometry only). */
    private readonly alignTolerance = ALIGN_TOLERANCE,
    private readonly options: OrthogonalRouterOptions = {}
  ) {}

  /**
   * Route between two floating ports, entering/leaving along each port's side.
   * `obstacles` (world rects, un-inflated) are routed around when in the way.
   * `laneOffset` shifts a Z's mid-line jog off the midpoint (world px, along the
   * jog's axis), so parallel routes between the same box sides don't share it.
   */
  route(a: Port, b: Port, obstacles: Rect[] = [], opts: RouteOptions = {}): Point[] {
    const { bAligned, a1, b1, mid } = this.plan(a, b, obstacles, opts.laneOffset ?? 0);
    const ends = [a1, b1];
    const avoided = this.avoid(
      mid,
      SIDE_HEADING[a.side],
      b1,
      oppositeHeading(SIDE_HEADING[bAligned.side]),
      obstacles,
      ends
    );
    return this.straighten(simplify([a.point, ...(avoided ?? mid), bAligned.point]), obstacles, ends);
  }

  /**
   * The L/Z {@link route} starts from, before any obstacle detour: what a bundle
   * of parallel routes compares when choosing which one takes which lane.
   */
  preview(a: Port, b: Port, obstacles: Rect[] = [], laneOffset = 0): Point[] {
    const { bAligned, mid } = this.plan(a, b, obstacles, laneOffset);
    return simplify([a.point, ...mid, bAligned.point]);
  }

  private plan(a: Port, b: Port, obstacles: Rect[], laneOffset: number) {
    const bAligned = this.snapAligned(a, b);
    const [la, lb] = this.capFacing(a, bAligned, this.stubFor(a, obstacles), this.stubFor(bAligned, obstacles));
    const a1 = a.stub(la);
    const b1 = bAligned.stub(lb);
    const mid = [a1, ...this.join(a1, a.axis, b1, bAligned.axis, laneOffset), b1];
    return { bAligned, a1, b1, mid };
  }

  /**
   * Facing ports closer than their two stubs would overshoot each other and the
   * route would double back on itself. Cap both stubs at half the gap, so the
   * join lands between them as a clean Z (or a straight run).
   */
  private capFacing(a: Port, b: Port, la: number, lb: number): [number, number] {
    const oa = a.outward;
    const ob = b.outward;
    if (oa.x !== -ob.x || oa.y !== -ob.y) return [la, lb]; // not facing each other
    const gap = (b.point.x - a.point.x) * oa.x + (b.point.y - a.point.y) * oa.y;
    if (gap <= 0 || la + lb <= gap) return [la, lb];
    return [Math.min(la, gap / 2), Math.min(lb, gap / 2)];
  }

  /**
   * Remove small jogs left by the search (a run hugging a clearance edge a few
   * px off the port's line) — see `straightenJogs`. Only while avoiding, so a
   * route with no obstacles stays exactly the phase-1 L/Z.
   */
  private straighten(points: Point[], obstacles: Rect[], ends: Point[]): Point[] {
    const minJog = this.options.minJog ?? MIN_JOG;
    if (!this.avoiding(obstacles) || minJog <= 0) return points;
    return straightenJogs(points, this.activeObstacles(obstacles, ends).raw, minJog);
  }

  /**
   * The obstacles a route must respect, raw and inflated by the clearance. A rect
   * whose inflated form still contains one of `ends` (diagrams overlapping so
   * much that no clear exit exists) is dropped, so the line can always be drawn.
   */
  private activeObstacles(obstacles: Rect[], ends: Point[]): { raw: Rect[]; inflated: Rect[] } {
    const clearance = this.options.clearance ?? OBSTACLE_CLEARANCE;
    const raw: Rect[] = [];
    const inflated: Rect[] = [];
    for (const r of obstacles) {
      const big = inflate(r, clearance);
      if (ends.some((p) => insideRect(p, big))) continue;
      raw.push(r);
      inflated.push(big);
    }
    return { raw, inflated };
  }

  /**
   * Exit stub length for a port. A port inside its own diagram (a detail-view
   * arrow tip, see {@link Port.owner}) gets an **escape stem**: long enough to
   * leave the owner's frame plus the clearance, so its own diagram can stay an
   * obstacle for the rest of the route. Box-perimeter ports, and every port when
   * avoidance is off, keep the fixed stub.
   */
  private stubFor(port: Port, obstacles: Rect[]): number {
    if (!port.owner || !this.avoiding(obstacles)) return this.stub;
    const r = inflate(port.owner, this.options.clearance ?? OBSTACLE_CLEARANCE);
    const { x, y } = port.point;
    const toEdge = { right: r.x + r.width - x, left: x - r.x, down: r.y + r.height - y, up: y - r.y }[port.side];
    return Math.max(this.stub, toEdge);
  }

  private avoiding(obstacles: Rect[]): boolean {
    return this.options.avoidObstacles !== false && obstacles.length > 0;
  }

  /**
   * The obstacle-avoiding detour for a stub-to-stub run, or `null` to keep `mid`
   * (avoidance off, nothing in the way, or no path exists). Obstacles are
   * inflated by the clearance. Each port's own diagram stays an obstacle (its
   * escape stem already cleared it); only a rect that still contains one of
   * `ends` — diagrams overlapping so much that no clear exit exists — is dropped
   * so the line can always be drawn.
   */
  private avoid(
    mid: Point[],
    startHeading: Heading,
    end: Point,
    endHeading: Heading | null,
    obstacles: Rect[],
    ends: Point[]
  ): Point[] | null {
    if (!this.avoiding(obstacles)) return null;
    const rects = this.activeObstacles(obstacles, ends).inflated;
    if (!polylineHitsAny(mid, rects)) return null; // fast path: the L/Z is already clear
    const start = mid[0];
    const corners = orthogonalPath(start, startHeading, end, endHeading, rects);
    return corners ? [start, ...corners, end] : null;
  }

  /**
   * Nudge `b` onto `a`'s trunk line when the two share an axis and are within
   * the align tolerance (default {@link ALIGN_TOLERANCE}), so a near-aligned pair draws as one straight run
   * instead of a tiny mid-line jog. The shift is sub-tolerance, so `b` stays on
   * its box perimeter. A detail-view arrow tip ({@link Port.owner}) is a fixed
   * point of its drawing, so it never moves: the line would detach from it.
   */
  private snapAligned(a: Port, b: Port): Port {
    if (a.axis !== b.axis || b.owner) return b;
    if (a.axis === 'v' && Math.abs(a.point.x - b.point.x) <= this.alignTolerance)
      return new Port({ x: a.point.x, y: b.point.y }, b.side, b.owner);
    if (a.axis === 'h' && Math.abs(a.point.y - b.point.y) <= this.alignTolerance)
      return new Port({ x: b.point.x, y: a.point.y }, b.side, b.owner);
    return b;
  }

  /** A dangling lead: a straight stub off a single port (a node-relative free end). */
  lead(port: Port, length: number): Point[] {
    return [port.point, port.stub(length)];
  }

  /**
   * Route from a floating port to a fixed free point: leave along the port's
   * side, then turn once to reach the point on the remaining axis.
   */
  toPoint(port: Port, target: Point, obstacles: Rect[] = []): Point[] {
    const p1 = port.stub(this.stubFor(port, obstacles));
    const corner = port.axis === 'h' ? { x: target.x, y: p1.y } : { x: p1.x, y: target.y };
    const mid = [p1, corner, target];
    const ends = [p1, target];
    const avoided = this.avoid(mid, SIDE_HEADING[port.side], target, null, obstacles, ends);
    return this.straighten(simplify([port.point, ...(avoided ?? mid)]), obstacles, ends);
  }

  /**
   * Route through fixed points: leave port `a`, pass exactly through every
   * point of `via` in order, then enter port `b` — or, when `b` is null, end at
   * the last `via` point (a free end). Each leg is planned as the fewest-bend L
   * or Z that never doubles back on the run before it, detoured around
   * `obstacles` when in the way and straightened leg by leg, so jog removal can
   * never slide a run off a point the line must pass. Returns one polyline per
   * leg (`via.length + 1` with `b`, else `via.length`), each starting where the
   * previous one ends; {@link joinLegs} concatenates them.
   *
   * Any of `a`, `via` and `b` may also be a {@link RouteNode}: a point the
   * route crosses travelling a given heading (a transmission tower's slot), so
   * it arrives and leaves along it. A route starting at one leaves along it.
   */
  routeLegs(
    a: Port | RouteNode,
    via: readonly (Point | RouteNode)[],
    b: Port | RouteNode | null,
    obstacles: Rect[] = []
  ): Point[][] {
    const legs: Point[][] = [];
    const startPort = a instanceof Port ? a : null;
    const startNode = startPort ? null : (a as RouteNode);
    // A tower slot is crossed like a port is left: a short straight run along
    // its heading on each side, kept through jog straightening.
    let from = startPort ? startPort.stub(this.stubFor(startPort, obstacles)) : nodeStub(a as RouteNode, 1);
    let heading = startPort ? SIDE_HEADING[startPort.side] : (a as RouteNode).heading;
    // A turn right at a tower slot costs more (the line leaves along the
    // tower's axis), and so does one at a port stub on a leg into a tower: a Z
    // with its own jog (`RouteNode.lane`) keeps parallel circuits apart.
    let node: RouteNode | null = startPort ? null : (a as RouteNode);
    const leg = (end: Point, endHeading: Heading | null, tail: Point[], into: RouteNode | null = null) => {
      const lane = into?.lane ?? node?.lane ?? 0;
      const turnCost = node || into ? 2 : 1;
      const mid = [from, ...legCorners(from, heading, end, endHeading, turnCost, lane), end];
      const ends = [from, end];
      const avoided = this.avoid(mid, heading, end, endHeading, obstacles, ends);
      const head = legs.length > 0 ? [] : startPort ? [startPort.point] : startNode ? [startNode.at] : [];
      const points = this.straighten(simplify([...head, ...(avoided ?? mid), ...tail]), obstacles, ends);
      legs.push(points);
      heading = endHeading ?? lastHeading(points) ?? heading;
      from = end;
    };
    for (const p of via) {
      if (isRouteNode(p)) {
        leg(nodeStub(p, -1), p.heading, [p.at, nodeStub(p, 1)], p);
        from = nodeStub(p, 1);
      } else leg(p, null, []);
      node = isRouteNode(p) ? p : null;
    }
    if (b instanceof Port) leg(b.stub(this.stubFor(b, obstacles)), oppositeHeading(SIDE_HEADING[b.side]), [b.point]);
    else if (b) leg(nodeStub(b, -1), b.heading, [b.at], b);
    return legs;
  }

  /**
   * Join two stub ends with a Manhattan path honouring each exit axis. A Z's
   * jog sits at the midpoint shifted by `laneOffset`, kept between the stub ends.
   */
  private join(a1: Point, aAxis: 'h' | 'v', b1: Point, bAxis: 'h' | 'v', laneOffset = 0): Point[] {
    const lane = (p: number, q: number) => clamp((p + q) / 2 + laneOffset, Math.min(p, q), Math.max(p, q));
    if (aAxis === 'h' && bAxis === 'h') {
      const midX = lane(a1.x, b1.x);
      return [
        { x: midX, y: a1.y },
        { x: midX, y: b1.y }
      ];
    }
    if (aAxis === 'v' && bAxis === 'v') {
      const midY = lane(a1.y, b1.y);
      return [
        { x: a1.x, y: midY },
        { x: b1.x, y: midY }
      ];
    }
    // Perpendicular exits meet at the corner that leaves `a` on its axis.
    return aAxis === 'h' ? [{ x: b1.x, y: a1.y }] : [{ x: a1.x, y: b1.y }];
  }
}

const oppositeHeading = (h: Heading): Heading => ((h + 2) % 4) as Heading;

/**
 * A fixed point a route crosses travelling `heading` (see
 * {@link OrthogonalRouter.routeLegs}): a transmission tower's slot, which a
 * line passes along the tower's axis.
 */
export interface RouteNode {
  at: Point;
  heading: Heading;
  /**
   * Shift of the jog of a Z leg into or out of this node off the leg's middle
   * (world px): circuits entering one tower each take their own, so their jogs
   * don't overlap. Default 0.
   */
  lane?: number;
}

function isRouteNode(p: Point | RouteNode): p is RouteNode {
  return 'at' in p;
}

/** How far a route runs straight along its heading on each side of a {@link RouteNode}. */
const NODE_STUB = STUB_LENGTH / 2;

/** The point {@link NODE_STUB} after (`1`) or before (`-1`) a node along its heading. */
function nodeStub(node: RouteNode, side: 1 | -1): Point {
  const [dx, dy] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1]
  ][node.heading];
  return { x: node.at.x + dx * NODE_STUB * side, y: node.at.y + dy * NODE_STUB * side };
}

/** The heading of a polyline's last non-degenerate segment, or null. */
function lastHeading(points: Point[]): Heading | null {
  for (let i = points.length - 1; i > 0; i--) {
    const h = headingOf(points[i - 1], points[i]);
    if (h !== null) return h;
  }
  return null;
}

/** Concatenate {@link OrthogonalRouter.routeLegs} legs into one polyline (shared joints once). */
export function joinLegs(legs: Point[][]): Point[] {
  const out: Point[] = [];
  for (const leg of legs) out.push(...(out.length ? leg.slice(1) : leg));
  return simplify(out);
}

/**
 * Corners strictly between `p` and `q` for one leg of a route through fixed
 * points: the line already travels `hs` at `p`, and must arrive travelling `he`
 * when given (into a port's stub). Tries the two Ls and the two Zs and keeps
 * the valid one with the fewest bends — counting a turn at `p` itself — first
 * in that order on a tie, so carrying straight on wins. Valid means the first
 * run never doubles back on `hs` and, with `he`, the last run travels `he`.
 * Nothing valid (a U-turn is needed): the cheapest that doesn't double back.
 * `turnCost` is what that turn at `p` counts (more at a tower slot), and
 * `lane` shifts a Z's jog off the middle (kept between `p` and `q`).
 */
function legCorners(p: Point, hs: Heading, q: Point, he: Heading | null, turnCost = 1, lane = 0): Point[] {
  const mx = clamp((p.x + q.x) / 2 + lane, Math.min(p.x, q.x), Math.max(p.x, q.x));
  const my = clamp((p.y + q.y) / 2 + lane, Math.min(p.y, q.y), Math.max(p.y, q.y));
  const candidates: Point[][] = [
    [{ x: q.x, y: p.y }], // leave horizontally, then vertical
    [{ x: p.x, y: q.y }], // leave vertically, then horizontal
    [
      { x: mx, y: p.y },
      { x: mx, y: q.y }
    ], // horizontal Z
    [
      { x: p.x, y: my },
      { x: q.x, y: my }
    ] // vertical Z
  ];
  const back = oppositeHeading(hs);
  let best: { corners: Point[]; cost: number; valid: boolean } | null = null;
  for (const corners of candidates) {
    const path = simplify([p, ...corners, q]);
    if (path.length < 2) return [];
    const first = headingOf(path[0], path[1]);
    const last = headingOf(path[path.length - 2], path[path.length - 1]);
    if (first === null || first === back) continue;
    const cost = path.length - 2 + (first === hs ? 0 : turnCost);
    const valid = he === null || last === he;
    const better = !best || (valid && !best.valid) || (valid === best.valid && cost < best.cost);
    if (better) best = { corners: path.slice(1, -1), cost, valid };
  }
  return best?.corners ?? [];
}
