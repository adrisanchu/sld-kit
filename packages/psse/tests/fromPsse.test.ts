import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toCim } from '@sld-kit/cim';
import {
  CompositeLayoutEngine,
  CompositeSerializer,
  findOverlaps,
  MapResolver,
  Serializer,
  type ConnectionJson,
  type ExternalEndpoint,
  type PositionJson,
  type SldDocumentJson
} from '@sld-kit/core';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  emptyCase,
  fromPsse,
  psseData,
  type FromPsseOptions,
  type PsseBarData,
  type PsseBranch,
  type PsseBranchData,
  type PsseBus,
  type PsseCase,
  type PsseDiagramData,
  type PsseEquipmentData,
  type PsseImport,
  type PsseTransformer,
  type PsseTransformerData
} from '../src/index';
import { readRaw } from '../src/read/raw';
import { danglingEnds, externalIds, recordsIn, recordsOf } from './conserved';

const timestamp = '2029-01-01T00:00:00.000Z';

// ── Small cases ──────────────────────────────────────────────────────────────

const bus = (number: number, name: string, baseKv: number, more: Partial<PsseBus> = {}): PsseBus => ({
  number,
  name,
  baseKv,
  ...more
});
const line = (from: number, to: number, more: Partial<PsseBranch> = {}): PsseBranch => ({
  from,
  to,
  circuit: '1',
  inService: true,
  x: 0.01,
  ratings: [],
  ...more
});
const coupler = (from: number, to: number, more: Partial<PsseBranch> = {}) => line(from, to, { x: 0.0001, ...more });
const trafo = (buses: number[], more: Partial<PsseTransformer> = {}): PsseTransformer => ({
  windings: buses.map((number) => ({ bus: number, inService: true, ratings: [] })),
  circuit: '1',
  x: 0.02,
  ...more
});
const caseOf = (parts: Partial<PsseCase>): PsseCase => ({ ...emptyCase('raw', 35), ...parts });
const convert = (parts: Partial<PsseCase>, options: FromPsseOptions = {}) =>
  fromPsse(caseOf(parts), { timestamp, ...options });

const names = (r: PsseImport) => r.documents.map((d) => d.meta.name);
const positions = (doc: SldDocumentJson) => doc.elements.filter((e): e is PositionJson => e.kind === 'position');
const bars = (doc: SldDocumentJson) => doc.elements.filter((e) => e.kind === 'busbar');
const feeders = (doc: SldDocumentJson) =>
  doc.elements
    .filter((e): e is ConnectionJson & { to: ExternalEndpoint } => e.kind === 'connection' && e.to.kind === 'external')
    .map(({ id, to }) => ({ id, asset: to.asset, label: to.label, ...(to.branch ? { branch: to.branch } : {}) }));
/** The bars a position is wired to. */
const wired = (doc: SldDocumentJson, id: string) =>
  doc.elements.flatMap((e) =>
    e.kind === 'connection' && e.from.kind === 'element' && e.from.id === id && e.to.kind === 'element' ? [e.to.id] : []
  );
const lines = (r: PsseImport) =>
  (r.grid.lines ?? []).map((l) => ({
    id: l.id,
    kind: l.kind ?? 'line',
    ends: l.vertices.map((v) => (v.kind === 'anchor' ? v.instanceId : v.kind))
  }));

