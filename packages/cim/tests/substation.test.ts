import { describe, expect, it } from 'vitest';
import { COMPOSITE_SCHEMA_VERSION, MapResolver, type CompositeDocumentJson, type SldDocumentJson } from '@sld-kit/core';
import { assignMrids, compositeToCim, toCim } from '../src';
import { diagram, inspect, level220, level400, remote400 } from './fixtures';

const codes = (issues: { code: string; elementId?: string }[]) =>
  issues.map((i) => `${i.code}:${i.elementId ?? ''}`).sort();
const sorted = (ids: string[]) => [...ids].sort();

describe('toCim — one substation, two voltage levels', () => {
  const { graph, issues } = toCim([level400(), level220()]);
  const q = inspect(graph);

  it('shares the substation and gives each level its base voltage', () => {
    expect(graph.ofClass('Substation')).toHaveLength(1);
    expect(graph.ofClass('VoltageLevel').map((v) => v.name)).toEqual(['400 kV', '220 kV']);
    expect(graph.ofClass('BaseVoltage').map((b) => b.attrs['BaseVoltage.nominalVoltage'])).toEqual([400, 220]);
    // Same element ids in both diagrams ("b1") are scoped by document: no clash.
    expect(graph.ofClass('BusbarSection')).toHaveLength(2);
  });

  it('joins the transformer: one PowerTransformer, an end per level, numbered from the highest voltage', () => {
    const [transformer] = graph.ofClass('PowerTransformer');
    const ends = graph.ofClass('PowerTransformerEnd');
    expect(ends.map((e) => [e.attrs['TransformerEnd.endNumber'], e.attrs['PowerTransformerEnd.ratedU']])).toEqual([
      [1, 400],
      [2, 220]
    ]);
    const terminals = q.terminals(transformer);
    expect(terminals.map((t) => t.name)).toEqual(['TR1.T1', 'TR1.T2']);
    // Each end's terminal sits on its own bay's outgoing node.
    const outgoing = (bay: string) => q.node(q.terminals(q.device(bay, 'breaker'))[1]);
    expect(q.node(terminals[0])).toBe(outgoing('t1'));
    expect(q.node(terminals[1])).toBe(outgoing('t2'));
    expect(ends.map((e) => e.refs['TransformerEnd.Terminal'])).toEqual(terminals.map((t) => t.mRID));
  });

  it('only reports the lines still open', () => {
    expect(codes(issues)).toEqual(['CIM020:line-1', 'CIM020:line-2']);
  });
});

describe('toCim — lines between substations', () => {
  it('gives a shared line a terminal in each substation', () => {
    const { graph, issues } = toCim([level400(), remote400()]);
    const q = inspect(graph);
    const [segment] = graph.ofClass('ACLineSegment');
    const [here, there] = q.terminals(segment).map((t) => q.node(t));
    expect(here).toBe(q.node(q.terminals(q.device('l1', 'lineDisconnector'))[1]));
    expect(there).toBe(q.node(q.terminals(q.device('r1', 'lineDisconnector'))[1]));
    expect(graph.ofClass('Substation').map((s) => s.name)).toEqual(['Example', 'Remote']);
    expect(codes(issues)).toEqual(['CIM021:tr-1']);
  });

  it('lets a pinned mRID on either side name the whole line', () => {
    const pinned = '0d2c6f4e-1b3a-4c5d-8e9f-a0b1c2d3e4f5';
    const { graph } = toCim([level400(), remote400('line-1', { cim: { mRID: pinned } })]);
    const [segment] = graph.ofClass('ACLineSegment');
    expect(segment.mRID).toBe(pinned);
    expect(inspect(graph).terminals(segment)).toHaveLength(2);
  });

  it('gives the same objects whatever the diagram order', () => {
    const mrids = (docs: SldDocumentJson[]) =>
      sorted(
        toCim(docs)
          .graph.objects()
          .map((o) => o.mRID)
      );
    expect(mrids([remote400(), level220(), level400()])).toEqual(mrids([level400(), level220(), remote400()]));
  });
});

