import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import {
  BusBar,
  CompositeDocument,
  CompositeLayoutEngine,
  Connection,
  DiagramInstance,
  MapResolver,
  Position,
  Serializer,
  SldDocument,
  bundleComposite,
  element,
  external,
  type SldDocumentJson
} from '@sld-kit/core';
import { CompositeCanvas, type CompositeCanvasHandle } from '../src/composite/CompositeCanvas';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const N = 8;

/** A one-bay drawing, its feeder labelled. */
function substation(id: string): SldDocument {
  const doc = new SldDocument({ id, name: id, substation: id, voltageKv: 220 }, { rows: 2, cols: 1 });
  doc.addElement(BusBar.of({ id: 'bb', label: 'BB1', row: 0 }));
  doc.addElement(Position.of({ id: 'p', label: 'L1', type: 'line', row: 1, col: 0 }));
  doc.addElement(
    Connection.of({ id: 'c', from: element('p'), to: external({ asset: 'line', label: 'OUT', direction: 'down' }) })
  );
  return doc;
}

/** N drawings far apart (so fitting them all makes each one tiny on screen). */
function grid(boxMode: boolean) {
  const doc = new CompositeDocument({ id: 'g', name: 'Grid', boxMode });
  const docs = new Map<string, SldDocumentJson>();
  for (let i = 0; i < N; i++) {
    const id = `s${i}`;
    doc.addChild(DiagramInstance.of({ id, libraryId: id, x: i * 20000, y: 0 }));
    docs.set(id, Serializer.toJSON(substation(id)));
  }
  doc.resolveChildren(new MapResolver(docs));
  return doc;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 200))); // the scale follows the settled view

describe('CompositeCanvas level of detail', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
    vi.restoreAllMocks();
    delete (SVGElement.prototype as { clientWidth?: number }).clientWidth;
    delete (SVGElement.prototype as { clientHeight?: number }).clientHeight;
  });

  async function render(doc: CompositeDocument, props: Record<string, unknown> = {}) {
    // A 1000 × 500 px canvas (happy-dom lays nothing out).
    const box = { x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON() {} };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    Object.defineProperty(SVGElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
    Object.defineProperty(SVGElement.prototype, 'clientHeight', { configurable: true, get: () => 500 });
    const layout = new CompositeLayoutEngine().layout(doc);
    const handle = createRef<CompositeCanvasHandle>();
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() =>
      createRoot(host!).render(
        createElement(CompositeCanvas, { ref: handle, layout, boxMode: doc.meta.boxMode, ...props })
      )
    );
    await settle();
    return { el: host, handle, layout };
  }
  const count = (el: HTMLElement, sel: string) => el.querySelectorAll(sel).length;

  it('draws tiny drawings as their frame, and full ones once zoomed in', async () => {
    const { el, handle, layout } = await render(grid(false));
    expect(count(el, '.sld-child-outline')).toBe(N);
    expect(count(el, '.sld-position')).toBe(0);
    const first = layout.children[0].worldBounds;
    act(() => handle.current!.flyTo(first, { durationMs: 0 }));
    await settle();
    expect(count(el, '.sld-position')).toBeGreaterThan(0);
    expect(count(el, '.sld-child-outline')).toBeLessThan(N);
  });

  it('draws everything with lod={false}', async () => {
    const { el } = await render(grid(false), { lod: false });
    expect(count(el, '.sld-child-outline')).toBe(0);
    expect(count(el, '.sld-position')).toBe(N);
  });

  it('the SVG export draws every drawing in full, even zoomed out', async () => {
    const { el, handle } = await render(grid(false));
    expect(count(el, '.sld-child-outline')).toBe(N);
    // Counted while the export's clean view is on screen (happy-dom has no CSS,
    // so the snapshot itself comes out empty here).
    let atSnapshot = { positions: 0, outlines: -1, texts: 0 };
    await act(async () => {
      await handle.current!.exportSvg({
        beforeSnapshot: () => {
          atSnapshot = {
            positions: count(el, '.sld-position'),
            outlines: count(el, '.sld-child-outline'),
            texts: count(el, 'text')
          };
          return undefined;
        }
      });
    });
    expect(atSnapshot.positions).toBe(N);
    expect(atSnapshot.outlines).toBe(0);
    expect(atSnapshot.texts).toBeGreaterThan(N);
    expect(count(el, '.sld-child-outline')).toBe(N); // back to the view's level of detail
  });

  it('the .zip export writes every diagram, whatever the canvas draws', async () => {
    // It reads the document, not the canvas: culling and level of detail can't drop a diagram.
    const doc = grid(false);
    const { el, handle, layout } = await render(doc);
    act(() => handle.current!.flyTo(layout.children[0].worldBounds, { durationMs: 0 }));
    await settle();
    expect(count(el, '.sld-child')).toBeLessThan(N); // culled down to what's in view
    const bundle = bundleComposite(doc);
    expect(bundle.files.filter((f) => f.path.includes('/diagrams/'))).toHaveLength(N);
    expect(bundle.unresolved).toEqual([]);
  });
});
