import { describe, expect, it } from 'vitest';
import { arrangeByLinks, findOverlaps, type ItemLink, type LinkedItem } from '../src';

const BOX = { width: 200, height: 72 };
type Pair = readonly [number, number];

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const boxes = (n: number, size = BOX): LinkedItem[] => range(n).map((i) => ({ id: `n${i}`, size }));
const links = (pairs: readonly Pair[]): ItemLink[] => pairs.map(([a, b]) => ({ a: `n${a}`, b: `n${b}` }));
const chain = (n: number, from = 0): Pair[] => range(n - 1).map((i) => [from + i, from + i + 1]);
const ring = (n: number): Pair[] => range(n).map((i) => [i, (i + 1) % n]);
const star = (leaves: number): Pair[] => range(leaves).map((i) => [0, i + 1]);
const lattice = (k: number): Pair[] =>
  range(k * k).flatMap((i): Pair[] => [
    ...(i % k < k - 1 ? [[i, i + 1] as const] : []),
    ...(i < k * (k - 1) ? [[i, i + k] as const] : [])
  ]);

/** Arrange, and check what holds for any input: every box placed, from (0, 0), none overlapping. */
function arrange(items: LinkedItem[], joined: ItemLink[], gap = 40) {
  const out = arrangeByLinks(items, joined, { gap });
  expect(out.size).toBe(items.length);
  const rects = items.map(({ id, size }) => ({ id, rect: { ...out.get(id)!, ...size } }));
  expect(rects.every(({ rect }) => Number.isFinite(rect.x) && Number.isFinite(rect.y))).toBe(true);
  expect(Math.min(...rects.map((r) => r.rect.x))).toBeCloseTo(0);
  expect(Math.min(...rects.map((r) => r.rect.y))).toBeCloseTo(0);
  // The documented floor: half the gap, however crowded.
  expect(findOverlaps(rects, { gap: gap / 2 - 1e-6 })).toEqual([]);

  const centre = (i: number) => {
    const { rect } = rects[i];
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  };
  const distance = (a: number, b: number) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);
  return { out, rects, distance };
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

