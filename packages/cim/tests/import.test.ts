import { describe, expect, it } from 'vitest';
import {
  COMPOSITE_SCHEMA_VERSION,
  MapResolver,
  type CompositeDocumentJson,
  type ConnectionJson,
  type PositionJson,
  type SldDocumentJson
} from '@sld-kit/core';
import { CimGraph, compositeToCim, fromCim, toCim, type CimScalar } from '../src';
import { doubleBar400, level220, level400, remote400, richLevel } from './fixtures';

const timestamp = '2026-01-01T00:00:00Z';
const imported = (docs: SldDocumentJson[]) => fromCim(toCim(docs).graph, { timestamp });

const positions = (doc: SldDocumentJson) => doc.elements.filter((e): e is PositionJson => e.kind === 'position');
const links = (doc: SldDocumentJson) =>
  doc.elements.filter(
    (e): e is ConnectionJson => e.kind === 'connection' && e.from.kind === 'element' && e.to.kind === 'element'
  );
const rows = (doc: SldDocumentJson) =>
  Object.fromEntries(
    doc.elements.filter((e) => e.kind !== 'connection').map((e) => [e.label, 'row' in e ? e.row : -1])
  );

describe('fromCim — placement', () => {
  it('puts a single bar on top and its bays below, one column each, in file order', () => {
    const [doc] = imported([level400()]).documents;
    expect(rows(doc)).toEqual({ B1: 0, L1: 1, T1: 1 });
    expect(positions(doc).map((p) => [p.label, p.col])).toEqual([
      ['L1', 0],
      ['T1', 1]
    ]);
    expect(doc.grid).toEqual({ rows: 2, cols: 2 });
  });

  it('puts two-bar bays and couplers between the bars, one-bar bays outside', () => {
    expect(rows(imported([doubleBar400()]).documents[0])).toEqual({ BB1: 0, BB2: 2, L1: 1, C1: 1, T1: 1 });
    // Reserve R1 on bar A (above), Q1 on both, D1 on bar B (below).
    expect(rows(imported([richLevel()]).documents[0])).toEqual({ A: 1, B: 3, Q1: 2, R1: 0, D1: 4 });
  });

  it('wires each bay only to the bars it connects to', () => {
    const [doc] = imported([richLevel()]).documents;
    const byLabel = new Map(doc.elements.map((e) => [e.id, e.label]));
    expect(
      links(doc)
        .map((c) => [
          byLabel.get(c.from.kind === 'element' ? c.from.id : ''),
          byLabel.get(c.to.kind === 'element' ? c.to.id : '')
        ])
        .sort()
    ).toEqual([
      ['D1', 'B'],
      ['Q1', 'A'],
      ['Q1', 'B'],
      ['R1', 'A']
    ]);
  });

  it('leaves feeder direction, tap and side to the layout', () => {
    const [doc] = imported([level400()]).documents;
    for (const el of doc.elements) {
      if (el.kind !== 'connection' || el.to.kind !== 'external') continue;
      expect(el.to.direction).toBeUndefined();
      expect(el.to.side).toBeUndefined();
      expect(el.from.kind === 'element' && el.from.tap).toBeFalsy();
    }
  });

  it('orders columns by name when asked', () => {
    const graph = toCim(doubleBar400()).graph;
    const [doc] = fromCim(graph, { columns: 'name', timestamp }).documents;
    expect(positions(doc).map((p) => [p.label, p.col])).toEqual([
      ['L1', 1],
      ['C1', 0],
      ['T1', 2]
    ]);
  });

  it('is deterministic', () => {
    expect(imported([doubleBar400()])).toEqual(imported([doubleBar400()]));
  });
});

