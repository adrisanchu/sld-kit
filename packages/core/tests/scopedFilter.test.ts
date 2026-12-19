import { describe, it, expect } from 'vitest';
import type { ExternalDirection, LineVertexJson } from '@sld-kit/schema';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSvgExporter,
  CompositeTower,
  DEFAULT_COMPOSITE_FACETS,
  DiagramInstance,
  MapResolver,
  Serializer,
  applyFilter,
  buildDocument,
  discoverFilterScopes,
  filterVisibility,
  isFilterHiding,
  keepKnownFacets,
  scopeFacetList,
  scopedFacetOptions,
  type CompositeLayout,
  type FilterScopes,
  type FilterSelection
} from '../src';

/**
 * A substation with a bus bar, a `line` bay per peer feeder (owned by `owner`)
 * and a `demand` bay with its hanging load (owned by `Retail`).
 */
const sub = (id: string, kv: number, region: string, feeders: Record<string, ExternalDirection>) => {
  const doc = buildDocument({
    meta: { id, name: id.toUpperCase(), voltageKv: kv },
    busbars: [{ id: `${id}-bb`, label: 'BB', row: 0 }],
    bays: [
      ...Object.entries(feeders).map(([fid, direction], col) => ({
        col,
        positions: [
          {
            id: `${id}-pos-${fid}`,
            type: 'line',
            row: 1,
            data: { owner: 'Grid', rating: { mva: col ? 500 : 250 } },
            feeder: { asset: 'line' as const, label: fid, direction, id: fid, data: { cable: col % 2 === 0 } }
          }
        ]
      })),
      {
        col: Object.keys(feeders).length,
        positions: [
          {
            id: `${id}-pos-load`,
            type: 'demand',
            row: 1,
            data: { owner: 'Retail' },
            feeder: { asset: 'demand' as const, label: `${id} load`, direction: 'down' as const, id: `${id}-load` }
          }
        ]
      }
    ]
  });
  doc.meta.data = { region };
  return doc;
};

const anchor = (instanceId: string, connectionId: string): LineVertexJson => ({
  kind: 'anchor',
  instanceId,
  connectionId
});
const tower = (towerId: string): LineVertexJson => ({ kind: 'tower', towerId });

/**
 * A feeds B over line `ab` (overhead, through tower t1) and C over `ac` (cable,
 * through t2). C and D share the feeder id `cd`: an auto-link, no line.
 */