describe('voltage levels', () => {
  it('gives each bus a diagram, and joins them with their lines', () => {
    const r = convert({
      buses: [bus(1, 'ASH 220', 220), bus(2, 'BEECH 220', 220)],
      branches: [line(2, 1, { name: 'ASH-BEECH', ratings: [900] })]
    });
    expect(names(r)).toEqual(['ASH 220 kV', 'BEECH 220 kV']);
    expect(r.documents[0].meta).toMatchObject({
      id: 'psse/1',
      substation: 'ASH',
      voltageKv: 220,
      createdAt: timestamp
    });
    expect(bars(r.documents[0])).toMatchObject([{ id: 'bar/1', label: '1' }]);
    // The two ends share the branch's id, whichever way round the case lists it.
    expect(feeders(r.documents[0])).toEqual([{ id: 'br/1-2-1', asset: 'line', label: 'BEECH' }]);
    expect(feeders(r.documents[1])).toEqual([{ id: 'br/1-2-1', asset: 'line', label: 'ASH' }]);
    expect(lines(r)).toEqual([{ id: 'br/1-2-1', kind: 'line', ends: ['psse/2', 'psse/1'] }]);
    expect(r.grid.lines?.[0].name).toBe('ASH-BEECH');
    expect(r.issues).toEqual([]);
  });

  it('draws buses joined by a coupler as two bars of one diagram', () => {
    const r = convert({
      buses: [bus(1, 'ASH 220', 220), bus(2, 'ASH 220', 220), bus(3, 'BEECH 220', 220)],
      branches: [coupler(1, 2, { circuit: 'C1' }), line(1, 3), line(2, 3)]
    });
    expect(names(r)).toEqual(['ASH 220 kV', 'BEECH 220 kV']);
    const [ash] = r.documents;
    expect(bars(ash).map((b) => b.id)).toEqual(['bar/1', 'bar/2']);
    const [tie] = positions(ash).filter((p) => p.type === 'coupler');
    expect(tie).toMatchObject({ label: 'C1' });
    expect(tie.state).toBeUndefined();
    expect(wired(ash, tie.id)).toEqual(['bar/1', 'bar/2']);
    // Each line is wired to the bar of its own bus only.
    expect(wired(ash, 'bay/br/1-3-1')).toEqual(['bar/1']);
    expect(wired(ash, 'bay/br/2-3-1')).toEqual(['bar/2']);
    expect(lines(r)).toHaveLength(2);
  });

  it('keeps an open coupler, open', () => {
    const r = convert({
      buses: [bus(1, 'ASH 220', 220), bus(2, 'ASH 220', 220)],
      branches: [coupler(1, 2, { inService: false })]
    });
    expect(r.documents).toHaveLength(1);
    expect(positions(r.documents[0])[0].state).toBe('open');
  });

  it('keeps apart low-impedance lines between different names, and says so', () => {
    const parts = {
      buses: [bus(1, 'ASH 220', 220), bus(2, 'BEECH 220', 220)],
      branches: [coupler(1, 2)]
    };
    const r = convert(parts);
    expect(r.documents).toHaveLength(2);
    expect(lines(r)).toHaveLength(1);
    expect(r.issues).toEqual([{ code: 'PSSE020', params: { count: 1 } }]);
    // Unless the consumer knows better.
    const joined = convert(parts, { sameLevel: () => true });
    expect(joined.documents).toHaveLength(1);
    expect(joined.issues).toEqual([]);
  });

  it('does not take impedance alone, name alone, or another voltage for a coupler', () => {
    const same = [bus(1, 'ASH 220', 220), bus(2, 'ASH 220', 220)];
    expect(convert({ buses: same, branches: [line(1, 2)] }).documents).toHaveLength(2);
    expect(convert({ buses: same }).documents).toHaveLength(2);
    const levels = [bus(1, 'ASH', 220), bus(2, 'ASH', 225)];
    expect(convert({ buses: levels, branches: [coupler(1, 2)] }).documents).toHaveLength(2);
    // The case says what counts as zero impedance.
    expect(convert({ buses: same, branches: [line(1, 2)], zeroImpedance: 0.01 }).documents).toHaveLength(1);
  });

  it('joins buses across a switching device, whatever their names', () => {
    const r = convert({
      buses: [bus(1, 'ASH 220', 220), bus(2, 'ASH B', 220)],
      switchingDevices: [{ from: 1, to: 2, circuit: '1', name: 'CB1', closed: false }]
    });
    expect(r.documents).toHaveLength(1);
    expect(positions(r.documents[0])).toMatchObject([{ id: 'bay/sw/1-2-1', type: 'coupler', state: 'open' }]);
    const apart = convert(
      {
        buses: [bus(1, 'ASH 220', 220), bus(2, 'ASH B', 220)],
        switchingDevices: [{ from: 1, to: 2, circuit: '1', closed: true }]
      },
      { sameLevel: () => false }
    );
    expect(lines(apart)).toEqual([{ id: 'sw/1-2-1', kind: 'line', ends: ['psse/1', 'psse/2'] }]);
  });

  it('keeps what joins two bars of one level inside its diagram', () => {
    const buses = [bus(1, 'ASH', 220), bus(2, 'ASH', 220), bus(3, 'ASH', 220)];
    const r = convert({
      buses,
      branches: [coupler(1, 2), coupler(2, 3), line(1, 3, { circuit: 'R' })],
      transformers: [trafo([1, 2], { circuit: 'PS' })]
    });
    expect(r.documents).toHaveLength(1);
    expect(r.grid.lines ?? []).toEqual([]);
    expect(positions(r.documents[0]).map((p) => [p.label, p.type])).toEqual([
      ['1', 'coupler'],
      ['1', 'coupler'],
      ['R', 'coupler'],
      ['PS', 'transformer']
    ]);
  });

  it('draws coupled bars next to each other', () => {
    const r = convert({
      buses: [1, 2, 3, 4].map((n) => bus(n, 'ASH', 220)),
      branches: [coupler(1, 3), coupler(3, 2), coupler(2, 4)]
    });
    expect(bars(r.documents[0]).map((b) => b.label)).toEqual(['1', '3', '2', '4']);
  });
});

