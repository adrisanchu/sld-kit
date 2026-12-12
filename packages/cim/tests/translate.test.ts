import { describe, expect, it } from 'vitest';
import { assignMrids, toCim, type BayTemplate } from '../src';
import { diagram, inspect, level400 } from './fixtures';

const codes = (issues: { code: string }[]) => issues.map((i) => i.code).sort();

describe('toCim — containers', () => {
  it('creates the substation, voltage level and base voltage', () => {
    const { graph } = toCim(level400());
    const [substation] = graph.ofClass('Substation');
    const [level] = graph.ofClass('VoltageLevel');
    const [base] = graph.ofClass('BaseVoltage');
    expect(substation.name).toBe('Example');
    expect(level.refs['VoltageLevel.Substation']).toBe(substation.mRID);
    expect(level.refs['VoltageLevel.BaseVoltage']).toBe(base.mRID);
    expect(base.attrs['BaseVoltage.nominalVoltage']).toBe(400);
    expect(graph.ofClass('SubGeographicalRegion')).toHaveLength(1);
    expect(substation.refs['Substation.Region']).toBe(graph.ofClass('SubGeographicalRegion')[0].mRID);
  });

  it('reports a diagram without voltage', () => {
    const doc = level400();
    delete doc.meta.voltageKv;
    const { graph, issues } = toCim(doc);
    expect(codes(issues)).toContain('CIM001');
    expect(graph.ofClass('BaseVoltage')).toHaveLength(0);
  });
});

describe('toCim — the line bay', () => {
  const { graph, issues } = toCim(level400());
  const q = inspect(graph);
  const bar = q.element('b1', 'BusbarSection');
  const barNode = q.node(q.terminals(bar)[0])!;
  const busSwitch = q.device('l1', 'busDisconnector:b1');
  const breaker = q.device('l1', 'breaker');
  const lineSwitch = q.device('l1', 'lineDisconnector');

  it('chains bus disconnector → breaker → line disconnector through bay nodes', () => {
    expect([busSwitch.cls, breaker.cls, lineSwitch.cls]).toEqual(['Disconnector', 'Breaker', 'Disconnector']);
    const [b1, b2] = q.terminals(busSwitch);
    const [c1, c2] = q.terminals(breaker);
    const [s1, s2] = q.terminals(lineSwitch);
    expect(q.node(b1)).toBe(barNode);
    expect(q.node(b2)).toBe(q.node(c1));
    expect(q.node(c2)).toBe(q.node(s1));
    expect(q.node(s2)?.name).toBe('L1.N3');
    // The bar's node lives in the voltage level; the bay's nodes in the bay.
    const bay = q.element('l1', 'Bay');
    expect(q.node(s2)?.refs['ConnectivityNode.ConnectivityNodeContainer']).toBe(bay.mRID);
    expect(barNode.refs['ConnectivityNode.ConnectivityNodeContainer']).toBe(graph.ofClass('VoltageLevel')[0].mRID);
    expect(breaker.refs['Equipment.EquipmentContainer']).toBe(bay.mRID);
  });

  it('associates the instrument transformers and the arrester to terminals', () => {
    const ct = q.device('l1', 'currentTransformer');
    const vt = q.device('l1', 'voltageTransformer');
    const arrester = q.device('l1', 'surgeArrester');
    expect(ct.cls).toBe('CurrentTransformer');
    expect(ct.refs['AuxiliaryEquipment.Terminal']).toBe(q.terminals(breaker)[1].mRID);
    expect(vt.refs['AuxiliaryEquipment.Terminal']).toBe(q.terminals(lineSwitch)[1].mRID);
    expect(arrester.refs['AuxiliaryEquipment.Terminal']).toBe(q.terminals(lineSwitch)[1].mRID);
    // Auxiliary equipment has no terminals of its own: it stays out of the topology.
    expect(q.terminals(ct)).toHaveLength(0);
  });

  it('puts a normally open earthing switch and the line on the outgoing node', () => {
    const outgoing = q.node(q.terminals(lineSwitch)[1]);
    const earth = q.device('l1', 'earthingSwitch');
    expect(earth.cls).toBe('GroundDisconnector');
    expect(earth.attrs['Switch.normalOpen']).toBe(true);
    expect(q.terminals(earth).map(q.node)).toEqual([outgoing]);

    const segment = q.element('line-1', 'ACLineSegment');
    expect(q.terminals(segment).map(q.node)).toEqual([outgoing]);
    const line = graph.get(segment.refs['Equipment.EquipmentContainer'])!;
    expect(line.cls).toBe('Line');
    expect(segment.refs['ConductingEquipment.BaseVoltage']).toBe(graph.ofClass('BaseVoltage')[0].mRID);
  });

  it('reports the line and the transformer as open-ended', () => {
    expect(codes(issues)).toEqual(['CIM020', 'CIM021']);
  });
});

