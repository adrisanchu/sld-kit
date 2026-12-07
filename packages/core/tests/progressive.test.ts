import { describe, it, expect } from 'vitest';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  DiagramInstance,
  MapResolver,
  Serializer,
  buildDocument,
  findOverlaps,
  progressiveDetail,
  type CompositeLayout,
  type Rect
} from '../src';

/** A substation with `bays` line bays: as a drawing, much bigger than its box. */
function sub(id: string, bays: number) {
  return buildDocument({
    meta: { id, name: id },
    busbars: [{ label: 'BB', row: 0 }],
    bays: Array.from({ length: bays }, (_, col) => ({
      col,
      positions: [
        {
          type: 'line' as const,
          row: 1,
          feeder: { asset: 'line' as const, label: `${id}${col}`, direction: 'down' as const }
        }
      ]
    }))
  });
}

/** `n` boxes in a row, `step` apart. */
function row(n: number, step: number) {
  const doc = new CompositeDocument({ id: 'r', name: 'r', boxMode: true });
  const docs = new Map();
  for (let i = 0; i < n; i++) {
    const id = `c${i}`;
    doc.addChild(DiagramInstance.of({ id, libraryId: id, x: i * step, y: 0 }));
    docs.set(id, Serializer.toJSON(sub(id, 4)));
  }
  doc.resolveChildren(new MapResolver(docs));
  return doc;
}

const boundsOf = (layout: CompositeLayout, id: string) =>
  layout.children.find((c) => c.instance.id === id)!.worldBounds;
const overlaps = (layout: CompositeLayout) =>
  findOverlaps(layout.children.map((c) => ({ id: c.instance.id, rect: c.worldBounds })));

describe('progressiveDetail', () => {
  const layout = new CompositeLayoutEngine().layout(row(40, 1000));
  /** A view over the first `k` boxes. */
  const viewOver = (k: number): Rect => ({ x: -10, y: -100, width: (k - 1) * 1000 + 220, height: 300 });

  it('opens the children in view once few enough are', () => {
    expect(progressiveDetail(layout, viewOver(20), [])).toHaveLength(20);
    expect(progressiveDetail(layout, viewOver(28), [])).toEqual([]);
  });

  it('keeps them open until clearly more are in view', () => {
    const opened = progressiveDetail(layout, viewOver(20), []);
    expect(progressiveDetail(layout, viewOver(28), opened)).toHaveLength(28);
    expect(progressiveDetail(layout, viewOver(35), opened)).toEqual([]);
  });

  it('takes its own thresholds', () => {
    expect(progressiveDetail(layout, viewOver(8), [], { open: 5, close: 10 })).toEqual([]);
    expect(progressiveDetail(layout, viewOver(5), [], { open: 5, close: 10 })).toHaveLength(5);
  });
});

describe('spreadExpanded', () => {
  it('opened drawings push their neighbours apart instead of covering them', () => {
    const doc = row(6, 300);
    const engine = new CompositeLayoutEngine();
    const covering = engine.layout(doc, { expanded: ['c2', 'c3'] });
    expect(overlaps(covering).length).toBeGreaterThan(0);
    const spread = engine.layout(doc, { expanded: ['c2', 'c3'], spreadExpanded: true });
    expect(overlaps(spread)).toEqual([]);
    expect(spread.children.filter((c) => c.expanded).map((c) => c.instance.id)).toEqual(['c2', 'c3']);
  });

  it('moves only what meets `within`: nothing far away jumps', () => {
    const doc = row(12, 300);
    const engine = new CompositeLayoutEngine();
    const plain = engine.layout(doc);
    const within = { x: 300, y: -200, width: 1500, height: 500 }; // around c1…c6
    const spread = engine.layout(doc, { expanded: ['c3'], spreadExpanded: { within } });
    for (const id of ['c9', 'c10', 'c11']) expect(boundsOf(spread, id)).toEqual(boundsOf(plain, id));
    expect(spread.children.find((c) => c.instance.id === 'c3')!.expanded).toBe(true);
  });

  it('shifted neighbours stay boxes', () => {
    const doc = row(6, 300);
    const spread = new CompositeLayoutEngine().layout(doc, { expanded: ['c2'], spreadExpanded: true });
    const moved = spread.children.filter((c) => !c.expanded && c.spreadOffset);
    expect(moved.length).toBeGreaterThan(0);
    for (const c of moved) expect(c.frame.width).toBe(boundsOf(new CompositeLayoutEngine().layout(doc), 'c0').width);
  });
});
