import { describe, it, expect } from 'vitest';
import type { ExternalDirection } from '@sld-kit/schema';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSvgExporter,
  DEFAULT_COMPOSITE_FACETS,
  DiagramInstance,
  FACET_NONE,
  MapResolver,
  Serializer,
  activeFilterCount,
  buildDocument,
  clearFacets,
  dataFacets,
  keepKnownFacets,
  toggleFacetValue,
  pickFacetValues,
  facetOptions,
  facetsHiding,
  filterLayout,
  isFilterActive,
  passingItems,
  visibleChildIds,
  type ChildLayout,
  type CompositeFacet,
  type FilterSelection
} from '../src';

type Tags = { community?: string; status?: string; groups?: string[] };

/** A substation with a line feeder per peer and a demand hanging off it, tagged through `meta.data`. */
const sub = (id: string, kv: number, tags: Tags, feeders: Record<string, ExternalDirection>) => {
  const doc = buildDocument({
    meta: { id, name: id.toUpperCase(), voltageKv: kv },
    busbars: [{ label: 'BB', row: 0 }],
    bays: [
      ...Object.entries(feeders).map(([fid, direction], col) => ({
        col,
        positions: [{ type: 'line', row: 1, feeder: { asset: 'line' as const, label: fid, direction, id: fid } }]
      })),
      {
        col: Object.keys(feeders).length,
        positions: [
          {
            type: 'line',
            row: 1,
            feeder: { asset: 'demand' as const, label: `${id} load`, direction: 'down' as const, id: `${id}-load` }
          }
        ]
      }
    ]
  });
  doc.meta.data = tags;
  return doc;
};

