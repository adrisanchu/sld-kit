import { describe, it, expect } from 'vitest';
import { findOverlaps, resolveDrop, type OverlapItem } from '../src';

const box = (id: string, x: number, y: number, width = 100, height = 40): OverlapItem => ({
  id,
  rect: { x, y, width, height }
});
const shifted = (items: OverlapItem[], ids: string[], d: { x: number; y: number }) =>
  items.map((it) =>
    ids.includes(it.id) ? { ...it, rect: { ...it.rect, x: it.rect.x + d.x, y: it.rect.y + d.y } } : it
  );

describe('resolveDrop', () => {
  it('leaves a clear drop where it is', () => {
    expect(resolveDrop([box('a', 0, 0), box('b', 300, 0)], ['a'], { gap: 10 })).toEqual({ x: 0, y: 0 });
  });

  it('nudges a box off its neighbour by the shortest way, keeping the gap', () => {
    // Overlaps b by 20 on x and 30 on y: out to the left (20 + gap) is shortest.
    const items = [box('a', 0, 0), box('b', 80, 10)];
    const d = resolveDrop(items, ['a'], { gap: 10 })!;
    expect(d).toEqual({ x: -30, y: 0 });
    expect(findOverlaps(shifted(items, ['a'], d), { gap: 10 - 1e-6 })).toEqual([]);
  });

  it('moves a whole selection as one rigid block', () => {
    // a and b move together; c sits under b.
    const items = [box('a', 0, 0), box('b', 200, 0), box('c', 210, 30)];
    const d = resolveDrop(items, ['a', 'b'], { gap: 5 })!;
    expect(d).toEqual({ x: 0, y: -15 }); // up: 10 + 5, shorter than any sideways move
    const after = shifted(items, ['a', 'b'], d);
    expect(after[1].rect.x - after[0].rect.x).toBe(200); // relative places kept
    expect(findOverlaps(after, { gap: 5 - 1e-6 }).filter((p) => p.a === 'c' || p.b === 'c')).toEqual([]);
  });

  it('ignores overlaps inside the moved block', () => {
    expect(resolveDrop([box('a', 0, 0), box('b', 50, 0), box('c', 500, 0)], ['a', 'b'])).toEqual({ x: 0, y: 0 });
  });

  it('escapes a box squeezed between neighbours to the nearest spot clear of all', () => {
    // A row of still boxes with no room between them; the drop lands on the middle one.
    const items = [box('l', 0, 0), box('m', 110, 0), box('r', 220, 0), box('x', 115, 5)];
    const d = resolveDrop(items, ['x'], { gap: 10 })!;
    const after = shifted(items, ['x'], d);
    expect(findOverlaps(after, { gap: 10 - 1e-6 })).toEqual([]);
    // Above or below the row (|dy| = 45 or 55), nowhere sideways (≥ 115 away).
    expect(Math.abs(d.y)).toBeLessThan(60);
    expect(d.x).toBe(0);
  });

  it('is deterministic', () => {
    const items = [box('a', 0, 0), box('b', 100, 0), box('c', 0, 50), box('x', 40, 20)];
    expect(resolveDrop(items, ['x'], { gap: 8 })).toEqual(resolveDrop(items, ['x'], { gap: 8 }));
  });

  it("'reject' refuses an overlapping drop and accepts a clear one", () => {
    expect(resolveDrop([box('a', 0, 0), box('b', 50, 0)], ['a'], { strategy: 'reject' })).toBeNull();
    expect(resolveDrop([box('a', 0, 0), box('b', 500, 0)], ['a'], { strategy: 'reject' })).toEqual({ x: 0, y: 0 });
  });

  it('stays clear in a crowd of 100 boxes', () => {
    const items: OverlapItem[] = [];
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) items.push(box(`b${i}-${j}`, i * 130, j * 60));
    items.push(box('x', 300, 200), box('y', 420, 230));
    const d = resolveDrop(items, ['x', 'y'], { gap: 12 })!;
    expect(
      findOverlaps(shifted(items, ['x', 'y'], d), { gap: 12 - 1e-6 }).filter(
        (p) => /^[xy]$/.test(p.a) !== /^[xy]$/.test(p.b)
      )
    ).toEqual([]);
  });
});