describe('transformers', () => {
  const levels = [bus(1, 'ASH 400', 400), bus(2, 'ASH 220', 220), bus(3, 'ASH 33', 33)];
  /** Lines to elsewhere, so no bus is a leaf. */
  const around = {
    buses: [...levels, bus(8, 'OAK 400', 400), bus(9, 'OAK 220', 220), bus(7, 'OAK 33', 33)],
    branches: [line(1, 8), line(2, 9), line(3, 7)]
  };
  const find = (r: PsseImport, id: string) => r.documents.find((d) => d.meta.id === id) as SldDocumentJson;

  it('joins two levels of a substation', () => {
    const r = convert({ ...around, transformers: [trafo([2, 1], { name: 'AT1' })] });
    expect(find(r, 'psse/1').meta.substation).toBe('ASH');
    expect(find(r, 'psse/2').meta.substation).toBe('ASH');
    // From here, the other level is its voltage.
    expect(feeders(find(r, 'psse/1'))).toContainEqual({ id: 'tr/1-2-1', asset: 'transformer', label: '220 kV' });
    expect(feeders(find(r, 'psse/2'))).toContainEqual({ id: 'tr/1-2-1', asset: 'transformer', label: '400 kV' });
    // Drawn from the highest voltage.
    expect(lines(r)).toContainEqual({ id: 'tr/1-2-1', kind: 'transformer', ends: ['psse/1', 'psse/2'] });
  });

  /** What a three-winding transformer looks like from each end, however the case models it. */
  const checkThree = (r: PsseImport, id: string) => {
    expect(feeders(find(r, 'psse/1'))).toContainEqual({
      id,
      asset: 'transformer3w',
      label: '220 kV',
      branch: { id: `${id}/3`, label: '33 kV' }
    });
    expect(feeders(find(r, 'psse/2'))).toContainEqual({ id, asset: 'transformer', label: '400 kV' });
    expect(feeders(find(r, 'psse/3'))).toContainEqual({ id: `${id}/3`, asset: 'transformer', label: '400 kV' });
    expect(lines(r).filter((l) => l.kind === 'transformer3w')).toEqual([
      { id, kind: 'transformer3w', ends: ['psse/1', 'psse/2'] },
      { id: `${id}/3`, kind: 'transformer3w', ends: ['psse/1', 'psse/3'] }
    ]);
    expect(danglingEnds(r.documents, r.grid)).toBe(0);
  };

  it('draws three windings, with a winding out as an open bay', () => {
    const three = trafo([1, 2, 3]);
    three.windings[2].inService = false;
    const r = convert({ ...around, transformers: [three] });
    checkThree(r, 'tr/1-2-3-1');
    const state = (doc: string) => positions(find(r, doc)).find((p) => p.type === 'transformer')?.state ?? 'closed';
    expect([state('psse/1'), state('psse/2'), state('psse/3')]).toEqual(['closed', 'closed', 'open']);
  });

  it('makes one transformer of those around a star bus', () => {
    const star = bus(50, 'ASH_1', 1);
    const legs = [trafo([1, 50]), trafo([2, 50]), trafo([3, 50])];
    const three = convert({ ...around, buses: [...around.buses, star], transformers: legs });
    checkThree(three, 'star/50');
    expect(psseData<PsseTransformerData>(three.grid.lines?.find((l) => l.id === 'star/50') ?? {})).toMatchObject({
      star: { number: 50 },
      legs: [{ windings: [{ bus: 1 }, { bus: 50 }] }, {}, {}]
    });

    const two = convert({ ...around, buses: [...around.buses, star], transformers: legs.slice(0, 2) });
    expect(lines(two)).toContainEqual({ id: 'star/50', kind: 'transformer', ends: ['psse/1', 'psse/2'] });
    expect(two.documents).toHaveLength(6);
  });

  it('takes a 1 kV bus with something on it for a real one', () => {
    const r = convert({
      ...around,
      buses: [...around.buses, bus(50, 'ASH_1', 1)],
      transformers: [trafo([1, 50]), trafo([2, 50])],
      loads: [{ bus: 50, id: '1', inService: true, p: 1 }]
    });
    expect(r.documents.map((d) => d.meta.id)).toContain('psse/50');
  });

  it('leaves out, and reports, one with two windings on one level', () => {
    const r = convert({
      buses: [bus(1, 'ASH', 220), bus(2, 'ASH', 220), bus(3, 'ASH', 33)],
      branches: [coupler(1, 2)],
      transformers: [trafo([1, 2, 3])]
    });
    expect(r.issues).toContainEqual({ code: 'PSSE022', params: { count: 1 } });
    expect(r.grid.lines ?? []).toEqual([]);
  });
});

