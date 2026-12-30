import type { Point } from '../layout/geometry';
import { AREA_FACTOR, findOverlaps, removeOverlaps } from './arrange';

/**
 * Placement from connections alone, for boxes with no coordinates: whoever is
 * joined ends up close. Like the helpers of `arrange.ts`, it reads no document:
 * the caller passes sizes and pairs, and applies the result.
 */

/** One box to place, by id. */
export interface LinkedItem {
  id: string;
  size: { width: number; height: number };
}

/** Two boxes that something joins. Order and repeats don't matter. */
export interface ItemLink {
  a: string;
  b: string;
}

export interface ArrangeByLinksOptions {
  /**
   * Clearance between boxes, in world units (default 40). Where a network is
   * crowded, some pairs may end up closer, down to half of it.
   */
  gap?: number;
}

/**
 * Arrange boxes by what joins them, without overlaps: linked boxes sit next to
 * each other, and boxes many links apart sit far apart, so lines stay short and
 * the shape of the network shows. For grids with no coordinates; with them, use
 * {@link arrangeByAnchors}.
 *
 * Boxes that no chain of links joins are arranged on their own, and the groups
 * are packed side by side, the largest first, with single boxes at the end. A
 * link to an unknown id, or from a box to itself, is ignored.
 *
 * Returns each id's top-left corner; the arrangement's bounding box starts at
 * (0, 0), so the caller translates it wherever it should land. Deterministic:
 * the same input gives the same output.
 */
export function arrangeByLinks(
  items: readonly LinkedItem[],
  links: readonly ItemLink[],
  options: ArrangeByLinksOptions = {}
): Map<string, Point> {
  const gap = options.gap ?? 40;
  const near = neighboursOf(items, links);
  const groups = connected(near).map((nodes) => {
    // The group on its own: its nodes numbered from 0.
    const own = new Map(nodes.map((node, i) => [node, i]));
    return placeGroup(
      nodes.map((node) => items[node]),
      nodes.map((node) => near[node].map((other) => own.get(other) as number)),
      gap
    );
  });
  return pack(groups, gap);
}

// ── The network ──────────────────────────────────────────────────────────────

/** Each item's neighbours, by index, in input order and without repeats. */
function neighboursOf(items: readonly LinkedItem[], links: readonly ItemLink[]): number[][] {
  const indexOf = new Map(items.map((it, i) => [it.id, i]));
  const near = items.map(() => new Set<number>());
  for (const { a, b } of links) {
    const [i, j] = [indexOf.get(a), indexOf.get(b)];
    if (i === undefined || j === undefined || i === j) continue;
    near[i].add(j);
    near[j].add(i);
  }
  return near.map((set) => [...set]);
}

/** The groups a chain of links joins, largest first (ties in input order). */
function connected(near: readonly number[][]): number[][] {
  const seen = new Uint8Array(near.length);
  const groups: number[][] = [];
  near.forEach((_, start) => {
    if (seen[start]) return;
    seen[start] = 1;
    const nodes = [start];
    for (let head = 0; head < nodes.length; head++) {
      for (const other of near[nodes[head]]) {
        if (seen[other]) continue;
        seen[other] = 1;
        nodes.push(other);
      }
    }
    groups.push(nodes.sort((a, b) => a - b));
  });
  return groups.sort((a, b) => b.length - a.length || a[0] - b[0]);
}

/** How many links away every node is from `start`. The nodes are all connected. */
function hopsFrom(start: number, near: readonly number[][]): Int32Array {
  const hops = new Int32Array(near.length).fill(-1);
  hops[start] = 0;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const other of near[queue[head]]) {
      if (hops[other] >= 0) continue;
      hops[other] = hops[queue[head]] + 1;
      queue.push(other);
    }
  }
  return hops;
}

// ── One group ────────────────────────────────────────────────────────────────

