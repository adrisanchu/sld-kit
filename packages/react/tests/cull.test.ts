import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { CompositeDocument, CompositeLayoutEngine, DiagramInstance } from '@sld-kit/core';
import { CompositeCanvas, type CompositeCanvasHandle } from '../src/composite/CompositeCanvas';
import { cullBounds, cullRegion, cullSet, regionServes } from '../src/composite/cull';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A row of placeholder children 1,000 units apart: a, b, c … */
function row(n: number) {
  const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
  for (let i = 0; i < n; i++) {
    const id = String.fromCharCode(97 + i);
    doc.addChild(DiagramInstance.of({ id, libraryId: id, x: i * 1000, y: 0 }));
  }
  return new CompositeLayoutEngine().layout(doc);
}

describe('cull rules', () => {
  const view = { x: 0, y: 0, w: 100, h: 50 };

  it('grows the view by the margin on every side', () => {
    expect(cullRegion(view, 0.5)).toEqual({ x: -50, y: -25, width: 200, height: 100 });
  });

  it('keeps a region while it holds the view and is not much larger than a fresh one', () => {
    const region = cullRegion(view, 0.5);
    expect(regionServes(region, { ...view, x: 40 }, 0.5)).toBe(true); // a pan inside the buffer
    expect(regionServes(region, { ...view, x: 60 }, 0.5)).toBe(false); // past it
    expect(regionServes(region, { x: -100, y: -50, w: 300, h: 150 }, 0.5)).toBe(false); // zoomed out
    expect(regionServes(region, { x: 40, y: 20, w: 20, h: 10 }, 0.5)).toBe(false); // zoomed far in
  });

  it('picks the children that meet the region', () => {
    const layout = row(4);
    const set = cullSet(cullBounds(layout), { x: 900, y: -500, width: 1200, height: 1000 });
    expect(set.children.map((i) => layout.children[i].instance.id)).toEqual(['b', 'c']);
  });
});

describe('CompositeCanvas culling', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
    vi.restoreAllMocks();
  });

  function render(props: Record<string, unknown>) {
    const box = { x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON() {} };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    const handle = createRef<CompositeCanvasHandle>();
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() =>
      createRoot(host!).render(createElement(CompositeCanvas, { ref: handle, layout: row(6), boxMode: true, ...props }))
    );
    return { el: host, handle };
  }
  const drawn = (el: HTMLElement) => el.querySelectorAll('.sld-child').length;

  it('draws only what is near the view, and follows it', () => {
    const { el, handle } = render({});
    expect(drawn(el)).toBe(6); // fitted: all in view
    // Fly onto the first child: the far ones go.
    act(() => handle.current!.flyTo({ x: 0, y: 0, width: 300, height: 150 }, { durationMs: 0 }));
    const near = drawn(el);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(6);
    // Fly to the last one: it is drawn, the first is not.
    act(() => handle.current!.flyTo({ x: 5000, y: 0, width: 300, height: 150 }, { durationMs: 0 }));
    const xs = [...el.querySelectorAll('.sld-child')].map((g) => g.getAttribute('transform') ?? '');
    expect(xs.length).toBeLessThan(6);
    expect(xs.some((t) => t.startsWith('translate(5000'))).toBe(true);
    expect(xs.some((t) => t.startsWith('translate(0'))).toBe(false);
  });

  it('exports every child, even zoomed in on one', async () => {
    const { el, handle } = render({});
    act(() => handle.current!.flyTo({ x: 0, y: 0, width: 300, height: 150 }, { durationMs: 0 }));
    expect(drawn(el)).toBeLessThan(6);
    // Counted while the export's clean view is on screen (happy-dom has no CSS,
    // so the snapshot itself comes out empty here).
    let atSnapshot = 0;
    await act(async () => {
      await handle.current!.exportSvg({
        beforeSnapshot: () => {
          atSnapshot = drawn(el);
          return undefined;
        }
      });
    });
    expect(atSnapshot).toBe(6);
    expect(drawn(el)).toBeLessThan(6); // and back to the culled view
  });

  it('draws everything with cull={false}', () => {
    const { el, handle } = render({ cull: false });
    act(() => handle.current!.flyTo({ x: 0, y: 0, width: 300, height: 150 }, { durationMs: 0 }));
    expect(drawn(el)).toBe(6);
  });
});
