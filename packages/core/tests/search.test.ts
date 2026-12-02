import { describe, it, expect } from 'vitest';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  DiagramInstance,
  MapResolver,
  Serializer,
  buildDocument,
  matchRange,
  normalizeSearchText,
  searchChildren
} from '../src';

const sub = (id: string, name: string, substation?: string) =>
  buildDocument({
    meta: { id, name, substation, voltageKv: 220 },
    busbars: [{ label: 'BB', row: 0 }],
    bays: []
  });

function grid() {
  const docs = {
    'lib-n': sub('lib-n', 'North Ridge', 'Ridge'),
    'lib-p': sub('lib-p', 'Peñalara', 'Sierra'),
    'lib-s': sub('lib-s', 'South', 'Ridge'),
    'lib-r': sub('lib-r', 'Ridgeway', 'Coast')
  };
  const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
  let x = 0;
  for (const lib of Object.keys(docs)) {
    doc.addChild(DiagramInstance.of({ id: `i-${lib.slice(4)}`, libraryId: lib, x, y: 0 }));
    x += 300;
  }
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return new CompositeLayoutEngine().layout(doc);
}

describe('searchChildren', () => {
  const layout = grid();

  it('finds by name, case- and accent-insensitive', () => {
    expect(searchChildren(layout, 'PENA').map((h) => h.label)).toEqual(['Peñalara']);
  });

  it('ranks exact, then prefix, then word start, then anywhere', () => {
    // "ridge": Ridgeway (prefix) before North Ridge (word start).
    expect(searchChildren(layout, 'ridge').map((h) => h.label)).toEqual(['Ridgeway', 'North Ridge']);
    expect(searchChildren(layout, 'south').map((h) => h.label)).toEqual(['South']);
    expect(searchChildren(layout, 'idge').map((h) => h.label)).toEqual(['North Ridge', 'Ridgeway']);
  });

  it('finds by id, reporting the id as the sublabel', () => {
    const [hit] = searchChildren(layout, 'lib-s');
    expect(hit).toMatchObject({ instanceId: 'i-s', label: 'South', sublabel: 'lib-s', matched: 'lib-s' });
    expect(hit.bounds).toEqual(layout.children[2].worldBounds);
  });

  it('searches any field the caller picks', () => {
    const fields = (c: (typeof layout.children)[number]) => [c.name, c.instance.resolved?.meta.substation];
    expect(searchChildren(layout, 'sierra', { fields }).map((h) => [h.label, h.sublabel])).toEqual([
      ['Peñalara', 'Sierra']
    ]);
    // Not the ids any more.
    expect(searchChildren(layout, 'lib-', { fields })).toEqual([]);
  });

  it('finds nothing for an empty query, and honours the limit', () => {
    expect(searchChildren(layout, '   ')).toEqual([]);
    expect(searchChildren(layout, 'i-', { limit: 2 })).toHaveLength(2);
  });
});

describe('matchRange', () => {
  it('maps the match back onto the original text', () => {
    expect(matchRange('Peñalara', 'pena')).toEqual([0, 4]);
    expect(matchRange('North Ridge', 'ridge')).toEqual([6, 11]);
    expect(matchRange('North Ridge', 'x')).toBeNull();
  });

  it('normalises like the search', () => {
    expect(normalizeSearchText('  Ébano ')).toBe('ebano');
  });
});