describe('equipment', () => {
  const buses = [bus(1, 'ASH 220', 220), bus(2, 'BEECH 220', 220)];
  const base = { buses, branches: [line(1, 2)] };
  const gen = { bus: 1, id: '1', inService: true };

  it('gives each kind on a bus one bay, with its records and what they add up to', () => {
    const [ash] = convert({
      ...base,
      loads: [
        { bus: 1, id: '1', inService: true, p: 20.25, q: 3 },
        { bus: 1, id: 'D2', inService: true, p: 10 },
        { bus: 1, id: 'D3', inService: false, p: 99 }
      ],
      generators: [{ ...gen, p: 50 }],
      switchedShunts: [{ bus: 1, id: '1', inService: true, b: -45 }]
    }).documents;
    const bay = (id: string) => positions(ash).find((p) => p.id === id);
    expect(bay('bay/load/1')).toMatchObject({ type: 'demand', label: '3×' });
    expect(bay('bay/gen/1')).toMatchObject({ type: 'machine', label: '1' });
    expect(bay('bay/shunt/1')).toMatchObject({ type: 'reactor', label: '1' });
    expect(feeders(ash).slice(1)).toEqual([
      { id: 'gen/1', asset: 'machine', label: '50 MW' },
      { id: 'load/1', asset: 'demand', label: '30.3 MW' },
      { id: 'shunt/1', asset: 'reactor', label: '-45 Mvar' }
    ]);
    const data = psseData<PsseEquipmentData>(bay('bay/load/1') ?? {});
    expect(data?.p).toBe(30.25);
    expect(data?.loads).toHaveLength(3);
  });

  it('opens the bay of what is out of service', () => {
    const [ash] = convert({
      ...base,
      branches: [line(1, 2, { inService: false })],
      loads: [{ bus: 1, id: '1', inService: false, p: 5 }],
      generators: [gen, { ...gen, id: '2', inService: false }]
    }).documents;
    const state = Object.fromEntries(positions(ash).map((p) => [p.id, p.state ?? 'closed']));
    expect(state).toEqual({ 'bay/br/1-2-1': 'open', 'bay/load/1': 'open', 'bay/gen/1': 'closed' });
  });

  it('takes wind machines for renewables, and lets the consumer decide', () => {
    const assets = (parts: Partial<PsseCase>, options?: FromPsseOptions) =>
      feeders(convert({ ...base, ...parts }, options).documents[0]).map((f) => f.asset);
    const wind = { ...gen, windMode: 1 };
    expect(assets({ generators: [wind] })).toContain('renewable');
    expect(assets({ generators: [wind, { ...gen, id: '2' }] })).toContain('machine');
    const solar: FromPsseOptions = {
      assetFor: ({ generators }) => (generators.some((g) => g.id.startsWith('PV')) ? 'renewable' : undefined)
    };
    expect(assets({ generators: [{ ...gen, id: 'PV' }] }, solar)).toContain('renewable');
    expect(assets({ generators: [gen] }, solar)).toContain('machine');
  });
});