describe('fromCim — identity and data', () => {
  it('uses the mRIDs as ids and stores nothing that derives', () => {
    const { graph } = toCim(level400());
    const [doc] = fromCim(graph, { timestamp }).documents;
    expect(doc.meta.id).toBe(graph.ofClass('VoltageLevel')[0].mRID);
    expect(doc.meta.data).toBeUndefined();
    const bar = doc.elements.find((e) => e.kind === 'busbar');
    expect(bar?.id).toBe(graph.ofClass('BusbarSection')[0].mRID);
    expect(bar?.data).toBeUndefined();
    // Only the bus switches are pinned: their role names the bar, whose id changed.
    for (const p of positions(doc)) {
      expect(Object.keys((p.data as { cim: { devices: object } }).cim.devices)).toEqual([`busDisconnector:${bar?.id}`]);
    }
  });

  it('names feeders by their equipment, shared across voltage levels', () => {
    const { documents } = imported([level400(), level220()]);
    const feeders = documents.map((d) =>
      d.elements.filter((e): e is ConnectionJson => e.kind === 'connection' && e.to.kind === 'external')
    );
    const transformer = (list: ConnectionJson[]) =>
      list.find((c) => c.to.kind === 'external' && c.to.asset === 'transformer');
    expect(transformer(feeders[0])?.id).toBe(transformer(feeders[1])?.id);
    expect(feeders[0].map((c) => (c.to.kind === 'external' ? c.to.label : ''))).toEqual(['L1 to remote', 'TR1']);
  });

  it('pins ids that are not UUIDs', () => {
    const [doc] = imported([richLevel()]).documents;
    const bar = doc.elements.find((e) => e.label === 'A');
    expect(bar).toMatchObject({ id: 'BAR-A', data: { cim: { mRID: 'BAR-A', attrs: { 'BusbarSection.ipMax': 40 } } } });
    expect(doc.meta.data).toEqual({
      cim: { attrs: { 'VoltageLevel.highVoltageLimit': 123 }, names: [{ type: 'Code', name: 'N-110' }] }
    });
  });

  it('reads the state off the bay breaker', () => {
    const [doc] = imported([level400({ lineState: 'open' })]).documents;
    expect(positions(doc).map((p) => p.state)).toEqual(['open', undefined]);
  });
});

describe('fromCim — composites', () => {
  it('gives each substation a composite of its voltage levels, side by side', () => {
    const { documents, composites } = imported([level400(), level220(), remote400()]);
    expect(composites.map((c) => [c.meta.name, c.children.map((ch) => ch.libraryId)])).toEqual([
      ['Example', [documents[0].meta.id, documents[1].meta.id]],
      ['Remote', [documents[2].meta.id]]
    ]);
    const [a, b] = composites[0].children;
    expect(a).toMatchObject({ x: 0, y: 0, angleDeg: 0 });
    expect(b.x).toBeGreaterThan(0);
    expect(composites[0].lines).toEqual([]);
    expect(composites[0].meta.autoFacing).toBe(true);
  });

  it('adds a whole-grid composite: substations in shelves without a shared drawing', () => {
    for (const graph of [
      toCim([level400(), level220(), remote400()]).graph,
      // One diagram per voltage level: their coordinates don't compare, so they aren't used.
      toCim([level400(), level220(), remote400()], { diagramLayout: true }).graph
    ]) {
      const { documents, grid } = fromCim(graph, { timestamp });
      expect(grid?.meta).toMatchObject({ name: 'Grid', autoFacing: true });
      const at = new Map(grid?.children.map((c) => [c.libraryId, c]));
      const [a, b, c] = documents.map((d) => at.get(d.meta.id));
      expect([a?.y, b?.y]).toEqual([0, 0]);
      expect(b?.x).toBeGreaterThan(a?.x ?? 0);
      expect(c).toMatchObject({ x: 0 });
      expect(c?.y).toBeGreaterThan(0);
    }
  });

  it('arranges voltage levels as one Diagram Layout diagram draws them all', () => {
    const composite: CompositeDocumentJson = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'grid', name: 'Grid', createdAt: timestamp, updatedAt: timestamp },
      // Remote straight below, then the 220 kV level far to the right.
      children: [
        { id: 'i1', libraryId: 'vl-400', x: 0, y: 0, angleDeg: 0 },
        { id: 'i2', libraryId: 'remote-400', x: 0, y: 900, angleDeg: 0 },
        { id: 'i3', libraryId: 'vl-220', x: 1500, y: 0, angleDeg: 0 }
      ],
      lines: []
    };
    const resolver = new MapResolver(
      new Map([
        ['vl-400', level400()],
        ['vl-220', level220()],
        ['remote-400', remote400()]
      ])
    );
    const { graph } = compositeToCim(composite, resolver, { diagramLayout: true });
    const { documents, grid, composites } = fromCim(graph, { timestamp });
    const at = new Map(grid?.children.map((c) => [c.libraryId, c]));
    const [v400, remote, v220] = ['400 kV', '400 kV', '220 kV'].map(
      (_, i) => at.get(documents[i].meta.id) as { x: number; y: number }
    );
    expect(remote.y).toBeGreaterThan(v400.y);
    expect(v220.x).toBeGreaterThan(v400.x);
    expect(Math.abs(remote.x - v400.x)).toBeLessThan(v220.x - v400.x);
    // The substation composites use the same drawing.
    const example = composites.find((c) => c.meta.name === 'Example');
    const [first, second] = example?.children ?? [];
    expect(second.x).toBeGreaterThan(first.x);
  });
});