interface PlacedGroup {
  ids: string[];
  /** Top-left corners, from (0, 0). */
  at: Point[];
  width: number;
  height: number;
}

/** Nodes every other one is measured from. More of them follow the shape better, and cost more. */
const PIVOTS = 50;
/** How many links around itself each node minds, and how many nodes at each distance. */
const NEAR_HOPS = 3;
const NEAR_NODES = 60;
/** Passes over every pair kept. */
const PASSES = 30;

/**
 * How long the overlap removal may take. A crowd settles slowly: by now what is
 * left are pairs a little closer than the gap, and going on would only push
 * boxes away from what they are linked to.
 */
const MAX_SWEEPS = 500;
/** The part of the gap that every pair must keep. If one doesn't, start again with more room. */
const KEPT_GAP = 0.5;
const MORE_ROOM = 1.5;
const TRIES = 12;

function placeGroup(items: readonly LinkedItem[], near: readonly number[][], gap: number): PlacedGroup {
  const points = spread(near);
  const cellW = Math.max(...items.map((it) => it.size.width)) + gap;
  const cellH = Math.max(...items.map((it) => it.size.height)) + gap;
  let scale = linkLength(points, cellW, cellH);
  let at = separate(items, points, scale, gap);
  for (let k = 1; k < TRIES && !at.clear; k++) at = separate(items, points, (scale *= MORE_ROOM), gap);

  const minX = Math.min(...at.corners.map((p) => p.x));
  const minY = Math.min(...at.corners.map((p) => p.y));
  return {
    ids: items.map((it) => it.id),
    at: at.corners.map((p) => ({ x: p.x - minX, y: p.y - minY })),
    width: Math.max(...at.corners.map((p, i) => p.x + items[i].size.width)) - minX,
    height: Math.max(...at.corners.map((p, i) => p.y + items[i].size.height)) - minY
  };
}

/**
 * World units per link: the boxes then cover their own area `AREA_FACTOR` times,
 * as when arranging by anchors, which leaves room for the lines. Never less than
 * a box, though: from a tighter start the overlap removal pushes boxes far from
 * where they belong, and lines get longer.
 */
function linkLength(points: readonly Point[], cellW: number, cellH: number): number {
  const extent = (axis: 'x' | 'y') => {
    const values = points.map((p) => p[axis]);
    // A straight chain is taken as one link across, or it would spread without end.
    return Math.max(1, Math.max(...values) - Math.min(...values));
  };
  const area = points.length * cellW * cellH * AREA_FACTOR;
  return Math.max(Math.sqrt(cellW * cellW + cellH * cellH), Math.sqrt(area / (extent('x') * extent('y'))));
}

/** The boxes centred on their points and pushed apart; `clear` says whether that was enough. */
function separate(
  items: readonly LinkedItem[],
  points: readonly Point[],
  scale: number,
  gap: number
): { corners: Point[]; clear: boolean } {
  const boxes = items.map(({ size }, i) => ({
    id: String(i),
    rect: { x: points[i].x * scale - size.width / 2, y: points[i].y * scale - size.height / 2, ...size }
  }));
  const offsets = removeOverlaps(boxes, { gap, maxIterations: MAX_SWEEPS });
  const placed = boxes.map(({ id, rect }) => {
    const d = offsets.get(id) ?? { x: 0, y: 0 };
    return { id, rect: { ...rect, x: rect.x + d.x, y: rect.y + d.y } };
  });
  return {
    corners: placed.map(({ rect }) => ({ x: rect.x, y: rect.y })),
    clear: findOverlaps(placed, { gap: gap * KEPT_GAP }).length === 0
  };
}

/**
 * Points whose distances follow the number of links between them (one link, one
 * unit): the stress-minimising layout, approximated so it stays fast on
 * thousands of nodes. A first guess from a few pivots (Brandes & Pich, "Eigensolver
 * methods for progressive multidimensional scaling", 2007) already has the overall
 * shape; stochastic gradient descent (Zheng, Pawar & Goodman, "Graph drawing by
 * stochastic gradient descent", 2019) then settles each pair, the near ones
 * mattering most.
 */
