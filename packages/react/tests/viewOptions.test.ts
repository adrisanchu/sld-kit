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
  SLD_LAYOUT,
  arrowheadPath,
  element,
  external
} from '@sld-kit/core';
import { CompositeCanvas, type CompositeCanvasHandle } from '../src/composite/CompositeCanvas';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** One bay feeding a load (or another asset): in box view it hangs off the box, labelled `LOAD`. */
function substation(asset: 'demand' | 'transformer' | 'line' = 'demand'): SldDocument {
  const doc = new SldDocument({ id: 'S', name: 'S', substation: 'S', voltageKv: 220 }, { rows: 2, cols: 1 });
  doc.addElement(BusBar.of({ id: 'bb', label: 'BB1', row: 0 }));
  doc.addElement(Position.of({ id: 'p', label: 'L1', type: 'line', row: 1, col: 0 }));
  doc.addElement(
    Connection.of({ id: 'c', from: element('p'), to: external({ asset, label: 'LOAD', direction: 'down' }) })
  );
  return doc;
}

describe('CompositeCanvas view options', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
  });

  function render(boxMode: boolean, props: Record<string, unknown>, asset?: 'demand' | 'transformer' | 'line') {
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode, defaultRouting: 'orthogonal' });
    doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'S', x: 0, y: 0 }));
    doc.resolveChildren(new MapResolver(new Map([['S', Serializer.toJSON(substation(asset))]])));
    const layout = new CompositeLayoutEngine().layout(doc);
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(CompositeCanvas, { layout, boxMode, ...props })));
    return host;
  }

  it('childPositionColorClass recolours positions only; null falls back to the type token', () => {
    const volt = () => 'sld-volt-220';
    const byType = render(false, { childColorClass: volt, childPositionColorClass: () => null });
    expect(byType.querySelector('.sld-position')!.getAttribute('class')).toContain('sld-pos-line');
    expect(byType.querySelector('.sld-busbar')!.getAttribute('class')).toContain('sld-volt-220');
    host?.remove();
    const byVoltage = render(false, { childColorClass: volt });
    expect(byVoltage.querySelector('.sld-position')!.getAttribute('class')).toContain('sld-volt-220');
  });

  it('showConnectionLabels also hides the labels of box view hanging ties', () => {
    expect(render(true, {}).textContent).toContain('LOAD');
    host?.remove();
    expect(render(true, { showConnectionLabels: false }).textContent).not.toContain('LOAD');
  });

  it('an auto-linked transformer shows its symbol on the link, in box view only', () => {
    const symbols = (boxMode: boolean) => {
      const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode, defaultRouting: 'orthogonal' });
      for (const [id, x] of [
        ['a', 0],
        ['b', 700]
      ] as const)
        doc.addChild(DiagramInstance.of({ id, libraryId: 'S', x, y: 0 }));
      doc.resolveChildren(new MapResolver(new Map([['S', Serializer.toJSON(substation('transformer'))]])));
      const layout = new CompositeLayoutEngine().layout(doc);
      host = document.createElement('div');
      document.body.appendChild(host);
      act(() => createRoot(host!).render(createElement(CompositeCanvas, { layout, boxMode })));
      const link = host.querySelector('path.stroke-primary\\/70')!.parentElement!;
      const n = link.querySelectorAll('circle[r="6"]').length;
      host.remove();
      return n;
    };
    expect(symbols(true)).toBe(2); // the two windings
    expect(symbols(false)).toBe(0);
  });

  it('a line out of the grid is an arrow with its label and no glyph', () => {
    const line = render(true, {}, 'line');
    expect(line.textContent).toContain('LOAD');
    const lead = [...line.querySelectorAll('polyline')].find((p) => p.getAttribute('points')?.split(' ').length === 2)!;
    expect(lead.parentElement!.querySelectorAll('path')).toHaveLength(1); // the arrowhead
    expect(lead.parentElement!.querySelector('circle, rect')).toBeNull();
  });

  it('outgoing arrows take the colour of their feeder in the drawing; loads stay neutral', () => {
    const volt = () => 'sld-volt-220';
    const tie = (props: Record<string, unknown>, asset: 'demand' | 'transformer' | 'line') => {
      const g = [...render(true, props, asset).querySelectorAll('polyline')].find((p) => p.nextElementSibling)!;
      const cls = g.parentElement!.getAttribute('class')!;
      host?.remove();
      return cls;
    };
    expect(tie({ childColorClass: volt }, 'line')).toContain('sld-volt-220');
    expect(tie({ childColorClass: volt }, 'transformer')).toContain('sld-volt-220');
    expect(tie({ childColorClass: volt }, 'demand')).toContain('text-primary');
    // No colour known, or connections kept neutral on purpose.
    expect(tie({}, 'line')).toContain('text-primary');
    expect(tie({ childColorClass: volt, childConnectionColorClass: () => null }, 'line')).toContain('text-primary');
  });

  it('a hanging transformer ends in an arrowhead, as in the export; a load ends at its glyph', () => {
    const drawn = new CompositeDocument({ id: 'c', name: 'c', boxMode: true, defaultRouting: 'orthogonal' });
    drawn.addChild(DiagramInstance.of({ id: 'a', libraryId: 'S', x: 0, y: 0 }));
    drawn.resolveChildren(new MapResolver(new Map([['S', Serializer.toJSON(substation('transformer'))]])));
    const { arrow } = new CompositeLayoutEngine().layout(drawn).hangers[0];
    const head = `path[d="${arrowheadPath(arrow!.at, arrow!.angle, SLD_LAYOUT.arrowSize)}"]`;
    expect(render(true, {}, 'transformer').querySelectorAll(head)).toHaveLength(1);
    host?.remove();
    expect(render(true, {}).querySelectorAll(head)).toHaveLength(0);
  });
});

describe('CompositeCanvas pan / zoom', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
    vi.restoreAllMocks();
  });

  it('a pan only translates the content group; a zoom writes the viewBox', () => {
    const box = { x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON() {} };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
    doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'S', x: 0, y: 0 }));
    doc.resolveChildren(new MapResolver(new Map([['S', Serializer.toJSON(substation())]])));
    const layout = new CompositeLayoutEngine().layout(doc);
    host = document.createElement('div');
    document.body.appendChild(host);
    const handle = createRef<CompositeCanvasHandle>();
    act(() => createRoot(host!).render(createElement(CompositeCanvas, { ref: handle, layout, boxMode: true })));
    const svg = host.querySelector('svg')!;
    const view = svg.querySelector('[data-sld-view]')!;
    const before = svg.getAttribute('viewBox');

    act(() => {
      svg.dispatchEvent(new WheelEvent('wheel', { deltaX: 100, deltaY: 0, bubbles: true, cancelable: true }));
    });
    expect(svg.getAttribute('viewBox')).toBe(before);
    expect(view.getAttribute('transform')).toMatch(/^translate\(-\d/);

    act(() => handle.current!.zoomOut());
    expect(svg.getAttribute('viewBox')).not.toBe(before);
    expect(view.hasAttribute('transform')).toBe(false);
  });
});
