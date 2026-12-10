import type { Point, Rect } from '../layout/geometry';
import { BEND_PENALTY } from './layout-constants';
import { simplify } from './polyline';

/**
 * Obstacle-avoiding orthogonal search for the floating-connector router: a
 * small visibility-grid (libavoid-style) Dijkstra over axis-aligned moves, with
 * a bend penalty so routes keep as few corners as possible. Pure and
 * deterministic — the same input always yields the same path.
 */

/** Travel heading: 0 = +x, 1 = +y (down), 2 = −x, 3 = −y (up). */
export type Heading = 0 | 1 | 2 | 3;

const EPS = 1e-6;

/** Heading of the unit move `a → b` (axis-aligned, non-degenerate), else null. */
export function headingOf(a: Point, b: Point): Heading | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dy) < EPS && Math.abs(dx) >= EPS) return dx > 0 ? 0 : 2;
  if (Math.abs(dx) < EPS && Math.abs(dy) >= EPS) return dy > 0 ? 1 : 3;
  return null;
}

/** Grow a rect by `by` on every side. */
export function inflate(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, width: r.width + 2 * by, height: r.height + 2 * by };
}

/** Whether `p` lies strictly inside `r` (edges don't count). */
export function insideRect(p: Point, r: Rect): boolean {
  return p.x > r.x + EPS && p.x < r.x + r.width - EPS && p.y > r.y + EPS && p.y < r.y + r.height - EPS;
}

/**
 * Whether the segment `p → q` passes through the **open interior** of `r`. A
 * segment running along an edge, or touching a corner, does not hit. Works for
 * any segment orientation, but the router only feeds it axis-aligned ones.
 */
export function segmentHitsRect(p: Point, q: Point, r: Rect): boolean {
  const minX = Math.min(p.x, q.x);
  const maxX = Math.max(p.x, q.x);
  const minY = Math.min(p.y, q.y);
  const maxY = Math.max(p.y, q.y);
  const left = r.x;
  const right = r.x + r.width;
  const top = r.y;
  const bottom = r.y + r.height;
  // Axis-aligned overlap of the open interior with the segment's bounding box.
  if (Math.abs(p.y - q.y) < EPS)
    return p.y > top + EPS && p.y < bottom - EPS && maxX > left + EPS && minX < right - EPS;
  if (Math.abs(p.x - q.x) < EPS)
    return p.x > left + EPS && p.x < right - EPS && maxY > top + EPS && minY < bottom - EPS;
  // Diagonal (not produced by the router): Liang–Barsky clip against the interior.
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const clip = (den: number, num: number) => {
    if (Math.abs(den) < EPS) return num > EPS;
    const t = num / den;
    if (den > 0) t1 = Math.min(t1, t);
    else t0 = Math.max(t0, t);
    return t0 < t1;
  };
  return (
    clip(dx, right - p.x) && clip(-dx, p.x - left) && clip(dy, bottom - p.y) && clip(-dy, p.y - top) && t1 - t0 > EPS
  );
}

/** Whether any segment of `points` passes through any obstacle's interior. */
export function polylineHitsAny(points: Point[], obstacles: Rect[]): boolean {
  for (let i = 1; i < points.length; i++) {
    for (const r of obstacles) if (segmentHitsRect(points[i - 1], points[i], r)) return true;
  }
  return false;
}

/**
 * Sorted, de-duplicated coordinates plus the midpoint of every gap between them.
 * Values are kept exact (near-equal ones merge into the first): a rounded copy
 * of a port's own coordinate would leave a sub-pixel jog in the route.
 */
function candidateCoords(base: number[]): number[] {
  const sorted: number[] = [];
  for (const v of [...base].sort((a, b) => a - b)) {
    if (sorted.length === 0 || v - sorted[sorted.length - 1] > 1e-6) sorted.push(v);
  }
  const out: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    out.push(sorted[i]);
    if (i + 1 < sorted.length) out.push((sorted[i] + sorted[i + 1]) / 2);
  }
  return out;
}