/** a — b — c in a row (lines a–b and b–c), plus d on its own. Box view. */
function grid() {
  const docs = {
    a: sub('a', 400, { community: 'North', status: 'connected', groups: ['x', 'y'] }, { 'a-b': 'right' }),
    b: sub('b', 220, { community: 'North', status: 'disconnected' }, { 'b-a': 'left', 'b-c': 'right' }),
    c: sub('c', 220, { community: 'South', status: 'connected', groups: ['y'] }, { 'c-b': 'left' }),
    d: sub('d', 132, {}, {})
  };
  const doc = new CompositeDocument({ id: 'g', name: 'g', boxMode: true });
  for (const [id, x, y] of [
    ['a', 0, 0],
    ['b', 600, 0],
    ['c', 1200, 0],
    ['d', 0, 600]
  ] as const)
    doc.addChild(DiagramInstance.of({ id, libraryId: id, x, y }));
  const anchor = (instanceId: string, connectionId: string) => ({ kind: 'anchor' as const, instanceId, connectionId });
  doc.addLine(new CompositeLine('ab', [anchor('a', 'a-b'), anchor('b', 'b-a')]));
  doc.addLine(new CompositeLine('bc', [anchor('b', 'b-c'), anchor('c', 'c-b')]));
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

/** The app's accessor: core never reads `meta.data`, the facet does. */
const tag =
  (k: keyof Tags): CompositeFacet['value'] =>
  (c) =>
    (c.instance.resolved?.meta.data as Tags | undefined)?.[k] ?? null;
const FACETS: CompositeFacet[] = [
  { key: 'community', label: 'Community', value: tag('community') },
  { key: 'status', label: 'Status', value: tag('status') },
  { key: 'groups', label: 'Groups', value: tag('groups') }
];

const doc = grid();
const layout = new CompositeLayoutEngine().layout(doc);
const ids = (s: Set<string> | null) => (s ? [...s].sort() : s);

describe('visibleChildIds', () => {
  it('shows everything (null) while nothing is picked', () => {
    expect(visibleChildIds(layout.children, FACETS, {})).toBeNull();
    expect(visibleChildIds(layout.children, FACETS, { community: [] })).toBeNull();
    expect(isFilterActive({ community: [] })).toBe(false);
  });

  it('ORs the values of one facet and ANDs the facets', () => {
    expect(ids(visibleChildIds(layout.children, FACETS, { community: ['North', 'South'] }))).toEqual(['a', 'b', 'c']);
    expect(ids(visibleChildIds(layout.children, FACETS, { community: ['North'], status: ['connected'] }))).toEqual([
      'a'
    ]);
  });

  it('matches any of a child’s values, and the none option', () => {
    expect(ids(visibleChildIds(layout.children, FACETS, { groups: ['y'] }))).toEqual(['a', 'c']);
    expect(ids(visibleChildIds(layout.children, FACETS, { community: [FACET_NONE] }))).toEqual(['d']);
  });
});

describe('facetOptions', () => {
  it('lists every value with counts given the other facets, sorted, none last', () => {
    const [community, status] = facetOptions(layout.children, FACETS, { status: ['connected'] });
    expect(community.options).toEqual([
      { value: 'North', count: 1, selected: false }, // b is disconnected
      { value: 'South', count: 1, selected: false },
      { value: FACET_NONE, count: 0, selected: false }
    ]);
    // A facet's own pick doesn't narrow its own counts.
    expect(status.options).toEqual([
      { value: 'connected', count: 2, selected: true },
      { value: 'disconnected', count: 1, selected: false },
      { value: FACET_NONE, count: 1, selected: false }
    ]);
  });

  it('keeps a picked value nothing has any more', () => {
    const [community] = facetOptions(layout.children, FACETS, { community: ['West'] });
    expect(community.options.find((o) => o.value === 'West')).toEqual({ value: 'West', count: 0, selected: true });
  });

  it('has defaults from the core meta fields, in natural order', () => {
    const [voltage, substation] = facetOptions(layout.children, DEFAULT_COMPOSITE_FACETS);
    expect(voltage.options.map((o) => o.value)).toEqual(['132 kV', '220 kV', '400 kV']);
    expect(substation.options).toEqual([{ value: FACET_NONE, count: 4, selected: false }]);
  });
});

describe('facetsHiding / activeFilterCount', () => {
  it('names the facets that hide a child', () => {
    const b = layout.children.find((c) => c.instance.id === 'b')!;
    const selection = { community: ['North'], status: ['connected'], groups: ['y'] };
    expect(facetsHiding(b, FACETS, selection)).toEqual(['status', 'groups']);
    expect(activeFilterCount(selection)).toBe(3);
  });
});

describe('filterLayout', () => {
  it('is the same layout when nothing is hidden', () => {
    expect(filterLayout(layout, null)).toBe(layout);
    expect(filterLayout(layout, new Set(['a', 'b', 'c', 'd']))).toBe(layout);
  });

  it('hides children in place, with every route, hanger and snap tip touching them', () => {
    const f = filterLayout(layout, new Set(['a', 'b', 'd']));
    expect(f.children.map((c) => c.instance.id)).toEqual(['a', 'b', 'd']);
    // Nothing moved: the very same child objects.
    expect(f.children[0]).toBe(layout.children[0]);
    expect(f.lines.map((l) => l.line.id)).toEqual(['ab']);
    expect(f.lines[0]).toBe(layout.lines.find((l) => l.line.id === 'ab'));
    expect(f.hangers.some((h) => h.instanceId === 'c')).toBe(false);
    expect(f.hangers.some((h) => h.instanceId === 'a')).toBe(true);
    expect(f.snapTips.every((t) => t.instanceId !== 'c')).toBe(true);
  });

  it('frames only what is left', () => {
    const f = filterLayout(layout, new Set(['a']));
    const a = layout.children.find((c) => c.instance.id === 'a')!.worldBounds;
    expect(f.bounds.x).toBeLessThanOrEqual(a.x);
    expect(f.bounds.x + f.bounds.width).toBeLessThan(layout.bounds.x + layout.bounds.width);
    expect(filterLayout(layout, new Set()).bounds).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('drops auto-links whose ends are hidden', () => {
    // Two children sharing a feeder id auto-link (no manual line claims it).
    const shared = new CompositeDocument({ id: 's', name: 's' });
    const one = buildDocument({
      meta: { id: 'p', name: 'P' },
      busbars: [{ label: 'BB', row: 0 }],
      bays: [
        {
          col: 0,
          positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'T', direction: 'right', id: 'tie' } }]
        }
      ]
    });
    const two = buildDocument({
      meta: { id: 'q', name: 'Q' },
      busbars: [{ label: 'BB', row: 0 }],
      bays: [
        {
          col: 0,
          positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'T', direction: 'left', id: 'tie' } }]
        }
      ]
    });
    shared.addChild(DiagramInstance.of({ id: 'p', libraryId: 'p', x: 0, y: 0 }));
    shared.addChild(DiagramInstance.of({ id: 'q', libraryId: 'q', x: 800, y: 0 }));
    shared.resolveChildren(
      new MapResolver(
        new Map([
          ['p', Serializer.toJSON(one)],
          ['q', Serializer.toJSON(two)]
        ])
      )
    );
    const l = new CompositeLayoutEngine().layout(shared);
    expect(l.links).toHaveLength(1);
    expect(filterLayout(l, new Set(['p'])).links).toEqual([]);
  });
});