// ── Files from other tools ──────────────────────────────────────────────────

/** A small graph builder for hand-written CIM. */
function cim() {
  const graph = new CimGraph();
  const add = (
    cls: string,
    mRID: string,
    refs: Record<string, string> = {},
    attrs: Record<string, CimScalar> = {},
    name: string | undefined = mRID
  ) => graph.add({ mRID, cls, identified: true, ...(name !== undefined ? { name } : {}), attrs, enums: {}, refs });
  let seq = 0;
  /** Equipment with terminals on the given nodes. */
  const equipment = (
    cls: string,
    mRID: string,
    container: string,
    nodes: string[],
    attrs: Record<string, CimScalar> = {}
  ) => {
    add(cls, mRID, { 'Equipment.EquipmentContainer': container }, attrs);
    nodes.forEach((node, i) =>
      add(
        'Terminal',
        `${mRID}-T${i + 1}-${++seq}`,
        { 'Terminal.ConductingEquipment': mRID, 'Terminal.ConnectivityNode': node },
        {
          'ACDCTerminal.sequenceNumber': i + 1
        }
      )
    );
  };
  return { graph, add, equipment };
}

/** A 220 kV level as another tool might write it: nodes in the voltage level, no CT, no Switch.retained. */
function foreign() {
  const { graph, add, equipment } = cim();
  add('GeographicalRegion', 'GR');
  add('SubGeographicalRegion', 'SGR', { 'SubGeographicalRegion.Region': 'GR' });
  add('Substation', 'SUB', { 'Substation.Region': 'SGR' });
  add('BaseVoltage', 'BV', {}, { 'BaseVoltage.nominalVoltage': 220 });
  add('VoltageLevel', 'VL', { 'VoltageLevel.Substation': 'SUB', 'VoltageLevel.BaseVoltage': 'BV' });
  for (const n of ['N-BB', 'N1', 'N2'])
    add('ConnectivityNode', n, { 'ConnectivityNode.ConnectivityNodeContainer': 'VL' });
  equipment('BusbarSection', 'BB', 'VL', ['N-BB']);
  add('Bay', 'BAY', { 'Bay.VoltageLevel': 'VL' });
  equipment('Disconnector', 'D1', 'BAY', ['N-BB', 'N1'], { 'Switch.normalOpen': false });
  equipment('Breaker', 'CB', 'BAY', ['N1', 'N2'], { 'Switch.normalOpen': false });
  add('Line', 'LINE');
  equipment('ACLineSegment', 'LN', 'LINE', ['N2']);
  return { graph, add, equipment };
}

const codes = (issues: { code: string }[]) => [...new Set(issues.map((i) => i.code))].sort();

