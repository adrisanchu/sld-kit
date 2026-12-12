import { describe, expect, it } from 'vitest';
import { buildDocument, Serializer } from '@sld-kit/core';
import { cimData } from '../src';
import { CGMES_NAMESPACES } from '../src/rdf';

describe('cimData', () => {
  it('reads data.cim from a core element and from its JSON', () => {
    const doc = buildDocument({
      busbars: [{ id: 'b1', label: 'B1', row: 1 }],
      bays: [
        {
          col: 0,
          positions: [
            {
              id: 'p1',
              type: 'line',
              row: 0,
              bars: ['b1'],
              data: { cim: { mRID: '5f0c9a8e-0000-4000-8000-000000000001', devices: { breaker: { name: 'CB-1' } } } }
            }
          ]
        }
      ]
    });
    const position = doc.getElement('p1')!;
    expect(cimData(position)?.mRID).toBe('5f0c9a8e-0000-4000-8000-000000000001');

    const json = Serializer.toJSON(doc).elements.find((e) => e.id === 'p1')!;
    expect(cimData(json)?.devices?.breaker.name).toBe('CB-1');
  });

  it('returns undefined when there is no cim object', () => {
    expect(cimData({})).toBeUndefined();
    expect(cimData({ data: 'text' })).toBeUndefined();
    expect(cimData({ data: { sld: {} } })).toBeUndefined();
    expect(cimData({ data: { cim: [] } })).toBeUndefined();
  });
});

describe('rdf subpath', () => {
  it('exposes the CGMES 3.0 namespaces', () => {
    expect(CGMES_NAMESPACES.cim).toBe('http://iec.ch/TC57/CIM100#');
  });
});