describe('leaf buses', () => {
  const parts: Partial<PsseCase> = {
    buses: [bus(1, 'ASH 220', 220), bus(2, 'BEECH 220', 220), bus(10, 'ASH G1', 20)],
    branches: [line(1, 2)],
    transformers: [trafo([1, 10])],
    generators: [{ bus: 10, id: '1', inService: true, p: 80 }]
  };

  it('become a bay of the bus that feeds them', () => {
    const r = convert(parts);
    expect(names(r)).toEqual(['ASH 220 kV', 'BEECH 220 kV']);
    const [ash] = r.documents;
    expect(feeders(ash)).toContainEqual({ id: 'bus/10', asset: 'machine', label: 'ASH G1' });
    expect(psseData<PsseEquipmentData>(positions(ash).find((p) => p.id === 'bay/bus/10') ?? {})).toMatchObject({
      p: 80,
      bus: { number: 10, baseKv: 20 },
      transformers: [{ circuit: '1' }],
      generators: [{ id: '1' }]
    });
  });

  it('are drawn on their own when asked', () => {
    const r = convert(parts, { foldLeaves: false });
    expect(names(r)).toEqual(['ASH 220 kV', 'BEECH 220 kV', 'ASH G1 20 kV']);
    expect(lines(r)).toContainEqual({ id: 'tr/1-10-1', kind: 'transformer', ends: ['psse/1', 'psse/10'] });
  });

  it('are wired to every bar they hang from, and open when no transformer is in', () => {
    const buses = [bus(1, 'ASH', 220), bus(2, 'ASH', 220), bus(10, 'ASH D', 20)];
    const out = trafo([2, 10], { circuit: '2' });
    const fold = (transformers: PsseTransformer[]) => {
      const [ash] = convert({ buses, branches: [coupler(1, 2)], transformers }).documents;
      const bay = positions(ash).find((p) => p.id === 'bay/bus/10') as PositionJson;
      return { bay, bars: wired(ash, bay.id) };
    };
    const both = fold([trafo([1, 10]), out]);
    expect(both.bars).toEqual(['bar/1', 'bar/2']);
    expect(both.bay).toMatchObject({ label: '2×', type: 'transformer' }); // nothing hangs from it
    out.windings[0].inService = false;
    expect(fold([out]).bay.state).toBe('open');
  });

  it('stay when they have a line, two parents, or a higher voltage', () => {
    const count = (more: Partial<PsseCase>) => convert({ ...parts, ...more }).documents.length;
    const extra = bus(11, 'CEDAR 20', 20);
    expect(count({ buses: [...(parts.buses ?? []), extra], branches: [line(1, 2), line(10, 11)] })).toBe(4);
    expect(count({ transformers: [trafo([1, 10]), trafo([2, 10])] })).toBe(3);
    // The 400 kV end of a line-less transformer is not a leaf of the 220 kV one.
    expect(count({ buses: [bus(1, 'ASH', 220), bus(2, 'BEECH', 220), bus(10, 'ASH', 400)] })).toBe(3);
  });
});