describe('CompositeSvgExporter visible', () => {
  const exporter = new CompositeSvgExporter();

  it('is unchanged without it', () => {
    expect(exporter.export(doc, { visible: null })).toBe(exporter.export(doc));
  });

  it('exports only the visible children, still Office-safe', () => {
    const svg = exporter.export(doc, { visible: new Set(['a', 'b']) });
    expect(svg).toContain('>A<');
    expect(svg).toContain('>B<');
    expect(svg).not.toContain('>C<');
    expect(svg).not.toContain('<style');
    expect(svg).not.toMatch(/\sclass=/);
    expect(svg).not.toContain('var(--');
  });
});

describe('toggleFacetValue / clearFacets', () => {
  it('picks, unpicks and drops an emptied facet', () => {
    const one = toggleFacetValue({}, 'community', 'North');
    expect(one).toEqual({ community: ['North'] });
    expect(toggleFacetValue(one, 'community', 'South')).toEqual({ community: ['North', 'South'] });
    expect(toggleFacetValue(one, 'community', 'North')).toEqual({});
  });

  it('picks or unpicks many values at once, keeping the others', () => {
    const sel = { community: ['North'], status: ['connected'] };
    // "select matching": adds the missing ones once, in order
    expect(pickFacetValues(sel, 'community', ['South', 'North', 'South', 'East'], true)).toEqual({
      community: ['North', 'South', 'East'],
      status: ['connected']
    });
    // "deselect matching" keeps picks the search didn't match
    expect(pickFacetValues({ community: ['North', 'South'] }, 'community', ['South'], false)).toEqual({
      community: ['North']
    });
    // "deselect all" empties the facet, which stops filtering
    expect(pickFacetValues(sel, 'community', ['North', 'South'], false)).toEqual({ status: ['connected'] });
    // nothing to change: the same object
    expect(pickFacetValues(sel, 'community', ['North'], true)).toBe(sel);
    expect(pickFacetValues(sel, 'community', ['South'], false)).toBe(sel);
    expect(pickFacetValues({}, 'community', [], true)).toEqual({});
  });

  it('keeps only the picks of known facets, the same object when all are', () => {
    const sel = { community: ['North'], gone: ['x'] };
    expect(keepKnownFacets(sel, FACETS)).toEqual({ community: ['North'] });
    const known = { community: ['North'] };
    expect(keepKnownFacets(known, FACETS)).toBe(known);
    expect(keepKnownFacets(sel, [])).toEqual({});
  });

  it('clears some facets, or all', () => {
    const sel = { community: ['North'], status: ['connected'] };
    expect(clearFacets(sel, ['status'])).toEqual({ community: ['North'] });
    expect(clearFacets(sel)).toEqual({});
    expect(sel).toEqual({ community: ['North'], status: ['connected'] }); // untouched
  });
});