/**
 * Minimal binary heap of search states ordered by `(cost, seq)` (`seq` makes
 * ties deterministic), kept in typed arrays: a large search pushes millions of
 * entries, and one object per entry made it mostly garbage collection.
 */
class Heap {
  private costs = new Float64Array(256);
  private seqs = new Float64Array(256);
  private states = new Int32Array(256);
  size = 0;
  /** The cost of the entry the last {@link pop} returned. */
  poppedCost = 0;

  push(cost: number, seq: number, state: number): void {
    if (this.size === this.costs.length) this.grow();
    const { costs, seqs, states } = this;
    // Sift the hole up from the end, then drop the entry in.
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (costs[parent] < cost || (costs[parent] === cost && seqs[parent] < seq)) break;
      costs[i] = costs[parent];
      seqs[i] = seqs[parent];
      states[i] = states[parent];
      i = parent;
    }
    costs[i] = cost;
    seqs[i] = seq;
    states[i] = state;
  }

  /** Remove the first entry; returns its state (its cost is in {@link poppedCost}). */
  pop(): number {
    const { costs, seqs, states } = this;
    const top = states[0];
    this.poppedCost = costs[0];
    const n = --this.size;
    if (n > 0) {
      // Sift the last entry down from the root.
      const cost = costs[n];
      const seq = seqs[n];
      const state = states[n];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = r < n && (costs[r] < costs[l] || (costs[r] === costs[l] && seqs[r] < seqs[l])) ? r : l;
        if (cost < costs[m] || (cost === costs[m] && seq < seqs[m])) break;
        costs[i] = costs[m];
        seqs[i] = seqs[m];
        states[i] = states[m];
        i = m;
      }
      costs[i] = cost;
      seqs[i] = seq;
      states[i] = state;
    }
    return top;
  }

  private grow(): void {
    const n = this.costs.length * 2;
    const costs = new Float64Array(n);
    const seqs = new Float64Array(n);
    const states = new Int32Array(n);
    costs.set(this.costs);
    seqs.set(this.seqs);
    states.set(this.states);
    this.costs = costs;
    this.seqs = seqs;
    this.states = states;
  }
}

/** One heap for every search (they never overlap): its arrays keep the size the largest search needed. */
const sharedHeap = new Heap();

/** Per-state search arrays; a state's `dist` / `prev` count only where `stamp` equals `gen`. */
interface SearchBuffers {
  dist: Float64Array;
  prev: Int32Array;
  stamp: Uint32Array;
  gen: number;
}

/**
 * Searches up to this many states reuse one set of buffers (about 16 MB), so
 * routing a large composite doesn't allocate and fill fresh arrays for every
 * line. A larger search gets its own, released when it ends.
 */
const POOL_MAX_STATES = 1 << 20;
let pool: SearchBuffers | null = null;

function searchBuffers(states: number): SearchBuffers {
  if (states > POOL_MAX_STATES) {
    return { dist: new Float64Array(states), prev: new Int32Array(states), stamp: new Uint32Array(states), gen: 1 };
  }
  if (!pool || pool.dist.length < states) {
    const size = Math.min(POOL_MAX_STATES, Math.max(states, 2 * (pool?.dist.length ?? 4096)));
    pool = { dist: new Float64Array(size), prev: new Int32Array(size), stamp: new Uint32Array(size), gen: 0 };
  }
  // A new generation invalidates every state at once (no fill per search).
  if (++pool.gen === 0xffffffff) {
    pool.stamp.fill(0);
    pool.gen = 1;
  }
  return pool;
}

/**
 * Above this many obstacles, a search first looks only at a window around the
 * two ends (see {@link orthogonalPath}): a big composite then routes each line
 * among its neighbours instead of across the whole grid.
 */
const WINDOW_MIN_OBSTACLES = 16;
/** The window's margin around the ends' bounding box (at least this, else 1.5 × the largest obstacle side). */
const WINDOW_MARGIN = 400;