describe('names', () => {
  const nameOf = (name: string, kv: number) => convert({ buses: [bus(1, name, kv)] }).documents[0].meta.substation;

  it.each([
    ['ALDER 400', 400, 'ALDER'],
    ['ALDER_400', 400, 'ALDER'],
    ['ALDER400', 400, 'ALDER'],
    ['ALDER 13.8', 13.8, 'ALDER'],
    ['ALDER 400', 220, 'ALDER 400'],
    ['ALDER G1', 20, 'ALDER G1'],
    ['LOTUS/2 66', 66, 'LOTUS/2'],
    ['BUS1220', 220, 'BUS1220'],
    ['220', 220, '220'],
    // Cut at 12 characters.
    ['KINGFISHER_2', 220, 'KINGFISHER'],
    ['KINGFISHER22', 220, 'KINGFISHER22'],
    ['KINGFISHERS_', 220, 'KINGFISHERS'],
    ['KINGFISHER 3', 220, 'KINGFISHER 3'],
    // Short enough not to be cut: the 2 is part of the name.
    ['FEEDER 2', 220, 'FEEDER 2']
  ])('reads %s at %d kV as %s', (name, kv, expected) => {
    expect(nameOf(name, kv)).toBe(expected);
  });

  it('tells apart diagrams and substations that share a name', () => {
    const r = convert({
      buses: [bus(1, 'ASH', 220), bus(2, 'ASH', 220), bus(3, 'BEECH', 220), bus(4, 'ASH', 66), bus(5, 'BEECH', 66)],
      // 2 and 4 are one substation; 1 only shares its name.
      branches: [line(1, 3), line(4, 5)],
      transformers: [trafo([2, 4])]
    });
    expect(r.documents.map((d) => [d.meta.name, d.meta.substation])).toEqual([
      ['ASH 220 kV (1)', 'ASH'],
      ['ASH 220 kV (2)', 'ASH (2)'],
      ['BEECH 220 kV', 'BEECH'],
      ['ASH 66 kV', 'ASH (2)'],
      ['BEECH 66 kV', 'BEECH (5)']
    ]);
  });

  it('tells parallel circuits apart', () => {
    const [ash] = convert({
      buses: [bus(1, 'ASH', 220), bus(2, 'BEECH', 220), bus(3, 'CEDAR', 220)],
      branches: [line(1, 2), line(1, 2, { circuit: '2' }), line(1, 3)]
    }).documents;
    expect(feeders(ash).map((f) => f.label)).toEqual(['BEECH 1', 'BEECH 2', 'CEDAR']);
  });

  it('keeps ids unique when a case repeats a branch', () => {
    const r = convert({
      buses: [bus(1, 'ASH', 220), bus(2, 'BEECH', 220)],
      branches: [line(1, 2), line(2, 1)]
    });
    expect(lines(r).map((l) => l.id)).toEqual(['br/1-2-1', 'br/1-2-1#2']);
    expect(danglingEnds(r.documents, r.grid)).toBe(0);
  });

  it('names a bus without a name by its voltage', () => {
    expect(names(convert({ buses: [bus(7, '', 220)] }))).toEqual(['220 kV']);
  });
});

