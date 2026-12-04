import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement } from 'react';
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
  element,
  external
} from '@sld-kit/core';
import { CompositeCanvas } from '../src/composite/CompositeCanvas';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A one-bay drawing whose feeder carries the shared connection id `tie`. */
function bay(id: string): SldDocument {
  const doc = new SldDocument({ id, name: id, substation: id, voltageKv: 220 }, { rows: 2, cols: 1 });
  doc.addElement(BusBar.of({ id: 'bb', label: 'BB1', row: 0 }));
  doc.addElement(Position.of({ id: 'p', label: 'L1', type: 'line', row: 1, col: 0 }));
  doc.addElement(
    Connection.of({ id: 'tie', from: element('p'), to: external({ asset: 'line', label: 'TIE', direction: 'down' }) })
  );
  return doc;
}

describe('CompositeCanvas auto-links', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
  });

  function render(props: Record<string, unknown>) {
    const doc = new CompositeDocument({ id: 'c', name: 'c' });
    doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'A', x: 0, y: 0 }));
    doc.addChild(DiagramInstance.of({ id: 'b', libraryId: 'B', x: 600, y: 0 }));
    doc.resolveChildren(
      new MapResolver(
        new Map([
          ['A', Serializer.toJSON(bay('A'))],
          ['B', Serializer.toJSON(bay('B'))]
        ])
      )
    );
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.links.map((l) => l.connectionId)).toEqual(['tie']);
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(CompositeCanvas, { layout, ...props })));
    return host;
  }

  it('draws the selected auto-link solid and heavier', () => {
    expect(render({}).querySelector('[data-state="selected"]')).toBeNull();
    host?.remove();
    const link = render({ selectedLinkId: 'tie' }).querySelector('g[data-state="selected"] path')!;
    expect(link.getAttribute('class')).toBe('stroke-primary');
    expect(link.getAttribute('stroke-width')).toBe('3');
  });

  it('reports a press on an auto-link', () => {
    const onLinkDown = vi.fn();
    const el = render({ onLinkDown });
    const hit = el.querySelector('polyline[stroke="transparent"]')!;
    act(() => {
      hit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(onLinkDown).toHaveBeenCalledWith(expect.objectContaining({ connectionId: 'tie' }));
  });
});