describe('arrangeByLinks', () => {
  it.each<[string, number, Pair[]]>([
    ['a pair', 2, chain(2)],
    ['a chain', 60, chain(60)],
    ['a ring', 12, ring(12)],
    ['a hub with 30 leaves', 31, star(30)],
    ['a hub with 400 leaves', 401, star(400)],
    ['everything linked to everything', 20, range(20).flatMap((i) => range(i).map((j): Pair => [i, j]))],
    ['a tree', 255, range(254).map((i): Pair => [i >> 1, i + 1])],
    ['a lattice', 400, lattice(20)]
  ])('places %s without overlaps, starting at the origin', (_, n, pairs) => {
    arrange(boxes(n), links(pairs));
  });

  it('puts linked boxes closer than the rest', () => {
    const { distance } = arrange(boxes(400), links(lattice(20)));
    const linked = lattice(20).map(([a, b]) => distance(a, b));
    const any = range(400).map((i) => distance(i, (i * 151 + 77) % 400));
    expect(Math.max(...linked)).toBeLessThan(median(any));
    // Its corners, 38 links apart, end up far apart too.
    expect(distance(0, 399)).toBeGreaterThan(10 * median(linked));
  });

  it('shows the shape of the network: distances follow the number of links', () => {
    const n = 12;
    const { distance } = arrange(boxes(n), links(ring(n)));
    const across = distance(0, n / 2);
    expect(across).toBeGreaterThan(2 * distance(0, 1));
    expect(distance(0, 3)).toBeGreaterThan(distance(0, 1));
    expect(across).toBeGreaterThan(distance(0, 3));
  });

  it('leaves no box far from what it is linked to, on networks larger than the pivots', () => {
    // The pivots (50) guide the other boxes. Pulled back by all of them, they used
    // to be thrown out of the drawing, with links ten times longer than the rest.
    const tree = range(1022).map((i): Pair => [i >> 1, i + 1]);
    const { distance } = arrange(boxes(1023), links(tree));
    const lengths = tree.map(([a, b]) => distance(a, b));
    expect(Math.max(...lengths)).toBeLessThan(4 * median(lengths));
  });

  it('does not depend on the input order to find short lines', () => {
    // A lattice numbered at random: a plain grid in input order would scatter its neighbours.
    const n = 225;
    const shuffled = range(n).map((i) => (i * 101 + 13) % n);
    const pairs = lattice(15).map(([a, b]): Pair => [shuffled[a], shuffled[b]]);
    const { distance } = arrange(boxes(n), links(pairs));
    const inOrder = (i: number) => ({ x: (i % 15) * 240, y: Math.floor(i / 15) * 112 });
    const grid = pairs.map(([a, b]) => Math.hypot(inOrder(a).x - inOrder(b).x, inOrder(a).y - inOrder(b).y));
    expect(median(pairs.map(([a, b]) => distance(a, b)))).toBeLessThan(median(grid) / 2);
  });

  it('keeps a straight chain compact', () => {
    const { distance } = arrange(boxes(5), links(chain(5)));
    for (const [a, b] of chain(5)) expect(distance(a, b)).toBeLessThan(2 * Math.hypot(240, 112));
  });

  it('packs separate networks apart, the largest first, single boxes last', () => {
    // Boxes 0–1 are single, 2–4 a chain, 5–14 a longer one.
    const { rects } = arrange(boxes(15), links([...chain(3, 2), ...chain(10, 5)]));
    const bounds = (ids: number[]) => {
      const own = ids.map((i) => rects[i].rect);
      const x = Math.min(...own.map((r) => r.x));
      const y = Math.min(...own.map((r) => r.y));
      return {
        x,
        y,
        width: Math.max(...own.map((r) => r.x + r.width)) - x,
        height: Math.max(...own.map((r) => r.y + r.height)) - y
      };
    };
    const [long, short] = [bounds(range(10).map((i) => 5 + i)), bounds([2, 3, 4])];
    expect(findOverlaps([long, short, bounds([0]), bounds([1])].map((rect, i) => ({ id: `${i}`, rect })))).toEqual([]);
    const reading = (r: { x: number; y: number }) => r.y * 1e6 + r.x;
    expect(long).toMatchObject({ x: expect.closeTo(0), y: expect.closeTo(0) });
    expect(reading(rects[0].rect)).toBeGreaterThan(reading(short));
  });

  it('lays out boxes without links in rows', () => {
    const { rects } = arrange(boxes(100), []);
    const right = Math.max(...rects.map((r) => r.rect.x + BOX.width));
    const bottom = Math.max(...rects.map((r) => r.rect.y + BOX.height));
    expect(right / bottom).toBeGreaterThan(0.8);
    expect(right / bottom).toBeLessThan(4);
  });

  it('takes boxes of different sizes', () => {
    const items = boxes(60).map((it, i) => ({ ...it, size: { width: 80 + (i % 5) * 90, height: 40 + (i % 3) * 60 } }));
    arrange(items, links([...chain(60), [0, 30], [10, 50]]));
  });

  it('ignores repeated links, unknown ids and a box linked to itself', () => {
    const items = boxes(6);
    const clean = arrangeByLinks(items, links(chain(6)));
    const noisy = [
      ...links(chain(6)),
      ...links(chain(6).map(([a, b]) => [b, a])),
      { a: 'n1', b: 'n1' },
      { a: 'n1', b: 'missing' }
    ];
    expect(arrangeByLinks(items, noisy)).toEqual(clean);
  });

  it('is deterministic', () => {
    const run = () => arrangeByLinks(boxes(100), links(lattice(10)));
    expect(run()).toEqual(run());
  });

  it('handles one item and none', () => {
    expect(arrangeByLinks([], [])).toEqual(new Map());
    expect(arrangeByLinks(boxes(1), [])).toEqual(new Map([['n0', { x: 0, y: 0 }]]));
  });

  it('places a thousand boxes quickly', () => {
    const start = performance.now();
    arrange(boxes(1024), links(lattice(32)));
    // Well under a second on any recent machine; the limit only catches a blow-up.
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