describe('data', () => {
  it('keeps what the case says on each thing', () => {
    const branch = line(1, 2, { name: 'L1', r: 0.001, x: 0.01, b: 0.2, ratings: [900, 1000], length: 12 });
    const r = convert({
      buses: [bus(1, 'ASH', 220, { area: 1, zone: 10, owner: 1, vm: 1.02 }), bus(2, 'BEECH', 220, { area: 2 })],
      branches: [branch],
      areas: [{ number: 1, name: 'NORTH' }],
      zones: [{ number: 10, name: 'COAST' }]
    });
    const [ash, beech] = r.documents;
    expect(psseData<PsseDiagramData>(ash.meta)).toEqual({ area: 'NORTH', zone: 'COAST' });
    // An area without a name is its number.
    expect(psseData<PsseDiagramData>(beech.meta)).toEqual({ area: '2' });
    expect(psseData<PsseBarData>(bars(ash)[0])).toMatchObject({ number: 1, name: 'ASH', vm: 1.02 });
    expect(psseData<PsseBranchData>(r.grid.lines?.[0] ?? {})).toEqual(branch);
    expect(psseData<PsseBranchData>(positions(ash)[0])).toEqual(branch);
    expect(psseData({})).toBeUndefined();
    expect(psseData({ data: { cim: {} } })).toBeUndefined();
  });
});