/** A stand-in child: only `instance.resolved.meta.data` is read by `dataFacets`. */
const child = (id: string, data: unknown) =>
  ({ instance: { id, resolved: { meta: { data } } } }) as unknown as ChildLayout;

describe('dataFacets', () => {
  it('makes a facet of every property, nested ones as dotted paths, values as text', () => {
    const kids = [
      child('a', { region: 'North', kv: 132, live: true, owner: { name: 'Acme', site: { code: 'X1' } } }),
      child('b', { region: 'South', tags: ['red', 'blue', null], owner: { name: 'Beta' } }),
      child('c', undefined)
    ];
    const facets = dataFacets(kids);
    expect(facets.map((f) => f.key)).toEqual([
      'data.region',
      'data.kv',
      'data.live',
      'data.owner.name',
      'data.owner.site.code',
      'data.tags'
    ]);
    expect(facets[3].label).toBe('owner.name');
    const [, kv, live, , , tags] = facetOptions(kids, facets);
    expect(kv.options.map((o) => o.value)).toEqual(['132', FACET_NONE]);
    expect(live.options.map((o) => o.value)).toEqual(['true', FACET_NONE]);
    expect(tags.options).toEqual([
      { value: 'blue', count: 1, selected: false },
      { value: 'red', count: 1, selected: false },
      { value: FACET_NONE, count: 2, selected: false }
    ]);
  });

  it('finds a property only one child has, and counts the rest as none', () => {
    const kids = Array.from({ length: 500 }, (_, i) => child(`k${i}`, i === 377 ? { rare: 'yes' } : { common: 'x' }));
    const facets = dataFacets(kids);
    expect(facets.map((f) => f.key)).toEqual(['data.common', 'data.rare']);
    const [, rare] = facetOptions(kids, facets);
    expect(rare.options).toEqual([
      { value: 'yes', count: 1, selected: false },
      { value: FACET_NONE, count: 499, selected: false }
    ]);
  });

  it('treats null, empty text and empty arrays as none', () => {
    const kids = [child('a', { x: null }), child('b', { x: '' }), child('c', { x: [] }), child('d', { x: 'v' })];
    const [x] = facetOptions(kids, dataFacets(kids));
    expect(x.options).toEqual([
      { value: 'v', count: 1, selected: false },
      { value: FACET_NONE, count: 3, selected: false }
    ]);
  });

  it('leaves out arrays of objects and objects past maxDepth', () => {
    const kids = [child('a', { list: [{ n: 1 }], mixed: ['a', { n: 1 }], deep: { a: { b: { c: 'too deep' } } } })];
    expect(dataFacets(kids).map((f) => f.key)).toEqual([]);
    expect(dataFacets(kids, { maxDepth: 4 }).map((f) => f.key)).toEqual(['data.deep.a.b.c']);
  });

  it('hides a property where every value differs, past hideUniqueAbove', () => {
    const kids = Array.from({ length: 30 }, (_, i) => child(`k${i}`, { id: `ID-${i}`, zone: `Z${i % 3}` }));
    expect(dataFacets(kids).map((f) => f.key)).toEqual(['data.zone']);
    expect(dataFacets(kids, { hideUniqueAbove: Infinity }).map((f) => f.key)).toEqual(['data.id', 'data.zone']);
    // A few unique values are still a useful filter.
    expect(dataFacets(kids.slice(0, 5)).map((f) => f.key)).toEqual(['data.id', 'data.zone']);
  });

  it('takes a custom accessor, prefix and label', () => {
    const kids = [child('a', null)];
    const facets = dataFacets(kids, {
      data: () => ({ owner: 'Acme' }),
      keyPrefix: 'tag:',
      label: (p) => p.toUpperCase()
    });
    expect(facets.map((f) => [f.key, f.label])).toEqual([['tag:owner', 'OWNER']]);
    expect(facets[0].value(kids[0])).toEqual(['Acme']);
  });

  it('reads each data object once, however often it is asked', () => {
    let reads = 0;
    const data = {
      get region() {
        reads++;
        return 'North';
      }
    };
    const kids = [child('a', data)];
    const facets = dataFacets(kids);
    dataFacets(kids);
    facetOptions(kids, facets, { 'data.region': ['North'] });
    visibleChildIds(kids, facets, { 'data.region': ['North'] });
    expect(reads).toBe(1);
  });

  it('works on a real layout, reading meta.data', () => {
    const facets = dataFacets(layout.children);
    expect(facets.map((f) => f.key)).toEqual(['data.community', 'data.status', 'data.groups']);
    expect(ids(visibleChildIds(layout.children, facets, { 'data.groups': ['y'] }))).toEqual(['a', 'c']);
  });
});