function grid() {
  const docs = {
    a: sub('a', 400, 'North', { 'a-b': 'right', 'a-c': 'right' }),
    b: sub('b', 220, 'North', { 'b-a': 'left' }),
    c: sub('c', 220, 'South', { 'c-a': 'left', cd: 'right' }),
    d: sub('d', 132, 'South', { cd: 'left' })
  };
  const doc = new CompositeDocument({ id: 'g', name: 'g', boxMode: true, defaultRouting: 'orthogonal' });
  for (const [id, x, y] of [
    ['a', 0, 0],
    ['b', 1200, 0],
    ['c', 1200, 600],
    ['d', 2400, 600]
  ] as const)
    doc.addChild(DiagramInstance.of({ id, libraryId: id, x, y }));
  doc.addTower(new CompositeTower('t1', 'T-1', undefined, undefined, undefined, false, { material: 'steel' }));
  doc.addTower(new CompositeTower('t2', 'T-2', undefined, undefined, undefined, false, { material: 'wood' }));
  doc.addLine(
    new CompositeLine(
      'ab',
      [anchor('a', 'a-b'), tower('t1'), anchor('b', 'b-a')],
      'line',
      undefined,
      { owner: 'Grid' },
      'L-AB'
    )
  );
  doc.addLine(
    new CompositeLine(
      'ac',
      [anchor('a', 'a-c'), tower('t2'), anchor('c', 'c-a')],
      'cable',
      undefined,
      { owner: 'Other' },
      'L-AC'
    )
  );
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

const doc = grid();
const engine = new CompositeLayoutEngine();
const layout = engine.layout(doc);
const scopes = discoverFilterScopes(layout);
const vis = (selection: FilterSelection) => filterVisibility(layout, scopes, selection);
const sorted = <T>(s: Iterable<T> | null | undefined) => (s ? [...s].sort() : s);
const childOf = (l: CompositeLayout, id: string) => l.children.find((c) => c.instance.id === id)!;

describe('discoverFilterScopes', () => {
  it('finds built-ins and data per scope, namespaced', () => {
    const keys = (s: keyof FilterScopes) => scopes[s].map((f) => f.key);
    expect(keys('diagram')).toEqual(['voltage', 'substation', 'data.region']);
    expect(keys('position')).toEqual([
      'position:type',
      'position:state',
      'position:data.owner',
      'position:data.rating.mva'
    ]);
    expect(keys('connection')).toEqual(['connection:data.cable']);
    expect(keys('line')).toEqual(['line:kind', 'line:data.owner']);
    expect(keys('tower')).toEqual(['tower:data.material']);
  });

  it('leaves a scope with no data and no built-ins empty', () => {
    expect(scopes.busbar).toEqual([]);
  });

  it('takes built-ins and exclusions', () => {
    const s = discoverFilterScopes(layout, {
      builtIns: { diagram: [DEFAULT_COMPOSITE_FACETS[0]], position: [] },
      exclude: ['tower']
    });
    expect(s.diagram.map((f) => f.key)).toEqual(['voltage', 'data.region']);
    expect(s.position.map((f) => f.key)).toEqual(['position:data.owner', 'position:data.rating.mva']);
    expect(s.tower).toEqual([]);
  });

  it('lists every key once, so stale picks of any scope are dropped', () => {
    const picks = { 'position:type': ['demand'], 'line:data.gone': ['x'], voltage: ['400 kV'] };
    expect(keepKnownFacets(picks, scopeFacetList(scopes))).toEqual({
      'position:type': ['demand'],
      voltage: ['400 kV']
    });
  });
});

describe('scopedFacetOptions', () => {
  it('counts each scope over its own entities', () => {
    const groups = scopedFacetOptions(layout, scopes, {});
    expect(groups.map((g) => g.scope)).toEqual(['diagram', 'position', 'connection', 'line', 'tower']);
    const position = groups.find((g) => g.scope === 'position')!;
    expect(position.total).toBe(10); // 6 line bays + 4 demand bays
    const type = position.facets.find((f) => f.key === 'position:type')!;
    expect(type.options.map((o) => [o.value, o.count])).toEqual([
      ['demand', 4],
      ['line', 6]
    ]);
  });

  it('only counts entities on the children the diagram facets show', () => {
    const groups = scopedFacetOptions(layout, scopes, { 'data.region': ['North'] });
    const position = groups.find((g) => g.scope === 'position')!;
    expect(position.total).toBe(5); // a: 2 line + load, b: 1 line + load
    const line = groups.find((g) => g.scope === 'line')!;
    expect(line.total).toBe(1); // ab only: ac ends on C (South)
    const tower = groups.find((g) => g.scope === 'tower')!;
    expect(tower.total).toBe(1);
  });

  it('says how many of a scope its picks let through', () => {
    const position = scopedFacetOptions(layout, scopes, { 'position:type': ['demand'] }).find(
      (g) => g.scope === 'position'
    )!;
    expect([position.shown, position.total]).toEqual([4, 10]);
    expect(
      position.facets.find((f) => f.key === 'position:type')!.options.find((o) => o.value === 'demand')!.selected
    ).toBe(true);
  });
});

describe('filterVisibility', () => {
  it('hides nothing while nothing is picked', () => {
    const v = vis({});
    expect(isFilterHiding(v)).toBe(false);
    expect(applyFilter(layout, v)).toBe(layout);
  });

  it('hides the positions that fail and the connections touching them, never the substation', () => {
    const v = vis({ 'position:type': ['line'] });
    expect(v.children).toBeNull();
    // The load bay, its feeder and its wire to the bus bar; nothing else.
    const busWire = (id: string) =>
      doc
        .getChild(id)!
        .resolved!.connectionsOf(`${id}-pos-load`)
        .find((c) => c.id !== `${id}-load`)!.id;
    expect(sorted(v.elements!.get('a'))).toEqual(sorted(['a-load', 'a-pos-load', busWire('a')]));
    expect(sorted(v.elements!.get('d'))).toEqual(sorted(['d-load', 'd-pos-load', busWire('d')]));
    expect(v.lines).toBeNull(); // no line ends on a load
    const shown = applyFilter(layout, v);
    expect(shown.children).toHaveLength(4);
    const a = childOf(shown, 'a');
    expect(a.layout!.geometry.has('a-pos-load')).toBe(false);
    expect(a.layout!.geometry.has('a-load')).toBe(false);
    expect(a.layout!.geometry.has('a-pos-a-b')).toBe(true);
    // Hidden in place: the child keeps its frame, the kept geometry is the same object.
    expect(a.worldBounds).toBe(childOf(layout, 'a').worldBounds);
    expect(a.layout!.geometry.get('a-bb')).toBe(childOf(layout, 'a').layout!.geometry.get('a-bb'));
    // The loads' hanging ties and snap tips go with them.
    expect(shown.hangers.some((h) => h.connectionId.endsWith('-load'))).toBe(false);
    expect(layout.hangers.some((h) => h.connectionId.endsWith('-load'))).toBe(true);
    expect(shown.snapTips.some((t) => t.connectionId.endsWith('-load'))).toBe(false);
  });

  it('cascades down: position → connection → line, auto-link → tower', () => {
    const v = vis({ 'position:type': ['demand'] });
    expect(sorted(v.lines)).toEqual(['ab', 'ac']);
    const shown = applyFilter(layout, v);
    expect(shown.lines).toHaveLength(0);
    expect(layout.links.map((l) => l.connectionId)).toEqual(['cd']);
    expect(shown.links).toHaveLength(0);
    expect(shown.towers).toEqual([]);
    expect(shown.children).toHaveLength(4); // nothing goes up
  });

  it('hides lines by their own facets, and a tower with its last line', () => {
    const shown = applyFilter(layout, vis({ 'line:kind': ['cable'] }));
    expect(shown.lines.map((l) => l.line.id)).toEqual(['ac']);
    expect(shown.towers!.map((t) => t.tower.id)).toEqual(['t2']);
    const byData = applyFilter(layout, vis({ 'line:data.owner': ['Grid'] }));
    expect(byData.lines.map((l) => l.line.id)).toEqual(['ab']);
  });

  it('hides towers by their own facets, keeping their lines', () => {
    const v = vis({ 'tower:data.material': ['wood'] });
    expect(sorted(v.towers)).toEqual(['t1']);
    const shown = applyFilter(layout, v);
    expect(shown.towers!.map((t) => t.tower.id)).toEqual(['t2']);
    expect(shown.lines).toHaveLength(2);
  });

  it('hides connections by their own data', () => {
    const v = vis({ 'connection:data.cable': ['true'] });
    // The first feeder of each substation is `cable: true`; a's second is not.
    expect(v.elements!.get('a')!.has('a-c')).toBe(true);
    expect(v.elements!.get('a')!.has('a-b')).toBe(false);
    expect(v.elements!.get('a')!.has('a-pos-a-b')).toBe(false); // positions never hide by a connection
  });

  it('combines a diagram facet with element facets, ANDed', () => {
    const v = vis({ 'data.region': ['North'], 'position:type': ['line'] });
    expect(sorted(v.children)).toEqual(['a', 'b']);
    expect(sorted(v.elements!.keys())).toEqual(['a', 'b']);
    const shown = applyFilter(layout, v);
    expect(shown.children.map((c) => c.instance.id)).toEqual(['a', 'b']);
    expect(shown.lines.map((l) => l.line.id)).toEqual(['ab']);
    expect(shown.towers!.map((t) => t.tower.id)).toEqual(['t1']);
  });

  it('applies to detail view and opened drawings too', () => {
    const detail = engine.layout(doc, { boxMode: false });
    const shown = applyFilter(
      detail,
      filterVisibility(detail, discoverFilterScopes(detail), { 'position:type': ['line'] })
    );
    expect(childOf(shown, 'b').layout!.geometry.has('b-pos-load')).toBe(false);
    expect(childOf(detail, 'b').layout!.geometry.has('b-pos-load')).toBe(true);
  });
});

describe('CompositeSvgExporter filter', () => {
  const exporter = new CompositeSvgExporter(engine);
  it('exports what the filter shows', () => {
    const all = exporter.export(doc);
    expect(all).toContain('L-AB');
    expect(exporter.export(doc, { filter: vis({}) })).toBe(all);
    const cable = exporter.export(doc, { filter: vis({ 'line:kind': ['cable'] }) });
    expect(cable).not.toContain('L-AB');
    expect(cable).toContain('L-AC');
  });
});
