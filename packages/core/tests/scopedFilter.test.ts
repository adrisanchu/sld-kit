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
  filterLayout,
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

describe('lines to a hidden box (box view)', () => {
  const tie = (l: CompositeLayout, instanceId: string, connectionId: string) =>
    l.hangers.find((h) => h.instanceId === instanceId && h.connectionId === connectionId);
  const south = { 'data.region': ['South'] };
  const north = { 'data.region': ['North'] };

  it('the line stays as an arrow with its name, leaving where the line did', () => {
    const shown = applyFilter(layout, vis(south)); // A and B go, C and D stay
    expect(shown.lines).toEqual([]);
    const cut = tie(shown, 'c', 'c-a')!;
    const line = layout.lines.find((l) => l.line.id === 'ac')!;
    expect(cut.points[0]).toEqual(line.points.at(-1));
    expect(cut.arrow!.angle).toBe(180); // toward A, on the left
    expect(cut.label!.text).toBe('L-AC');
    expect([cut.asset, cut.terminus, cut.dashArray]).toEqual(['line', undefined, line.dashArray]);
    expect(line.dashArray).toBeTruthy(); // a cable keeps its dashes
    expect(shown.links.map((l) => l.connectionId)).toEqual(['cd']); // both ends shown
    expect(shown.towers).toEqual([]); // the route is gone, so are its towers
    expect(shown.bounds.x).toBeLessThanOrEqual(cut.label!.at.x - 20);
  });

  it('an auto-link stays as an arrow with its feeder label', () => {
    const shown = filterLayout(layout, new Set(['a', 'b', 'c']));
    expect(shown.links).toEqual([]);
    expect(tie(shown, 'c', 'cd')).toMatchObject({ asset: 'line', label: { text: 'cd' }, arrow: { angle: 0 } });
    expect(shown.lines).toHaveLength(2); // the rest is untouched
    expect(shown.lines[0]).toBe(layout.lines[0]);
  });

  it('a line hidden itself leaves nothing: by its own facet, its position or its connection', () => {
    expect(tie(applyFilter(layout, vis(north)), 'a', 'a-c')).toBeDefined();
    for (const also of [
      { 'line:kind': ['line'] },
      { 'line:data.owner': ['Grid'] },
      { 'position:type': ['demand'] },
      { 'connection:data.cable': ['false'] }
    ] as FilterSelection[]) {
      const hidden = tie(applyFilter(layout, vis({ ...north, ...also })), 'a', 'a-c');
      const connOnly = 'connection:data.cable' in also;
      // a-c is the feeder with `cable: false`, so that pick keeps it.
      expect(!!hidden, JSON.stringify(also)).toBe(connOnly);
    }
    expect(tie(applyFilter(layout, vis({ ...north, 'connection:data.cable': ['true'] })), 'a', 'a-c')).toBeUndefined();
    // The auto-link too, by the position it leaves from.
    const c = { children: new Set(['c']), elements: new Map([['c', new Set(['cd'])]]), lines: null, towers: null };
    expect(tie(applyFilter(layout, c), 'c', 'cd')).toBeUndefined();
    expect(tie(applyFilter(layout, { ...c, elements: null }), 'c', 'cd')).toBeDefined();
  });

  it('moves nothing already on screen, and its label keeps clear of it', () => {
    const shown = filterLayout(layout, new Set(['a']));
    expect(shown.children[0]).toBe(layout.children[0]);
    expect(tie(shown, 'a', 'a-load')).toBe(tie(layout, 'a', 'a-load'));
    const [ab, ac] = [tie(shown, 'a', 'a-b')!, tie(shown, 'a', 'a-c')!];
    expect(ab.label!.at).not.toEqual(ac.label!.at);
  });

  it('a plain line on a transformer feeder leaves the transformer, not a bare arrow', () => {
    const two = new CompositeDocument({ id: 'k', name: 'k', boxMode: true, defaultRouting: 'orthogonal' });
    for (const [id, x] of [
      ['p', 0],
      ['q', 900]
    ] as const) {
      const d = buildDocument({
        meta: { id, name: id },
        busbars: [{ label: 'BB', row: 0 }],
        bays: [
          {
            col: 0,
            positions: [
              {
                type: 'transformer',
                row: 1,
                feeder: { asset: 'transformer', label: 'T1', direction: 'down', id: `${id}-t` }
              }
            ]
          }
        ]
      });
      const child = DiagramInstance.of({ id, libraryId: id, x, y: 0 });
      child.resolved = d;
      child.resolveAttempted = true;
      two.addChild(child);
    }
    two.addLine(
      new CompositeLine('l', [anchor('p', 'p-t'), anchor('q', 'q-t')], 'cable', undefined, undefined, 'L-PQ')
    );
    const cut = tie(filterLayout(engine.layout(two), new Set(['p'])), 'p', 'p-t')!;
    expect([cut.terminus!.key, cut.label!.text, !!cut.dashArray]).toEqual(['external:transformer', 'L-PQ', true]);
  });

  it('its lead grows past a tower rather than leaving the label on it', () => {
    const t = grid();
    // Pinned where the label of `ac` would sit, through both circuits out of A.
    const at = tie(filterLayout(engine.layout(t), new Set(['a', 'b'])), 'a', 'a-c')!.label!.at.x + 3;
    const y = (layout.lines[0].points[0].y + layout.lines[1].points[0].y) / 2;
    t.addTower(CompositeTower.fromJSON({ id: 'pin', name: 'P', x: at, y }));
    for (const id of ['ab', 'ac']) t.removeLine(id);
    t.addLine(new CompositeLine('ab', [anchor('a', 'a-b'), tower('pin'), anchor('b', 'b-a')], 'line'));
    t.addLine(new CompositeLine('ac', [anchor('a', 'a-c'), tower('pin'), anchor('c', 'c-a')], 'line'));
    const shown = filterLayout(engine.layout(t), new Set(['a', 'b']));
    const [p] = shown.towers!;
    const cut = tie(shown, 'a', 'a-c')!;
    const ys = p.bar.map((b) => b.y);
    expect(Math.min(...ys)).toBeLessThan(cut.points[0].y); // the bar spans this circuit
    expect(Math.max(...ys)).toBeGreaterThan(cut.points[0].y);
    expect(cut.stagger).toBeGreaterThan(0);
    expect(cut.label!.at.x).toBeGreaterThan(p.bar[0].x);
  });

  it('gives no tie in detail view or to an opened drawing: they show their own feeders', () => {
    const only = new Set(['c']);
    expect(filterLayout(engine.layout(doc, { boxMode: false }), only).hangers).toEqual([]);
    expect(filterLayout(engine.layout(doc, { expanded: ['c'] }), only).hangers).toEqual([]);
  });

  it('a transformer line keeps its glyph', () => {
    const t = grid();
    t.removeLine('ac');
    t.addLine(new CompositeLine('ac', [anchor('a', 'a-c'), anchor('c', 'c-a')], 'transformer'));
    const cut = tie(filterLayout(engine.layout(t), new Set(['c', 'd'])), 'c', 'c-a')!;
    expect(cut.terminus!.key).toBe('external:transformer');
    expect(cut.arrow).toBeDefined();
    expect(cut.label!.text).toBe('c-a'); // no name of its own: the feeder's
    // An app's own kind has no symbol: a plain arrow.
    t.getLine('ac')!.kind = 'hvdc';
    const custom = tie(filterLayout(new CompositeLayoutEngine().layout(t), new Set(['c', 'd'])), 'c', 'c-a')!;
    expect([custom.asset, custom.terminus]).toEqual(['line', undefined]);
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
    // A filtered-out box leaves the line's name on an arrow, dashed for a cable.
    const south = exporter.export(doc, { filter: vis({ 'data.region': ['South'] }) });
    expect(south).toContain('L-AC');
    expect(south).not.toContain('L-AB');
    expect(south).toContain('stroke-dasharray="6 4"');
  });
});
