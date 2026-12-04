import { describe, it, expect, afterEach } from 'vitest';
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

/** One bay feeding a load: in box view the load hangs off the box, labelled `LOAD`. */
function substation(): SldDocument {
  const doc = new SldDocument({ id: 'S', name: 'S', substation: 'S', voltageKv: 220 }, { rows: 2, cols: 1 });
  doc.addElement(BusBar.of({ id: 'bb', label: 'BB1', row: 0 }));
  doc.addElement(Position.of({ id: 'p', label: 'L1', type: 'line', row: 1, col: 0 }));
  doc.addElement(
    Connection.of({ id: 'c', from: element('p'), to: external({ asset: 'demand', label: 'LOAD', direction: 'down' }) })
  );
  return doc;
}

describe('CompositeCanvas view options', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
  });

  function render(boxMode: boolean, props: Record<string, unknown>) {
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode, defaultRouting: 'orthogonal' });
    doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'S', x: 0, y: 0 }));
    doc.resolveChildren(new MapResolver(new Map([['S', Serializer.toJSON(substation())]])));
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
});