/**
 * Shortest orthogonal path from `start` to `end` that never enters an
 * obstacle's interior, minimising `length + bendPenalty × bends`. `startHeading`
 * is the direction the line is already travelling at `start` (the port's exit
 * stub), so carrying straight on is free; `endHeading`, when given, is the
 * direction it must travel on arrival (into the far port), and arriving any
 * other way costs one bend. Returns the corner points strictly between `start`
 * and `end` (the caller owns the endpoints), or `null` when no path exists.
 *
 * With many obstacles the search first stays inside a window around the two
 * ends, among the obstacles that reach into it; only when no path fits there
 * does it search the whole grid. A detour beyond the window would be a long
 * one anyway, so this changes the result only in rare, extreme cases, and
 * keeps a large composite (a hundred boxes and more) routable interactively.
 */
export function orthogonalPath(
  start: Point,
  startHeading: Heading,
  end: Point,
  endHeading: Heading | null,
  obstacles: Rect[],
  bendPenalty = BEND_PENALTY
): Point[] | null {
  if (obstacles.length > WINDOW_MIN_OBSTACLES) {
    const side = Math.max(...obstacles.map((r) => Math.max(r.width, r.height)));
    const margin = Math.max(WINDOW_MARGIN, 1.5 * side);
    const x = Math.min(start.x, end.x) - margin;
    const y = Math.min(start.y, end.y) - margin;
    const window: Rect = {
      x,
      y,
      width: Math.max(start.x, end.x) + margin - x,
      height: Math.max(start.y, end.y) + margin - y
    };
    const local = obstacles.filter(
      (r) =>
        r.x < window.x + window.width &&
        r.x + r.width > window.x &&
        r.y < window.y + window.height &&
        r.y + r.height > window.y
    );
    if (local.length < obstacles.length) {
      const found = gridSearch(start, startHeading, end, endHeading, local, bendPenalty, window);
      if (found) return found;
    }
  }
  return gridSearch(start, startHeading, end, endHeading, obstacles, bendPenalty, null);
}

/** Index of the first value of sorted `arr` greater than `v`. */
function firstAbove(arr: number[], v: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] > v) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * The Dijkstra behind {@link orthogonalPath}, over the visibility grid of
 * `obstacles` (clipped to `window` when given). Blocked nodes and edges are
 * marked up front, one obstacle at a time over the grid cells it covers, with
 * the same open-interior rules as `insideRect` / `segmentHitsRect`.
 */