describe('facetOptions counts', () => {
  /** The straightforward definition: a child counts for a facet when it passes every OTHER facet. */
  const reference = (kids: readonly ChildLayout[], facets: readonly CompositeFacet[], selection: FilterSelection) =>
    facets.map((f) => {
      const counts = new Map<string, number>();
      for (const k of kids) {
        const others = facets.filter((o) => o.key !== f.key);
        const through = visibleChildIds([k], others, clearFacets(selection, [f.key]))?.size !== 0;
        const raw = f.value(k);
        const list = (typeof raw === 'string' ? [raw] : (raw ?? [])).filter((x) => x !== FACET_NONE);
        for (const v of list.length ? new Set(list) : [FACET_NONE])
          counts.set(v, (counts.get(v) ?? 0) + (through ? 1 : 0));
      }
      for (const v of selection[f.key] ?? []) if (!counts.has(v)) counts.set(v, 0);
      return Object.fromEntries(counts);
    });

  it('match the per-facet definition with many facets and picks', () => {
    // A small deterministic PRNG, so the case is the same every run.
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    const kids = Array.from({ length: 300 }, (_, i) =>
      child(
        `k${i}`,
        Object.fromEntries(
          Array.from({ length: 8 }, (_, p) => [
            `p${p}`,
            rnd(5) === 0 ? null : rnd(3) === 0 ? [`v${rnd(4)}`, `v${rnd(4)}`] : `v${rnd(4)}`
          ])
        )
      )
    );
    const facets = dataFacets(kids);
    expect(facets).toHaveLength(8);
    for (let round = 0; round < 20; round++) {
      let selection: FilterSelection = {};
      for (const f of facets)
        if (rnd(2)) selection = toggleFacetValue(selection, f.key, rnd(5) ? `v${rnd(4)}` : FACET_NONE);
      const got = facetOptions(kids, facets, selection).map((g) =>
        Object.fromEntries(g.options.map((o) => [o.value, o.count]))
      );
      expect(got).toEqual(reference(kids, facets, selection));
    }
  });
});

describe('facets over any item', () => {
  type Item = { id: string; data: Record<string, unknown> };
  const items: Item[] = [
    { id: '1', data: { kind: 'demand', owner: { name: 'A' } } },
    { id: '2', data: { kind: 'line', owner: { name: 'A' } } },
    { id: '3', data: { kind: 'demand', owner: { name: 'B' } } }
  ];
  const facets = dataFacets(items, { data: (i) => i.data, keyPrefix: 'x:' });

  it('discovers, counts and filters plain objects', () => {
    expect(facets.map((f) => f.key)).toEqual(['x:kind', 'x:owner.name']);
    const selection = { 'x:kind': ['demand'] };
    const [kind, owner] = facetOptions(items, facets, selection);
    expect(kind.options.map((o) => [o.value, o.count])).toEqual([
      ['demand', 2],
      ['line', 1]
    ]);
    expect(owner.options.map((o) => [o.value, o.count])).toEqual([
      ['A', 1],
      ['B', 1]
    ]);
    expect(passingItems(items, facets, selection, (i) => i.id)).toEqual(new Set(['1', '3']));
    expect(facetsHiding(items[1], facets, selection)).toEqual(['x:kind']);
  });
});