describe('toCim — three-winding transformers', () => {
  const level = (
    id: string,
    kv: number,
    feeder: Parameters<typeof diagram>[0]['bays'][number]['positions'][number]['feeder']
  ) =>
    diagram({
      meta: { id, name: `${kv} kV`, substation: 'Example', voltageKv: kv },
      busbars: [{ id: 'b1', label: 'B1', row: 1 }],
      bays: [{ col: 0, positions: [{ id: 'p', label: 'P', type: 'transformer', row: 0, feeder }] }]
    });
  const hv = level('hv', 400, {
    id: 'tx3',
    asset: 'transformer3w',
    label: '220 kV',
    branch: { id: 'tx3-t', label: '33 kV' }
  });
  const mv = level('mv', 220, { id: 'tx3', asset: 'transformer', label: '400 kV' });
  const lv = level('lv', 33, { id: 'tx3-t', asset: 'transformer', label: '400 kV' });

  it('joins the branch diagram as the third end', () => {
    const { graph, issues } = toCim([lv, hv, mv]);
    expect(graph.ofClass('PowerTransformer')).toHaveLength(1);
    const ends = graph
      .ofClass('PowerTransformerEnd')
      .map((e) => [e.attrs['TransformerEnd.endNumber'], e.attrs['PowerTransformerEnd.ratedU']])
      .sort();
    expect(ends).toEqual([
      [1, 400],
      [2, 220],
      [3, 33]
    ]);
    expect(issues).toEqual([]);
  });

  it('reports the third winding when its diagram is missing', () => {
    expect(codes(toCim([hv, mv]).issues)).toEqual(['CIM022:tx3']);
  });
});

describe('compositeToCim', () => {
  const composite = (lines: CompositeDocumentJson['lines'], extraChild = false): CompositeDocumentJson => ({
    version: COMPOSITE_SCHEMA_VERSION,
    kind: 'composite',
    meta: { id: 'grid', name: 'Grid', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    children: [
      { id: 'i1', libraryId: 'vl-400', x: 0, y: 0, angleDeg: 0 },
      { id: 'i2', libraryId: 'remote-400', x: 400, y: 0, angleDeg: 0 },
      ...(extraChild ? [{ id: 'i3', libraryId: 'missing', x: 800, y: 0, angleDeg: 0 }] : [])
    ],
    lines
  });
  const resolver = new MapResolver(
    new Map([
      ['vl-400', level400()],
      ['remote-400', remote400('far-end')]
    ])
  );

  it('makes the two feeders a drawn line joins one ACLineSegment', () => {
    const { graph, issues } = compositeToCim(
      composite([
        {
          id: 'ln',
          kind: 'line',
          vertices: [
            { kind: 'anchor', instanceId: 'i1', connectionId: 'line-1' },
            { kind: 'point', x: 200, y: 0 },
            { kind: 'anchor', instanceId: 'i2', connectionId: 'far-end' }
          ]
        }
      ]),
      resolver
    );
    expect(graph.ofClass('ACLineSegment')).toHaveLength(1);
    expect(inspect(graph).terminals(graph.ofClass('ACLineSegment')[0])).toHaveLength(2);
    expect(codes(issues)).toEqual(['CIM021:tr-1']);
  });

  it('keeps unlinked feeders apart and reports children that do not resolve', () => {
    const { graph, issues } = compositeToCim(composite([], true), resolver);
    expect(graph.ofClass('ACLineSegment')).toHaveLength(2);
    expect(codes(issues)).toEqual(['CIM004:i3', 'CIM020:far-end', 'CIM020:line-1', 'CIM021:tr-1']);
  });
});

describe('toCim — duplicates', () => {
  it('skips a diagram exported twice', () => {
    const { graph, issues } = toCim([level400(), level400()]);
    expect(codes(issues)).toContain('CIM002:');
    expect(graph.size).toBe(toCim(level400()).graph.size);
  });

  it('skips a copied diagram whose pinned element mRIDs clash', () => {
    const original = assignMrids(level400());
    const copy = structuredClone(original);
    copy.meta = { ...copy.meta, id: 'copy', data: undefined };
    const { issues } = toCim([original, copy]);
    expect(codes(issues).filter((c) => c.startsWith('CIM003'))).toEqual(['CIM003:b1', 'CIM003:l1', 'CIM003:t1']);
  });
});
