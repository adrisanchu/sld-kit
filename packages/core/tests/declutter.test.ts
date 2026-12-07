import { describe, it, expect } from 'vitest';
import { CompositeDocument, CompositeLayoutEngine, DiagramInstance, childrenInView, declutterTexts } from '../src';

describe('declutter', () => {
  it('counts the children a view meets', () => {
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
    for (let i = 0; i < 5; i++)
      doc.addChild(DiagramInstance.of({ id: `c${i}`, libraryId: `c${i}`, x: i * 1000, y: 0 }));
    const layout = new CompositeLayoutEngine().layout(doc);
    const b = layout.children[1].worldBounds;
    expect(childrenInView(layout, { x: b.x, y: b.y, width: 1500, height: b.height })).toBe(2);
    expect(childrenInView(layout, { x: -1e6, y: -1e6, width: 2e6, height: 2e6 })).toBe(5);
    expect(childrenInView(layout, { x: 0, y: 1e5, width: 10, height: 10 })).toBe(0);
  });

  it('shows fewer ranks of text as the view gets crowded', () => {
    expect(declutterTexts(6)).toEqual({ lineTexts: true, elementLabels: true });
    expect(declutterTexts(30)).toEqual({ lineTexts: true, elementLabels: true });
    expect(declutterTexts(31)).toEqual({ lineTexts: true, elementLabels: false });
    expect(declutterTexts(151)).toEqual({ lineTexts: false, elementLabels: false });
  });

  it('takes its own thresholds', () => {
    expect(declutterTexts(40, { elementLabels: 50 })).toEqual({ lineTexts: true, elementLabels: true });
    expect(declutterTexts(40, { lineTexts: 20 })).toEqual({ lineTexts: false, elementLabels: false });
  });
});