describe('toCim — the transformer bay', () => {
  const { graph } = toCim(level400());
  const q = inspect(graph);

  it('places the transformer in the substation with one end at this level', () => {
    const transformer = q.element('tr-1', 'PowerTransformer');
    expect(transformer.refs['Equipment.EquipmentContainer']).toBe(graph.ofClass('Substation')[0].mRID);
    const [end] = graph.ofClass('PowerTransformerEnd');
    expect(end.refs['PowerTransformerEnd.PowerTransformer']).toBe(transformer.mRID);
    expect(end.attrs['PowerTransformerEnd.ratedU']).toBe(400);
    expect(end.refs['TransformerEnd.Terminal']).toBe(q.terminals(transformer)[0].mRID);
    // Bus disconnector → breaker, the transformer on the breaker's outgoing node.
    expect(q.node(q.terminals(transformer)[0])).toBe(q.node(q.terminals(q.device('t1', 'breaker'))[1]));
  });

  it('hangs the arrester on the transformer terminal', () => {
    const arrester = q.device('t1', 'surgeArrester');
    expect(arrester.refs['AuxiliaryEquipment.Terminal']).toBe(
      q.terminals(q.element('tr-1', 'PowerTransformer'))[0].mRID
    );
  });
});

describe('toCim — state, data.cim and hooks', () => {
  it('maps an open position onto its breaker', () => {
    const q = inspect(toCim(level400({ lineState: 'open' })).graph);
    expect(q.device('l1', 'breaker').attrs['Switch.normalOpen']).toBe(true);
    expect(q.device('l1', 'busDisconnector:b1').attrs['Switch.normalOpen']).toBe(false);
  });

  it('applies device overrides, attributes, names and class overrides', () => {
    const { graph } = toCim(
      level400({
        lineData: {
          cim: {
            names: [{ type: 'RDS', name: '=S1.E1.L1' }],
            devices: {
              breaker: {
                mRID: '11111111-2222-4333-8444-555555555555',
                name: 'Q1',
                attrs: { 'Switch.ratedCurrent': 4000 }
              }
            }
          }
        },
        feederData: { cim: { cls: 'SeriesCompensator' } }
      })
    );
    const q = inspect(graph);
    const breaker = q.device('l1', 'breaker');
    expect(breaker.mRID).toBe('11111111-2222-4333-8444-555555555555');
    expect(breaker.name).toBe('Q1');
    expect(breaker.attrs['Switch.ratedCurrent']).toBe(4000);
    expect(graph.ofClass('SeriesCompensator')).toHaveLength(1);

    const [name] = graph.ofClass('Name');
    const [type] = graph.ofClass('NameType');
    expect(name.attrs['Name.name']).toBe('=S1.E1.L1');
    expect(name.refs['Name.IdentifiedObject']).toBe(q.element('l1', 'Bay').mRID);
    expect(name.refs['Name.NameType']).toBe(type.mRID);
    expect([name.identified, type.identified]).toEqual([false, false]);
  });

  it('takes a custom bay template and the names hook', () => {
    const minimal: BayTemplate = { busSwitch: null, chain: [{ role: 'q', cls: 'LoadBreakSwitch' }] };
    const { graph } = toCim(level400(), {
      bayTemplate: (pos) => (pos.type === 'line' ? minimal : undefined),
      names: ({ object }) => (object.cls === 'LoadBreakSwitch' ? [{ type: 'Tag', name: 'X' }] : undefined)
    });
    const q = inspect(graph);
    const sw = q.device('l1', 'q');
    expect(sw.cls).toBe('LoadBreakSwitch');
    // No bus switch: the device starts on the bar's own node.
    expect(q.node(q.terminals(sw)[0])).toBe(q.node(q.terminals(q.element('b1', 'BusbarSection'))[0]));
    expect(graph.ofClass('Name').map((n) => n.attrs['Name.name'])).toEqual(['X']);
    // The transformer bay kept its default template.
    expect(q.device('t1', 'breaker').cls).toBe('Breaker');
  });
});