function gridSearch(
  start: Point,
  startHeading: Heading,
  end: Point,
  endHeading: Heading | null,
  obstacles: Rect[],
  bendPenalty: number,
  window: Rect | null
): Point[] | null {
  const within = (v: number, lo: number, size: number) => !window || (v >= lo - EPS && v <= lo + size + EPS);
  const bounds = window ? [window.x, window.x + window.width] : [];
  const boundsY = window ? [window.y, window.y + window.height] : [];
  const xs = candidateCoords([
    start.x,
    end.x,
    ...bounds,
    ...obstacles.flatMap((r) => [r.x, r.x + r.width]).filter((v) => within(v, window?.x ?? 0, window?.width ?? 0))
  ]);
  const ys = candidateCoords([
    start.y,
    end.y,
    ...boundsY,
    ...obstacles.flatMap((r) => [r.y, r.y + r.height]).filter((v) => within(v, window?.y ?? 0, window?.height ?? 0))
  ]);
  const nx = xs.length;
  const ny = ys.length;
  const idx = (i: number, j: number) => j * nx + i;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  const si = xs.findIndex((v) => near(v, start.x));
  const sj = ys.findIndex((v) => near(v, start.y));
  const ei = xs.findIndex((v) => near(v, end.x));
  const ej = ys.findIndex((v) => near(v, end.y));
  if (si < 0 || sj < 0 || ei < 0 || ej < 0) return null;

  // Blocked: nodes strictly inside an obstacle, and edges through its interior.
  // `hBlocked[idx(i, j)]` is the edge (i, j)→(i+1, j); `vBlocked` (i, j)→(i, j+1).
  const blocked = new Uint8Array(nx * ny);
  const hBlocked = new Uint8Array(nx * ny);
  const vBlocked = new Uint8Array(nx * ny);
  for (const r of obstacles) {
    const left = r.x + EPS;
    const right = r.x + r.width - EPS;
    const top = r.y + EPS;
    const bottom = r.y + r.height - EPS;
    const i0 = firstAbove(xs, left); // first column strictly right of the left edge
    const j0 = firstAbove(ys, top);
    for (let j = j0; j < ny && ys[j] < bottom; j++) {
      for (let i = i0; i < nx && xs[i] < right; i++) blocked[idx(i, j)] = 1;
      // Horizontal edges on this (interior) row that overlap the open x-range.
      for (let i = Math.max(0, i0 - 1); i < nx - 1 && xs[i] < right; i++) hBlocked[idx(i, j)] = 1;
    }
    for (let i = i0; i < nx && xs[i] < right; i++) {
      for (let j = Math.max(0, j0 - 1); j < ny - 1 && ys[j] < bottom; j++) vBlocked[idx(i, j)] = 1;
    }
  }
  const startNode = idx(si, sj);
  const endNode = idx(ei, ej);
  if (blocked[startNode] || blocked[endNode]) return null;

  const STEP: Record<Heading, [number, number]> = { 0: [1, 0], 1: [0, 1], 2: [-1, 0], 3: [0, -1] };
  /** Whether the unit move from (i, j) along `h` crosses an obstacle's interior. */
  const edgeBlocked = (i: number, j: number, h: Heading) =>
    h === 0
      ? hBlocked[idx(i, j)]
      : h === 2
        ? hBlocked[idx(i - 1, j)]
        : h === 1
          ? vBlocked[idx(i, j)]
          : vBlocked[idx(i, j - 1)];
  const { dist, prev, stamp, gen } = searchBuffers(nx * ny * 4);
  const distOf = (s: number) => (stamp[s] === gen ? dist[s] : Infinity);
  const heap = sharedHeap;
  heap.size = 0;
  let seq = 0;
  // A*: the heap is ordered by cost + the Manhattan distance left, a lower
  // bound on what any route still has to travel (bends only add to it), so
  // the first routes reaching the end are still the cheapest.
  const toEnd = (i: number, j: number) => Math.abs(xs[i] - end.x) + Math.abs(ys[j] - end.y);
  const startState = startNode * 4 + startHeading;
  stamp[startState] = gen;
  dist[startState] = 0;
  prev[startState] = -1;
  heap.push(toEnd(si, sj), seq++, startState);

  let best = -1;
  let bestCost = Infinity;
  while (heap.size > 0) {
    const state = heap.pop();
    const f = heap.poppedCost;
    if (f >= bestCost) break; // nothing left in the heap can beat the best route
    const node = state >> 2;
    const cost = dist[state];
    if (f > cost + toEnd(node % nx, (node - (node % nx)) / nx) + EPS) continue; // stale entry
    const h = (state & 3) as Heading;
    if (node === endNode) {
      const total = cost + (endHeading !== null && h !== endHeading ? bendPenalty : 0);
      if (total < bestCost) {
        bestCost = total;
        best = state;
      }
      continue;
    }
    const i = node % nx;
    const j = (node - i) / nx;
    for (const nh of [0, 1, 2, 3] as Heading[]) {
      if (nh === (h + 2) % 4) continue; // never reverse in place
      const [di, dj] = STEP[nh];
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nn = idx(ni, nj);
      if (blocked[nn] || edgeBlocked(i, j, nh)) continue;
      const nc = cost + Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + (nh === h ? 0 : bendPenalty);
      const ns = nn * 4 + nh;
      if (nc < distOf(ns)) {
        stamp[ns] = gen;
        dist[ns] = nc;
        prev[ns] = state;
        heap.push(nc + toEnd(ni, nj), seq++, ns);
      }
    }
  }
  if (best < 0) return null;

  // Walk back, keeping only the corners (heading changes).
  const nodes: Point[] = [];
  for (let s = best; s >= 0; s = prev[s]) {
    const node = s >> 2;
    const i = node % nx;
    nodes.push({ x: xs[i], y: ys[(node - i) / nx] });
  }
  nodes.reverse();
  const corners: Point[] = [];
  for (let k = 1; k < nodes.length - 1; k++) {
    if (headingOf(nodes[k - 1], nodes[k]) !== headingOf(nodes[k], nodes[k + 1])) corners.push(nodes[k]);
  }
  return corners;
}

