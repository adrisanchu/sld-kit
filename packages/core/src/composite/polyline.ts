import type { Point } from '../layout/geometry';

/** Angle of the directed segment `a → b`, in degrees (0 = +x, 90 = down). */
export function segmentAngleDeg(a: Point, b: Point): number {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

const EPS = 1e-6;
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;

/**
 * Drop duplicate and redundant collinear points from a routed polyline, so a
 * clean straight run collapses to its two endpoints and a Z keeps only its
 * corners. Keeps the first and last point exactly (the resolved attach points).
 */
export function simplify(points: Point[]): Point[] {
  const dedup: Point[] = [];
  for (const p of points) if (dedup.length === 0 || !same(dedup[dedup.length - 1], p)) dedup.push(p);
  if (dedup.length <= 2) return dedup;

  const out: Point[] = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1];
    const b = dedup[i];
    const c = dedup[i + 1];
    const collinearX = Math.abs(a.x - b.x) < EPS && Math.abs(b.x - c.x) < EPS;
    const collinearY = Math.abs(a.y - b.y) < EPS && Math.abs(b.y - c.y) < EPS;
    if (!collinearX && !collinearY) out.push(b);
  }
  out.push(dedup[dedup.length - 1]);
  return out;
}

/** Point at the polyline's arc-length midpoint, with the angle of the segment it lies on. */
export function arcMidpoint(points: Point[]): { at: Point; angleDeg: number } | null {
  if (points.length < 2) return null;
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let target = total / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < EPS) continue;
    if (target <= len) {
      const t = target / len;
      return { at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, angleDeg: segmentAngleDeg(a, b) };
    }
    target -= len;
  }
  const a = points[points.length - 2];
  const b = points[points.length - 1];
  return { at: b, angleDeg: segmentAngleDeg(a, b) };
}

/**
 * Point at fraction `t` (0–1, clamped) of the polyline's arc length, plus the
 * unit direction `(dx, dy)` of the segment it lies on (zero-length segments are
 * skipped). `null` for fewer than two points or a zero-length polyline.
 */
export function pointAtFraction(points: Point[], t: number): { at: Point; dx: number; dy: number } | null {
  if (points.length < 2) return null;
  const segs: { a: Point; b: Point; len: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= EPS) segs.push({ a, b, len });
  }
  if (segs.length === 0) return null;
  const total = segs.reduce((sum, s) => sum + s.len, 0);
  let target = Math.max(0, Math.min(1, t)) * total;
  let seg = segs[segs.length - 1];
  for (const s of segs) {
    if (target <= s.len) {
      seg = s;
      break;
    }
    target -= s.len;
  }
  const f = Math.max(0, Math.min(1, target / seg.len));
  const { a, b, len } = seg;
  return {
    at: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f },
    dx: (b.x - a.x) / len,
    dy: (b.y - a.y) / len
  };
}

/** Cumulative arc length at each point of a polyline (`cum[0] = 0`). */
function arcLengths(points: Point[]): number[] {
  const cum = [0];
  for (let i = 1; i < points.length; i++)
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return cum;
}

/**
 * Arc position of the point of `points` nearest `p`, at or after `from` (an
 * arc position) — the projection a forward walk along a route uses.
 */
function nearestArc(points: Point[], cum: number[], p: Point, from = 0): number {
  let bestD = Infinity;
  let best = from;
  for (let i = 0; i + 1 < points.length; i++) {
    const len = cum[i + 1] - cum[i];
    if (len < EPS || cum[i + 1] < from - EPS) continue;
    const a = points[i];
    const b = points[i + 1];
    const proj = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
    // Never behind `from`: clamp into [from, segment end].
    const f = Math.max(Math.max(0, (from - cum[i]) / len), Math.min(1, proj));
    const d = Math.hypot(a.x + (b.x - a.x) * f - p.x, a.y + (b.y - a.y) * f - p.y);
    if (d < bestD - EPS) {
      bestD = d;
      best = cum[i] + f * len;
    }
  }
  return best;
}

/**
 * Arc positions along a drawn route of a line's vertices (in order, each on the
 * route — as a route through fixed points guarantees), each located by its
 * nearest point on the route searching forward from the previous one, so a
 * route that passes near itself still maps in order.
 */
function vertexArcs(points: Point[], cum: number[], vertices: Point[]): number[] {
  const at: number[] = [];
  let from = 0;
  for (const v of vertices) {
    from = nearestArc(points, cum, v, from);
    at.push(from);
  }
  return at;
}

