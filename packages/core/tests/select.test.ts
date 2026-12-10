import { describe, it, expect } from 'vitest';
import type { ExternalDirection } from '@sld-kit/schema';
import {
  CommandStack,
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSerializer,
  DiagramInstance,
  MapResolver,
  Serializer,
  buildDocument,
  childrenInRect,
  removeChildrenCommand
} from '../src';

const sub = (id: string, feeders: Record<string, ExternalDirection>) =>
  buildDocument({
    meta: { id, name: id.toUpperCase(), voltageKv: 220 },
    busbars: [{ label: 'BB', row: 0 }],
    bays: Object.entries(feeders).map(([fid, direction], col) => ({
      col,
      positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: fid, direction, id: fid } }]
    }))
  });

/** A row of three boxes (a — b — c), joined a–b and b–c. Box view. */
function row() {
  const docs = {
    a: sub('a', { 'a-b': 'right' }),
    b: sub('b', { 'b-a': 'left', 'b-c': 'right' }),
    c: sub('c', { 'c-b': 'left' })
  };
  const doc = new CompositeDocument({ id: 'x', name: 'x', boxMode: true });
  doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'a', x: 0, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'b', libraryId: 'b', x: 600, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'c', libraryId: 'c', x: 1200, y: 0 }));
  const anchor = (instanceId: string, connectionId: string) => ({ kind: 'anchor' as const, instanceId, connectionId });
  doc.addLine(new CompositeLine('ab', [anchor('a', 'a-b'), anchor('b', 'b-a')]));
  doc.addLine(new CompositeLine('bc', [anchor('b', 'b-c'), anchor('c', 'c-b')]));
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

describe('childrenInRect', () => {
  const layout = new CompositeLayoutEngine().layout(row());
  const bounds = (id: string) => layout.children.find((c) => c.instance.id === id)!.worldBounds;

  it('selects every child the rect touches, in z-order', () => {
    const a = bounds('a');
    const b = bounds('b');
    // From the middle of a to the middle of b.
    const rect = { x: a.x + a.width / 2, y: a.y, width: b.x + b.width / 2 - (a.x + a.width / 2), height: 10 };
    expect(childrenInRect(layout, rect)).toEqual(['a', 'b']);
  });

  it('accepts a rect dragged up and to the left', () => {
    const b = bounds('b');
    const rect = { x: b.x + b.width + 5, y: b.y + b.height, width: -(b.width / 2), height: -b.height };
    expect(childrenInRect(layout, rect)).toEqual(['b']);
  });

  it("'contain' only counts children wholly inside", () => {
    const a = bounds('a');
    const b = bounds('b');
    const rect = { x: a.x - 1, y: a.y - 1, width: b.x + b.width / 2 - a.x, height: a.height + 2 };
    expect(childrenInRect(layout, rect, { mode: 'contain' })).toEqual(['a']);
    expect(childrenInRect(layout, rect)).toEqual(['a', 'b']);
  });

  it('finds nothing in empty space', () => {
    expect(childrenInRect(layout, { x: -5000, y: -5000, width: 100, height: 100 })).toEqual([]);
  });
});

describe('removeChildrenCommand', () => {
  it('removes the children and every line touching them, once each, as one undo step', () => {
    const doc = row();
    const snap = () => {
      const { children, lines } = CompositeSerializer.toJSON(doc);
      const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((p, q) => p.id.localeCompare(q.id));
      return { children: byId(children), lines: byId(lines) };
    };
    const before = snap();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(removeChildrenCommand(doc, ['b', 'a', 'b', 'missing']), doc);
    expect(doc.allChildren().map((c) => c.id)).toEqual(['c']);
    expect(doc.allLines()).toEqual([]);

    stack.undo(doc);
    expect(snap()).toEqual(before);
    // Restored on top, in their original relative order.
    expect(doc.allChildren().map((c) => c.id)).toEqual(['c', 'a', 'b']);
  });

  it('keeps lines between children that stay', () => {
    const doc = row();
    removeChildrenCommand(doc, ['c']).do(doc);
    expect(doc.allLines().map((l) => l.id)).toEqual(['ab']);
  });
});