describe('fromCim — files from other tools', () => {
  it('imports what fits and reports the rest, by code', () => {
    const { documents, composites, region, issues } = fromCim(foreign().graph, { timestamp });
    expect(documents).toHaveLength(1);
    expect(composites).toHaveLength(1);
    expect(region).toMatchObject({ name: 'GR', subRegion: 'SGR', mRID: 'GR', subRegionMRID: 'SGR' });
    const [doc] = documents;
    expect(doc.meta).toMatchObject({ id: 'VL', name: 'VL', substation: 'SUB', voltageKv: 220 });
    expect(doc.meta.data).toMatchObject({
      cim: { mRID: 'VL', substation: { mRID: 'SUB' }, baseVoltage: { mRID: 'BV', name: 'BV' } }
    });
    const [bay] = positions(doc);
    // Bus disconnector + breaker: the default template, short of its CT.
    expect(bay).toMatchObject({ id: 'BAY', type: 'default', label: 'BAY' });
    expect(issues).toContainEqual({
      code: 'CIM043',
      documentId: 'VL',
      elementId: 'BAY',
      params: { type: 'default', missing: 'currentTransformer', extra: 0 }
    });
    const feeder = doc.elements.find((e): e is ConnectionJson => e.kind === 'connection' && e.to.kind === 'external');
    expect(feeder).toMatchObject({
      id: 'LN',
      to: { asset: 'line', label: 'LN' },
      data: { cim: { mRID: 'LN', line: { mRID: 'LINE', name: 'LINE' } } }
    });
    // Nodes and terminals get derived mRIDs; Switch.retained is added; the CT is new.
    expect(codes(issues)).toEqual(['CIM041', 'CIM043', 'CIM047']);
    expect(issues.find((i) => i.code === 'CIM041' && i.params?.cls === 'ConnectivityNode')?.params?.count).toBe(3);
    expect(issues.find((i) => i.code === 'CIM047' && i.params?.cls === 'Breaker')?.params?.keys).toBe(
      'Switch.retained'
    );
  });

  it('keeps the identities of containers on re-export', () => {
    const { graph } = foreign();
    const { documents, region } = fromCim(graph, { timestamp });
    const again = toCim(documents, { region }).graph;
    for (const id of ['GR', 'SGR', 'SUB', 'BV', 'VL', 'BB', 'BAY', 'D1', 'CB', 'LINE', 'LN']) {
      expect(again.get(id)?.cls).toBe(graph.get(id)?.cls);
    }
  });

  it('reports a voltage level without a substation, equipment outside bays, extra and unmapped feeders', () => {
    const f = foreign();
    f.add('VoltageLevel', 'VL2');
    f.equipment('Breaker', 'LOOSE', 'VL', ['N-BB']);
    f.equipment('EnergyConsumer', 'LOAD', 'BAY', ['N2']);
    f.equipment('Ground', 'GND', 'SUB', ['N2']);
    const { documents, issues } = fromCim(f.graph, { timestamp });
    expect(documents.map((d) => d.meta.id)).toEqual(['VL', 'VL2']);
    expect(issues).toContainEqual({ code: 'CIM040', documentId: 'VL2', elementId: 'VL2' });
    expect(issues).toContainEqual({ code: 'CIM044', documentId: 'VL', params: { count: 1 } });
    expect(issues).toContainEqual({ code: 'CIM045', documentId: 'VL', elementId: 'BAY', params: { count: 2 } });
    expect(issues).toContainEqual({
      code: 'CIM046',
      documentId: 'VL',
      elementId: 'BAY',
      params: { cls: 'Ground', mRID: 'GND' }
    });
  });

  it('falls back when no template reads the bay', () => {
    const f = foreign();
    const { documents, issues } = fromCim(f.graph, { positionTypes: [], fallbackType: 'line', timestamp });
    expect(positions(documents[0])[0].type).toBe('line');
    expect(issues).toContainEqual({ code: 'CIM042', documentId: 'VL', elementId: 'BAY' });
  });

  it('recognises classes through classFor and assetFor', () => {
    const f = foreign();
    f.equipment('Fan', 'FAN', 'BAY', ['N2']);
    const { documents, issues } = fromCim(f.graph, {
      assetFor: (cls) => (cls === 'Fan' ? 'demand' : undefined),
      timestamp
    });
    expect(issues.find((i) => i.code === 'CIM045')).toBeDefined(); // LN and FAN on one bay
    const feeders = documents[0].elements.filter((e) => e.kind === 'connection' && e.to.kind === 'external');
    expect(feeders).toHaveLength(1);
  });
});

describe('fromCim — bays as other tools write them', () => {
  it('takes in bus disconnectors kept in the voltage level, and reads a bay without instruments by its switches', () => {
    const { graph, add, equipment } = cim();
    add('Substation', 'SUB');
    add('VoltageLevel', 'VL', { 'VoltageLevel.Substation': 'SUB' });
    for (const n of ['N-BB', 'N1', 'N2', 'N3'])
      add('ConnectivityNode', n, { 'ConnectivityNode.ConnectivityNodeContainer': 'VL' });
    equipment('BusbarSection', 'BB', 'VL', ['N-BB']);
    add('Bay', 'BAY', { 'Bay.VoltageLevel': 'VL' });
    equipment('Disconnector', 'D-BUS', 'VL', ['N-BB', 'N1']);
    equipment('Breaker', 'CB', 'BAY', ['N1', 'N2']);
    equipment('Disconnector', 'D-LINE', 'BAY', ['N2', 'N3']);
    add('Line', 'LINE');
    equipment('ACLineSegment', 'LN', 'LINE', ['N3']);
    const { documents, issues } = fromCim(graph, { timestamp });
    expect(positions(documents[0])[0].type).toBe('line');
    expect(issues.find((i) => i.code === 'CIM043')?.params).toEqual({
      type: 'line',
      missing: 'earthingSwitch, currentTransformer, voltageTransformer, surgeArrester',
      extra: 0
    });
    expect(issues.map((i) => i.code)).not.toContain('CIM044');
    expect(issues.map((i) => i.code)).not.toContain('CIM046');
    // The re-export puts it in the bay: reported, not lost.
    const moved = issues.find((i) => i.code === 'CIM047' && i.params?.cls === 'Disconnector');
    expect(String(moved?.params?.keys)).toContain('Equipment.EquipmentContainer');
  });
});