/**
 * Where a line's editing handles sit on its drawn route: given the polyline
 * and its vertices' world points (in order, each on the polyline), the point
 * halfway along the drawn run between each pair of consecutive vertices.
 * `vertices.length - 1` points; fewer than two vertices or a degenerate
 * polyline give `[]`.
 */
export function segmentMidpoints(points: Point[], vertices: Point[]): Point[] {
  if (points.length < 2 || vertices.length < 2) return [];
  const cum = arcLengths(points);
  const total = cum[cum.length - 1];
  if (total < EPS) return [];
  const at = vertexArcs(points, cum, vertices);
  const out: Point[] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const mid = pointAtFraction(points, (at[i] + at[i + 1]) / 2 / total);
    if (mid) out.push(mid.at);
  }
  return out;
}

/**
 * Which segment of a line a point is on (or nearest): the index `i` of the
 * drawn run between vertex `i` and `i + 1` — the insert position for a new
 * vertex there is `i + 1`. Same inputs as {@link segmentMidpoints}; `-1` for
 * fewer than two vertices or a degenerate polyline.
 */
export function segmentAt(points: Point[], vertices: Point[], p: Point): number {
  if (points.length < 2 || vertices.length < 2) return -1;
  const cum = arcLengths(points);
  if (cum[cum.length - 1] < EPS) return -1;
  const at = vertexArcs(points, cum, vertices);
  const s = nearestArc(points, cum, p);
  for (let i = 0; i + 1 < at.length; i++) if (s <= at[i + 1] + EPS) return i;
  return at.length - 2;
}

/**
 * Like {@link pointAtFraction}, but the point lands on a segment at least `need`
 * long, with `need / 2` of room on both sides — so a label never sits on a short
 * jog of an orthogonal route. Picks the roomy segment nearest the target arc
 * position (clamping into it); with none roomy enough, the longest segment's
 * midpoint. `null` for a degenerate polyline.
 */
export function roomyPointAtFraction(
  points: Point[],
  t: number,
  need: number
): { at: Point; dx: number; dy: number } | null {
  const segs: { a: Point; b: Point; s0: number; len: number }[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= EPS) segs.push({ a, b, s0: total, len });
    total += len;
  }
  if (segs.length === 0) return null;
  const target = Math.max(0, Math.min(1, t)) * total;
  const roomy = segs.filter((s) => s.len >= need);
  const pool = roomy.length ? roomy : [segs.reduce((m, s) => (s.len > m.len ? s : m))];

  let best = pool[0];
  let bestPos = 0;
  let bestDist = Infinity;
  for (const s of pool) {
    // Where on this segment the label's centre may sit (its midpoint if it can't fit).
    const lo = s.len >= need ? s.s0 + need / 2 : s.s0 + s.len / 2;
    const hi = s.len >= need ? s.s0 + s.len - need / 2 : lo;
    const pos = Math.max(lo, Math.min(hi, target));
    const dist = Math.abs(pos - target);
    if (dist < bestDist - EPS) {
      best = s;
      bestPos = pos;
      bestDist = dist;
    }
  }
  const f = (bestPos - best.s0) / best.len;
  const { a, b, len } = best;
  return {
    at: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f },
    dx: (b.x - a.x) / len,
    dy: (b.y - a.y) / len
  };
}

/**
 * How close to vertical (degrees) a run must be to read bottom→top. Hand-drawn
 * "vertical" lines are rarely exact; without this band a run leaning 0.1° past
 * vertical would flip its text to read top→bottom.
 */
export const VERTICAL_READING_TOLERANCE = 10;

/**
 * Normalize a text rotation (degrees, y down) so the text never reads
 * upside-down: it reads left→right, and a run within
 * {@link VERTICAL_READING_TOLERANCE} of vertical reads bottom→top. The result
 * lies in `[-90 - tol, 90 - tol)`.
 */
export function readableAngle(deg: number): number {
  let a = ((((deg + 180) % 360) + 360) % 360) - 180; // → [-180, 180)
  if (a >= 90 - 1e-9) a -= 180;
  else if (a < -90 - 1e-9) a += 180;
  // → [-90, 90); then near-vertical down-ish runs read upward instead.
  if (a >= 90 - VERTICAL_READING_TOLERANCE - 1e-9) a -= 180;
  return a;
}
