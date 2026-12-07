import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { CompositeDocument, CompositeLayoutEngine, DiagramInstance } from '@sld-kit/core';
import { CompositeCanvas, type CompositeCanvasHandle } from '../src/composite/CompositeCanvas';
import type { ViewBox } from '../src/panzoom';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CompositeCanvas zoom limits', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
    vi.restoreAllMocks();
  });

  /** A wide composite (60 placeholders in a row), fitted on a 1000 × 500 px canvas. */
  function render() {
    const box = { x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON() {} };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
    for (let i = 0; i < 60; i++)
      doc.addChild(DiagramInstance.of({ id: `c${i}`, libraryId: `c${i}`, x: i * 2000, y: 0 }));
    const layout = new CompositeLayoutEngine().layout(doc);
    const handle = createRef<CompositeCanvasHandle>();
    let view: ViewBox = { x: 0, y: 0, w: 0, h: 0 };
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() =>
      createRoot(host!).render(
        createElement(CompositeCanvas, {
          ref: handle,
          layout,
          boxMode: true,
          onViewBoxChange: (vb: ViewBox) => (view = vb)
        })
      )
    );
    return { handle, layout, view: () => view };
  }

  it('zooming out after flying deep into one child is one step, not a jump to the limit', () => {
    const { handle, layout, view } = render();
    act(() => handle.current!.zoomToFit());
    const fitWidth = view().w;
    act(() => handle.current!.flyTo(layout.children[0].worldBounds, { durationMs: 0 }));
    const deep = view().w;
    expect(fitWidth / deep).toBeGreaterThan(8); // deeper than the wheel's 8× of the fit
    act(() => handle.current!.zoomOut());
    expect(view().w / deep).toBeCloseTo(1.2, 5);
  });

  it('the wheel can zoom in as far as a fly goes on a large composite', () => {
    const { handle, view } = render();
    act(() => handle.current!.zoomToFit());
    const fitWidth = view().w;
    for (let i = 0; i < 40; i++) act(() => handle.current!.zoomIn());
    // 8× the fit would stop at fitWidth / 8; the 2 px-per-unit floor lets it go on.
    expect(fitWidth / view().w).toBeGreaterThan(8);
  });
});