/**
 * Remove small jogs from a routed orthogonal polyline. A jog is a short segment
 * (`< minJog`) between two parallel runs, e.g. a route that hugs a box's
 * clearance edge a few px off its port's line, then steps across to the port.
 * The run before the jog (or else the one after it) slides onto the other run's
 * line, so the step disappears, provided:
 *  - the slid run's outer point isn't a fixed end (the first or last point);
 *  - the connector into it keeps its direction (a stub never flips inward);
 *  - neither the slid run nor its connector enters an obstacle's interior
 *    (`obstacles` are un-inflated: straightening may trade some clearance for a
 *    straight line). A connector from a fixed end isn't checked, since a
 *    detail-view tip sits inside its own diagram by design.
 * Jogs that can't slide are kept (the renderer smooths them).
 */
export function straightenJogs(points: Point[], obstacles: Rect[], minJog: number): Point[] {
  let p = points;
  for (let guard = 0; guard < points.length; guard++) {
    const next = straightenOnce(p, obstacles, minJog);
    if (!next) return p;
    p = next;
  }
  return p;
}

function straightenOnce(p: Point[], obstacles: Rect[], minJog: number): Point[] | null {
  const n = p.length;
  const clear = (a: Point, b: Point) => !obstacles.some((r) => segmentHitsRect(a, b, r));
  // The connector keeps its direction; it may collapse to nothing, except a
  // stub off a fixed end, which must still leave its port outward.
  const sameDir = (from: number, before: number, after: number, fixed: boolean) =>
    (!fixed && Math.abs(after - from) < EPS) ||
    (Math.abs(after - from) >= EPS && Math.sign(after - from) === Math.sign(before - from));

  for (let k = 1; k + 2 < n; k++) {
    const [a, b, c, d] = [p[k - 1], p[k], p[k + 1], p[k + 2]];
    const vJog = Math.abs(b.x - c.x) < EPS && Math.abs(a.y - b.y) < EPS && Math.abs(c.y - d.y) < EPS;
    const hJog = Math.abs(b.y - c.y) < EPS && Math.abs(a.x - b.x) < EPS && Math.abs(c.x - d.x) < EPS;
    if (!vJog && !hJog) continue;
    const len = Math.abs(vJog ? c.y - b.y : c.x - b.x);
    if (len < EPS || len >= minJog) continue;
    // Move a point onto a coordinate along the jog's axis.
    const onto = (q: Point, v: number): Point => (vJog ? { x: q.x, y: v } : { x: v, y: q.y });
    const axis = (q: Point) => (vJog ? q.y : q.x);

    // Slide the run before the jog (a→b) onto c's line.
    if (k - 1 >= 1) {
      const pre = p[k - 2];
      const a2 = onto(a, axis(c));
      const b2 = onto(b, axis(c));
      const fixed = k - 2 === 0;
      if (sameDir(axis(pre), axis(a), axis(a2), fixed) && clear(a2, b2) && (fixed || clear(pre, a2))) {
        return simplify([...p.slice(0, k - 1), a2, b2, ...p.slice(k + 1)]);
      }
    }
    // Else slide the run after the jog (c→d) onto b's line.
    if (k + 2 <= n - 2) {
      const post = p[k + 3];
      const c2 = onto(c, axis(b));
      const d2 = onto(d, axis(b));
      const fixed = k + 3 === n - 1;
      if (sameDir(axis(post), axis(d), axis(d2), fixed) && clear(c2, d2) && (fixed || clear(d2, post))) {
        return simplify([...p.slice(0, k + 1), c2, d2, ...p.slice(k + 3)]);
      }
    }
  }
  return null;
}