function spread(near: readonly number[][]): Point[] {
  const n = near.length;
  if (n <= 2) return near.map((_, i) => ({ x: i, y: 0 }));
  const random = randomFrom(n);

  // Pivots: each new one is the node farthest from those already picked.
  const pivots: { node: number; hops: Int32Array }[] = [];
  const closest = new Float64Array(n).fill(Infinity);
  for (let node = 0; pivots.length < Math.min(PIVOTS, n);) {
    const hops = hopsFrom(node, near);
    pivots.push({ node, hops });
    let next = 0;
    for (let i = 0; i < n; i++) {
      if (hops[i] < closest[i]) closest[i] = hops[i];
      if (closest[i] > closest[next]) next = i;
    }
    node = next;
  }

  const { x, y } = firstGuess(
    pivots.map((p) => p.hops),
    random
  );

  // The pairs that hold the layout together: everyone with their neighbourhood,
  // and with the pivots, which stand for all the far nodes.
  const from: number[] = [];
  const to: number[] = [];
  const hops: number[] = [];
  const weight: number[] = [];
  /** Whether `from` moves too, or only `to` does. */
  const mutual: boolean[] = [];
  const pair = (i: number, j: number, d: number, w: number, both: boolean) => {
    mutual.push(both);
    from.push(i);
    to.push(j);
    hops.push(d);
    weight.push(w);
  };
  for (let i = 0; i < n; i++) {
    const seen = new Set([i]);
    let ring = [i];
    for (let d = 1; d <= NEAR_HOPS && ring.length > 0; d++) {
      let next: number[] = [];
      for (const node of ring) {
        for (const other of near[node]) {
          if (seen.has(other)) continue;
          seen.add(other);
          next.push(other);
        }
      }
      // Links all count. Farther ones are sampled at random when there are too
      // many, so the leaves of a hub keep clear of each other all around it.
      if (d > 1) next = sample(next, NEAR_NODES, random);
      for (const other of next) if (d > 1 || i < other) pair(i, other, d, d > 1 ? 1 / (2 * d * d) : 1, true);
      ring = next;
    }
  }
  // A pivot weighs as much as the nodes it stands for, but only on the others:
  // pulled back by all of them, it would be thrown out of the drawing.
  const share = n / pivots.length;
  for (const pivot of pivots) {
    for (let i = 0; i < n; i++) {
      const d = pivot.hops[i];
      if (d > NEAR_HOPS) pair(pivot.node, i, d, share / (d * d), false);
    }
  }

  // Each step moves a pair towards its distance, by less and less as passes go by.
  const order = from.map((_, k) => k);
  const first = 1 / weight.reduce((a, b) => Math.min(a, b), Infinity);
  const last = 0.1 / weight.reduce((a, b) => Math.max(a, b), 0);
  const decay = Math.log(first / last) / (PASSES - 1);
  for (let pass = 0; pass < PASSES; pass++) {
    const step = first * Math.exp(-decay * pass);
    for (let k = order.length - 1; k > 0; k--) {
      const other = Math.floor(random() * (k + 1));
      [order[k], order[other]] = [order[other], order[k]];
    }
    for (const k of order) {
      const [i, j] = [from[k], to[k]];
      let dx = x[i] - x[j];
      const dy = y[i] - y[j];
      let distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < 1e-9) {
        dx = 1e-3;
        distance = 1e-3;
      }
      const move = (Math.min(1, weight[k] * step) * (distance - hops[k])) / (2 * distance);
      if (mutual[k]) {
        x[i] -= move * dx;
        y[i] -= move * dy;
      }
      x[j] += move * dx;
      y[j] += move * dy;
    }
  }
  return near.map((_, i) => ({ x: x[i], y: y[i] }));
}