describe('the grid', () => {
  let source: { exampleCase(): PsseCase; extrasCase(): PsseCase; largeCase(size: number): PsseCase };
  beforeAll(async () => {
    const generator = fileURLToPath(new URL('../scripts/gen-case.mjs', import.meta.url));
    source = await import(/* @vite-ignore */ generator);
  });
  const fixture = (name: string) => {
    const { case: c } = readRaw(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
    if (!c) throw new Error('no case');
    return c;
  };

  it('keeps every record, somewhere', () => {
    for (const c of [source.exampleCase(), source.extrasCase(), source.largeCase(600)]) {
      expect(recordsIn(fromPsse(c))).toEqual(recordsOf(c));
      expect(recordsIn(fromPsse(c, { foldLeaves: false }))).toEqual(recordsOf(c));
    }
  });

  it('is made of valid documents, joined at feeders that exist', () => {
    for (const name of ['example.raw', 'example-v33.raw', 'extras.raw']) {
      const r = fromPsse(fixture(name));
      expect(
        r.issues.filter((i) => i.code !== 'PSSE020'),
        name
      ).toEqual([]);
      for (const doc of r.documents) expect(() => Serializer.fromJSON(doc)).not.toThrow();
      expect(() => CompositeSerializer.fromJSON(r.grid)).not.toThrow();
      expect(danglingEnds(r.documents, r.grid)).toBe(0);
      // A feeder id is in two diagrams when a line joins them, else in one.
      const times = new Map<string, number>();
      for (const doc of r.documents) for (const id of externalIds(doc)) times.set(id, (times.get(id) ?? 0) + 1);
      const joined = new Set((r.grid.lines ?? []).map((l) => l.id));
      for (const [id, n] of times) expect(n, id).toBe(joined.has(id) ? 2 : 1);
    }
  });

  it('opens in the box view, every line drawn and no box over another', () => {
    const engine = new CompositeLayoutEngine();
    const r = fromPsse(fixture('example.raw'), { engine });
    const grid = CompositeSerializer.fromJSON(r.grid);
    grid.resolveChildren(new MapResolver(new Map(r.documents.map((d) => [d.meta.id, d]))));
    expect(grid.meta).toMatchObject({ name: 'INVENTED EXAMPLE CASE', boxMode: true });
    const layout = engine.layout(grid);
    expect(layout.lines).toHaveLength(r.grid.lines?.length ?? 0);
    expect(layout.links).toHaveLength(0); // every shared feeder has its line
    expect(findOverlaps(layout.children.map((c) => ({ id: c.instance.id, rect: c.worldBounds })))).toEqual([]);
  });

  it('can go on to CIM', () => {
    const c = fixture('example.raw');
    const { documents } = fromPsse(c);
    const { graph } = toCim(documents);
    const count = (cls: string) => graph.objects().filter((o) => o.cls === cls).length;
    expect(count('VoltageLevel')).toBe(documents.length);
    expect(count('ACLineSegment')).toBe(c.branches.length - 2); // the couplers are bays
    expect(count('SynchronousMachine') + count('PowerElectronicsConnection')).toBe(8);
    // The transformer around a star bus is one, with three ends.
    const ends = graph.objects().filter((o) => o.cls === 'PowerTransformerEnd');
    const perTransformer = new Map<string, number>();
    for (const end of ends) {
      const id = end.refs['PowerTransformerEnd.PowerTransformer'];
      perTransformer.set(id, (perTransformer.get(id) ?? 0) + 1);
    }
    expect([...perTransformer.values()].filter((n) => n === 3)).toHaveLength(1);
  });

  it('is the same from .raw and .rawx, and every time', () => {
    const run = (name: string) => fromPsse(fixture(name), { timestamp });
    expect(run('example.raw')).toEqual(run('example.raw'));
    const [raw, rawx] = [run('extras.raw'), run('extras.rawx')];
    expect(rawx.documents).toEqual(raw.documents);
    expect(rawx.grid).toEqual(raw.grid);
  });

  it('keeps its ids when the case changes elsewhere or lists things in another order', () => {
    const c = fixture('example.raw');
    const ids = (r: PsseImport) =>
      new Set([
        ...r.documents.flatMap((d) => [d.meta.id, ...d.elements.map((e) => e.id)]),
        ...lines(r).map((l) => l.id)
      ]);
    const before = ids(fromPsse(c));
    const shuffled = {
      ...c,
      buses: [...c.buses].reverse(),
      branches: c.branches.map((b) => ({ ...b, from: b.to, to: b.from })).reverse(),
      transformers: [...c.transformers].reverse()
    };
    expect(ids(fromPsse(shuffled))).toEqual(before);
    const grown = {
      ...c,
      buses: [...c.buses, bus(999, 'NEW 220', 220)],
      branches: [...c.branches, line(999, 206)]
    };
    const after = ids(fromPsse(grown));
    for (const id of before) expect(after.has(id), id).toBe(true);
  });

  it('places boxes on the map when every substation has coordinates', () => {
    const at = (latitude: number, longitude: number, number: number) => ({
      number,
      name: '',
      latitude,
      longitude,
      buses: [number]
    });
    const parts = {
      buses: [bus(1, 'NORTHWEST', 220), bus(2, 'SOUTHEAST', 220), bus(3, 'NORTHEAST', 220)],
      branches: [line(1, 2), line(2, 3)],
      substations: [at(2, -2, 1), at(-2, 2, 2), at(2, 2, 3)]
    };
    const r = convert(parts);
    const spot = Object.fromEntries((r.grid.children ?? []).map((c) => [c.id, c]));
    expect(r.documents[0].meta.location).toEqual({ lat: 2, lng: -2 });
    expect(spot['psse/1'].x).toBeLessThan(spot['psse/3'].x);
    expect(spot['psse/3'].y).toBeLessThan(spot['psse/2'].y);
  });

  it('reports diagrams nothing joins, and handles a case of one bus', () => {
    const alone = convert({
      buses: [bus(1, 'ASH', 220), bus(2, 'BEECH', 220), bus(3, 'CEDAR', 220)],
      branches: [line(1, 2)]
    });
    expect(alone.issues).toEqual([{ code: 'PSSE021', params: { count: 1 } }]);
    const one = convert({ buses: [bus(1, 'ASH', 220)] });
    expect(one.issues).toEqual([]);
    expect(one.documents).toHaveLength(1);
    expect(one.grid.children).toMatchObject([{ id: 'psse/1', x: 0, y: 0 }]);
    expect(convert({}).documents).toEqual([]);
  });

  it('does not change the case', () => {
    const c = fixture('example.raw');
    const before = structuredClone(c);
    fromPsse(c);
    expect(c).toEqual(before);
  });
});
