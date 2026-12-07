import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import {
  BusBar,
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  Connection,
  DiagramInstance,
  MapResolver,
  Position,
  Serializer,
  SldDocument,
  element,
  external,
  type SldDocumentJson
} from '@sld-kit/core';
import { CompositeCanvas, type CompositeCanvasHandle } from '../src/composite/CompositeCanvas';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const N = 6;

/** A one-bay drawing named `id` (its position is `L1`, its feeder `OUT`). */
function substation(id: string): SldDocument {
  const doc = new SldDocument({ id, name: id, substation: id, voltageKv: 220 }, { rows: 2, cols: 1 });
  doc.addElement(BusBar.of({ id: 'bb', label: 'BB1', row: 0 }));
  doc.addElement(Position.of({ id: 'p', label: 'L1', type: 'line', row: 1, col: 0 }));
  doc.addElement(
    Connection.of({ id: 'c', from: element('p'), to: external({ asset: 'line', label: 'OUT', direction: 'down' }) })
  );
  return doc;
}

/** N drawings in a row, the first two joined by a named line. */
function row(boxMode: boolean) {
  const doc = new CompositeDocument({ id: 'g', name: 'Grid', boxMode });
  const docs = new Map<string, SldDocumentJson>();
  for (let i = 0; i < N; i++) {
    const id = `S${i}`;
    doc.addChild(DiagramInstance.of({ id, libraryId: id, x: i * 900, y: 0 }));
    docs.set(id, Serializer.toJSON(substation(id)));
  }
  const anchor = (instanceId: string) => ({ kind: 'anchor' as const, instanceId, connectionId: 'c' });
  doc.addLine(new CompositeLine('tie', [anchor('S0'), anchor('S1')], 'line', undefined, undefined, 'Tie One'));
  doc.resolveChildren(new MapResolver(docs));
  return doc;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 200))); // texts follow the settled view
const texts = (el: HTMLElement) => [...el.querySelectorAll('text')].map((t) => t.textContent ?? '');

describe('CompositeCanvas decluttering', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
    vi.restoreAllMocks();
  });

  async function render(doc: CompositeDocument, props: Record<string, unknown> = {}) {
    const box = { x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON() {} };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    const layout = new CompositeLayoutEngine().layout(doc);
    const handle = createRef<CompositeCanvasHandle>();
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() =>
      createRoot(host!).render(
        createElement(CompositeCanvas, { ref: handle, layout, boxMode: !!doc.meta.boxMode, ...props })
      )
    );
    await settle();
    return { el: host, handle, layout };
  }

  it('a view with few children shows every text', async () => {
    const { el } = await render(row(false));
    const t = texts(el);
    expect(t.filter((s) => s === 'L1')).toHaveLength(N); // element labels
    expect(t).toContain('Tie One'); // line name
    expect(t).toContain('S0'); // titles
  });

  it('a crowded view keeps the titles and drops the lower ranks, back once zoomed in', async () => {
    const { el, handle, layout } = await render(row(false), { declutter: { elementLabels: 3, lineTexts: 4 } });
    let t = texts(el);
    expect(t.filter((s) => /^S\d$/.test(s))).toHaveLength(N); // titles always
    expect(t).not.toContain('L1');
    expect(t).not.toContain('Tie One');
    act(() => handle.current!.flyTo(layout.children[0].worldBounds, { durationMs: 0 }));
    await settle();
    t = texts(el);
    expect(t).toContain('L1');
    expect(t).toContain('Tie One');
  });

  it('box view keeps box names however crowded', async () => {
    const { el } = await render(row(true), { declutter: { elementLabels: 1, lineTexts: 1 } });
    expect(texts(el).filter((s) => /^S\d$/.test(s))).toHaveLength(N);
  });

  it('never shows a text the label toggles turned off', async () => {
    const { el } = await render(row(false), { showPositionLabels: false });
    expect(texts(el)).not.toContain('L1');
    expect(texts(el)).toContain('OUT');
  });

  it('declutter={false} shows every text', async () => {
    const { el } = await render(row(false), { declutter: false });
    expect(texts(el).filter((s) => s === 'L1')).toHaveLength(N);
  });

  it('the SVG export draws every text, however crowded the view', async () => {
    const { el, handle } = await render(row(false), { declutter: { elementLabels: 1, lineTexts: 1 } });
    expect(texts(el)).not.toContain('L1');
    let atSnapshot: string[] = [];
    await act(async () => {
      await handle.current!.exportSvg({
        beforeSnapshot: () => {
          atSnapshot = texts(el);
          return undefined;
        }
      });
    });
    expect(atSnapshot.filter((s) => s === 'L1')).toHaveLength(N);
    expect(atSnapshot).toContain('Tie One');
  });
});