/** Pivot MDS: the two directions along which the nodes differ most, seen from the pivots. */
function firstGuess(hops: readonly Int32Array[], random: () => number): { x: Float64Array; y: Float64Array } {
  const k = hops.length;
  const n = hops[0].length;
  // Squared distances, centred on both sides.
  const c = hops.map((h) => Float64Array.from(h, (d) => d * d));
  const rowMean = c.map((row) => row.reduce((a, b) => a + b, 0) / n);
  const mean = rowMean.reduce((a, b) => a + b, 0) / k;
  for (let i = 0; i < n; i++) {
    let columnMean = 0;
    for (let p = 0; p < k; p++) columnMean += c[p][i] / k;
    for (let p = 0; p < k; p++) c[p][i] = -(c[p][i] - rowMean[p] - columnMean + mean) / 2;
  }
  const product = c.map((a) => c.map((b) => a.reduce((sum, v, i) => sum + v * b[i], 0)));

  /** The main direction of `product`, leaving out one already found. */
  const direction = (without?: number[]): number[] => {
    let v = Array.from({ length: k }, () => random() - 0.5);
    for (let round = 0; round < 100; round++) {
      let next = product.map((row) => row.reduce((sum, value, i) => sum + value * v[i], 0));
      if (without) {
        const along = next.reduce((sum, value, i) => sum + value * without[i], 0);
        next = next.map((value, i) => value - along * without[i]);
      }
      const length = Math.sqrt(next.reduce((sum, value) => sum + value * value, 0));
      if (length < 1e-9) return v.map(() => 0); // no second direction: a straight chain
      v = next.map((value) => value / length);
    }
    return v;
  };
  const main = direction();
  const second = direction(main);
  // Back from pivots to nodes, about as large as the distances it stands for.
  const project = (v: number[]) => {
    const out = new Float64Array(n);
    c.forEach((row, p) => row.forEach((value, i) => (out[i] += value * v[p])));
    return out;
  };
  const x = project(main);
  const y = project(second);
  const size = Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / n) || 1;
  const reach = Math.sqrt(hops[0].reduce((sum, d) => sum + d * d, 0) / n) / 2;
  // The jitter parts nodes the pivots can't tell apart (leaves of one node).
  const fit = (v: number) => (v / size) * reach + (random() - 0.5) * 0.1;
  return { x: x.map(fit), y: y.map(fit) };
}

/** Up to `count` of the values, picked at random. */
function sample(values: number[], count: number, random: () => number): number[] {
  if (values.length <= count) return values;
  for (let k = 0; k < count; k++) {
    const other = k + Math.floor(random() * (values.length - k));
    [values[k], values[other]] = [values[other], values[k]];
  }
  return values.slice(0, count);
}

/** A repeatable sequence in [0, 1) (Park–Miller), so the same network always gives the same layout. */
function randomFrom(seed: number): () => number {
  let state = (seed % 2147483646) + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

// ── The groups together ──────────────────────────────────────────────────────

/** Lay the groups in rows, left to right, in about the proportions of a screen. */
function pack(groups: readonly PlacedGroup[], gap: number): Map<string, Point> {
  const out = new Map<string, Point>();
  // Groups read as separate when there is more room between them than inside.
  const between = gap * 3;
  const area = groups.reduce((sum, g) => sum + (g.width + between) * (g.height + between), 0);
  const limit = Math.max(Math.sqrt(area * 1.6), ...groups.map((g) => g.width));
  let x = 0;
  let y = 0;
  let row = 0;
  for (const group of groups) {
    const space = group.ids.length === 1 ? gap : between;
    if (x > 0 && x + group.width > limit) {
      x = 0;
      y += row;
      row = 0;
    }
    group.ids.forEach((id, i) => out.set(id, { x: x + group.at[i].x, y: y + group.at[i].y }));
    x += group.width + space;
    row = Math.max(row, group.height + space);
  }
  return out;
}