describe('toCim — bus configurations', () => {
  it('gives a double-busbar bay one bus disconnector per bar, meeting at the first node', () => {
    const doc = diagram({
      meta: { id: 'vl', name: '220 kV', voltageKv: 220 },
      busbars: [
        { id: 'b1', label: 'B1', row: 1 },
        { id: 'b2', label: 'B2', row: 2 }
      ],
      bays: [{ col: 0, positions: [{ id: 'p', label: 'P', type: 'demand', row: 0, bars: ['b1', 'b2'] }] }]
    });
    const q = inspect(toCim(doc).graph);
    const s1 = q.device('p', 'busDisconnector:b1');
    const s2 = q.device('p', 'busDisconnector:b2');
    expect(q.node(q.terminals(s1)[1])).toBe(q.node(q.terminals(s2)[1]));
    expect(q.node(q.terminals(s1)[0])).not.toBe(q.node(q.terminals(s2)[0]));
  });

  it('joins two bars through a coupler', () => {
    const doc = diagram({
      meta: { id: 'vl', name: '220 kV', voltageKv: 220 },
      busbars: [
        { id: 'b1', label: 'B1', row: 1 },
        { id: 'b2', label: 'B2', row: 2 }
      ],
      bays: [{ col: 0, positions: [{ id: 'c', label: 'C', type: 'coupler', row: 0, bars: ['b1', 'b2'] }] }]
    });
    const { graph, issues } = toCim(doc);
    const q = inspect(graph);
    const breaker = q.device('c', 'breaker');
    const barNode = (id: string) => q.node(q.terminals(q.element(id, 'BusbarSection'))[0]);
    expect(q.node(q.terminals(q.device('c', 'busDisconnector:b1'))[0])).toBe(barNode('b1'));
    expect(q.node(q.terminals(q.device('c', 'busDisconnector:b2'))[0])).toBe(barNode('b2'));
    expect(q.node(q.terminals(q.device('c', 'busDisconnector:b2'))[1])).toBe(q.node(q.terminals(breaker)[1]));
    expect(issues).toEqual([]);
  });

  it('reports what the first version does not translate', () => {
    const doc = diagram({
      meta: { id: 'vl', name: '220 kV', voltageKv: 220 },
      busbars: [{ id: 'b1', label: 'B1', row: 2 }],
      bays: [
        {
          col: 0,
          positions: [
            { id: 'top', label: 'A', type: 'line', row: 0 },
            { id: 'mid', label: 'B', type: 'line', row: 1 }
          ]
        },
        { col: 1, positions: [{ id: 'c', label: 'C', type: 'coupler', row: 0 }] }
      ]
    });
    const { issues } = toCim(doc);
    expect(issues.find((i) => i.code === 'CIM011')).toBeDefined(); // A ↔ B stacked
    expect(issues.filter((i) => i.code === 'CIM010').map((i) => i.elementId)).toEqual(['top']);
    expect(issues.find((i) => i.code === 'CIM012')?.params).toEqual({ bars: 1 });
  });
});

describe('identity', () => {
  it('gives identical graphs on every export', () => {
    const doc = level400();
    expect(JSON.stringify(toCim(doc).graph.objects())).toBe(JSON.stringify(toCim(doc).graph.objects()));
  });

  it('keeps every mRID through a re-minted document id once assignMrids pinned them', () => {
    const mrids = (doc: ReturnType<typeof level400>) =>
      toCim(doc)
        .graph.objects()
        .map((o) => o.mRID);
    const doc = level400();
    const before = mrids(doc);
    // An import gives the document a fresh id. The fixture's element ids are
    // not UUIDs, so their mRIDs are derived with the document id and move…
    const reimported = { ...structuredClone(doc), meta: { ...doc.meta, id: 'fresh-id' } };
    expect(mrids(reimported)).not.toEqual(before);
    // …unless they were pinned first.
    const stamped = assignMrids(doc);
    expect(mrids(stamped)).toEqual(before);
    expect(mrids({ ...stamped, meta: { ...stamped.meta, id: 'fresh-id' } })).toEqual(before);
    // assignMrids returns a copy.
    expect(doc.elements.every((e) => e.data === undefined)).toBe(true);
  });

  it('uses UUID element ids as mRIDs and derives the rest', () => {
    const { graph } = toCim(level400());
    expect(graph.objects().every((o) => /^[0-9a-f-]{36}$/.test(o.mRID))).toBe(true);
  });
});
