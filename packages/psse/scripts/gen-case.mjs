#!/usr/bin/env node
/**
 * Writes invented PSS/E cases: the test fixtures, and larger ones to try things
 * at scale. Every name, number and value is made up.
 *
 *   node scripts/gen-case.mjs --out <folder>              the fixtures
 *   node scripts/gen-case.mjs --out <folder> --size 1200  one case of about 1,200 buses
 *
 * `example` has what most cases have, as `.raw` (revisions 33 to 35) and
 * `.rawx`. `extras` has rarer records (three-winding transformers, switching
 * devices, fixed shunts), as revision 35 `.raw` and `.rawx`.
 *
 * Deterministic: the same command writes the same bytes. No dependencies.
 *
 * @typedef {import('../src/model/case').PsseCase} PsseCase
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argv, cwd, env } from 'node:process';
import { pathToFileURL } from 'node:url';

// ── Cases ────────────────────────────────────────────────────────────────────

/** @returns {PsseCase} */
function blankCase(/** @type {string[]} */ title) {
  return {
    format: 'raw',
    revision: 35,
    baseMva: 100,
    frequency: 50,
    title,
    zeroImpedance: 0.0001,
    buses: [],
    loads: [],
    fixedShunts: [],
    switchedShunts: [],
    generators: [],
    branches: [],
    switchingDevices: [],
    transformers: [],
    substations: [],
    areas: [],
    zones: [],
    owners: [],
    notRead: []
  };
}

/** Short helpers to fill a case. */
function builder(/** @type {PsseCase} */ c) {
  return {
    bus(number, name, baseKv, area, zone, type = 1) {
      c.buses.push({ number, name, baseKv, type, area, zone, owner: 1, vm: 1, va: 0 });
    },
    line(from, to, circuit, x, more = {}) {
      c.branches.push({
        from,
        to,
        circuit,
        inService: true,
        r: Number((x / 10).toFixed(6)),
        x,
        b: Number((x * 8).toFixed(5)),
        ratings: [900, 1000, 1100],
        length: Math.round(x * 3000) / 10,
        ...more
      });
    },
    /** A bus coupler: a zero-impedance branch between two sections. */
    coupler(from, to, circuit, inService = true) {
      this.line(from, to, circuit, 0.0001, { r: 0.00001, b: 0, ratings: [2000, 2000, 2000], length: 0, inService });
    },
    trafo(buses, circuit, x, mva, more = {}) {
      c.transformers.push({
        windings: buses.map((bus) => ({ bus, inService: true, ratings: [mva, mva, mva] })),
        circuit,
        r: Number((x / 40).toFixed(6)),
        x,
        ...more
      });
    },
    load(bus, id, p, inService = true) {
      c.loads.push({ bus, id, inService, p, q: Math.round(p * 3) / 10 });
    },
    gen(bus, id, p, pMax, inService = true) {
      const q = Math.round(pMax * 4) / 10;
      c.generators.push({
        bus,
        id,
        inService,
        p,
        q: 0,
        pMax,
        pMin: 0,
        qMax: q,
        qMin: -q,
        baseMva: Math.round(pMax * 12) / 10
      });
    }
  };
}

/**
 * An invented grid of 37 buses. What each part is there for:
 *
 * - ALDER 400: two bus sections with a closed coupler; DOGWOOD 400: an open one.
 * - GORSE–IVY: a line with a coupler's impedance between two substations.
 * - BIRCH 220: two buses of one name joined by a phase shifter, not a coupler.
 * - CEDAR: a transformer drawn through a star bus; FERN: a star bus with three
 *   legs; DOGWOOD_1: a pseudo-bus with a machine on one leg.
 * - Leaf buses (20 kV and below) holding machines or loads.
 * - A bus with several loads and machines, some of them out of service.
 * - NETTLE–OLIVE: a second network, joined to nothing.
 * - Names with a comma, a slash and a trailing kV that was cut short.
 *
 * @returns {PsseCase}
 */
export function exampleCase() {
  const c = blankCase(['INVENTED EXAMPLE CASE', 'NOT A REAL NETWORK']);
  c.areas = [
    { number: 1, name: 'NORTH' },
    { number: 2, name: 'SOUTH' },
    { number: 5, name: 'ISLAND' }
  ];
  c.zones = [
    { number: 10, name: 'COAST' },
    { number: 20, name: 'HILLS' },
    { number: 30, name: 'PLAIN' },
    { number: 40, name: 'ISLE' }
  ];
  c.owners = [
    { number: 1, name: 'GRID CO' },
    { number: 7, name: 'WIND CO' }
  ];
  const b = builder(c);

  b.bus(101, 'ALDER 400', 400, 1, 10, 3);
  b.bus(102, 'ALDER 400', 400, 1, 10);
  b.bus(103, 'BIRCH 400', 400, 1, 20);
  b.bus(104, 'CEDAR 400', 400, 1, 20);
  b.bus(105, 'DOGWOOD 400', 400, 2, 30);
  b.bus(106, 'DOGWOOD 400', 400, 2, 30);
  b.bus(107, 'ELM 400', 400, 2, 30);
  b.bus(201, 'ALDER 220', 220, 1, 10);
  b.bus(202, 'BIRCH 220', 220, 1, 20);
  b.bus(203, 'CEDAR 220', 220, 1, 20);
  b.bus(204, 'FERN 220', 220, 1, 10);
  b.bus(205, 'GORSE 220', 220, 2, 30);
  b.bus(206, 'HAZEL 220', 220, 2, 20);
  b.bus(207, 'IVY 220', 220, 2, 30);
  b.bus(208, 'JUNIPER, E', 220, 2, 30);
  b.bus(209, 'BIRCH 220', 220, 1, 20);
  b.bus(210, 'KINGFISHER_2', 220, 2, 20);
  b.bus(601, 'FERN 66', 66, 1, 10);
  b.bus(602, 'GORSE 66', 66, 2, 30);
  b.bus(603, 'KELP 66', 66, 1, 10, 2);
  b.bus(604, 'LOTUS/2 66', 66, 1, 10);
  b.bus(605, 'MAPLE 66', 66, 2, 30);
  b.bus(701, 'NETTLE 66', 66, 5, 40, 3);
  b.bus(702, 'OLIVE 66', 66, 5, 40);
  b.bus(703, 'OLIVE G1', 11.5, 5, 40, 2);
  b.bus(704, 'NETTLE G1', 13.8, 5, 40, 2);
  b.bus(901, 'ALDER G1', 20, 1, 10, 2);
  b.bus(902, 'ELM G1', 20, 2, 30, 2);
  b.bus(903, 'HAZEL PV', 20, 2, 20, 2);
  b.bus(904, 'KELP WF', 20, 1, 10, 2);
  b.bus(905, 'LOTUS D', 20, 1, 10);
  b.bus(906, 'CEDAR_1', 1, 1, 20);
  b.bus(907, 'DOGWOOD_1', 1, 2, 30, 2);
  b.bus(908, 'FERN_1', 1, 1, 10);
  b.bus(909, 'FERN 20', 20, 1, 10);
  b.bus(910, 'MAPLE D', 20, 2, 30);
  b.bus(911, 'IVY OLD', 20, 2, 30, 4);

  // 400 kV
  b.coupler(101, 102, 'C1');
  b.coupler(105, 106, 'C1', false);
  b.line(101, 103, '1', 0.0121, { name: 'ALDER-BIRCH 1' });
  b.line(103, 104, '1', 0.0098, { name: 'BIRCH-CEDAR 1' });
  b.line(104, 105, '1', 0.0154, { name: 'CEDAR-DOGWOOD 1' });
  b.line(106, 107, '1', 0.0087, { name: 'DOGWOOD-ELM 1' });
  b.line(107, 101, '1', 0.0203, { name: 'ELM-ALDER 1' });
  b.line(102, 107, '2', 0.0203, { name: 'ALDER-ELM 2' });
  b.line(103, 107, '1', 0.0177, { name: 'BIRCH-ELM 1', inService: false });
  // 220 kV
  b.line(201, 202, '1', 0.0312, { name: 'ALDER-BIRCH 220' });
  b.line(201, 204, '1', 0.0245);
  b.line(209, 206, '1', 0.0388);
  b.line(203, 205, '1', 0.0291);
  b.line(205, 207, '1', 0.0001, { r: 0.00001, b: 0, length: 0, name: 'GORSE-IVY' });
  b.line(207, 208, '1', 0.0267, { name: 'IVY/JUNIPER, 1' });
  b.line(208, 206, '1', 0.0333);
  b.line(206, 210, '1', 0.0142);
  // 66 kV
  b.line(601, 603, '1', 0.0821);
  b.line(601, 604, '1', 0.0634);
  b.line(603, 604, 'A', 0.0711);
  b.line(602, 605, '1', 0.0902);
  b.line(701, 702, '1', 0.1204);
  b.line(701, 702, '2', 0.1204);

  b.trafo([101, 201], '1', 0.0201, 600, { name: 'ALDER AT1' });
  b.trafo([102, 201], '2', 0.0201, 600, { name: 'ALDER AT2' });
  b.trafo([103, 202], '1', 0.0215, 600, { name: 'BIRCH AT1' });
  b.trafo([202, 209], 'PS', 0.0124, 400, { name: 'BIRCH PS' });
  b.trafo([104, 906], '1', 0.0108, 450, { name: 'CEDAR T1 HV' });
  b.trafo([203, 906], '1', 0.0093, 450, { name: 'CEDAR T1 LV' });
  b.trafo([204, 908], '1', 0.0411, 120, { name: 'FERN T1 HV' });
  b.trafo([601, 908], '1', 0.0322, 120, { name: 'FERN T1 MV' });
  b.trafo([909, 908], '1', 0.0505, 40, { name: 'FERN T1 LV' });
  b.trafo([205, 602], '1', 0.0833, 120, { name: 'GORSE T1' });
  b.trafo([205, 602], '2', 0.0833, 120, { name: 'GORSE T2' });
  b.trafo([105, 907], '1', 0.0166, 900, { name: 'DOGWOOD G' });
  b.trafo([101, 901], '1', 0.0152, 900, { name: 'ALDER G1' });
  b.trafo([107, 902], '1', 0.0284, 500, { name: 'ELM G1' });
  b.trafo([206, 903], '1', 0.0917, 100, { name: 'HAZEL PV' });
  b.trafo([603, 904], '1', 0.1821, 50, { name: 'KELP WF' });
  b.trafo([604, 905], '1', 0.2204, 40, { name: 'LOTUS D1' });
  b.trafo([604, 905], '2', 0.2204, 40, { name: 'LOTUS D2' });
  b.trafo([605, 910], '1', 0.2204, 40, { name: 'MAPLE D1' });
  b.trafo([702, 703], '1', 0.1555, 30, { name: 'OLIVE G1' });
  b.trafo([701, 704], '1', 0.1555, 30, { name: 'NETTLE G1' });
  b.trafo([207, 911], '1', 0.1002, 40, { name: 'IVY OLD' });
  const old = c.transformers[c.transformers.length - 1];
  for (const w of old.windings) w.inService = false;

  b.load(203, '1', 180.5);
  b.load(207, '1', 95.2);
  b.load(207, 'D2', 40);
  b.load(208, '1', 61.7);
  b.load(210, '1', 77.3);
  b.load(603, '1', 12.4);
  b.load(604, '1', 8.8, true);
  b.load(905, '1', 25.6);
  b.load(909, '1', 14.1);
  b.load(910, '1', 22.9);
  b.load(910, '2', 3.5);
  b.load(701, '1', 18);
  b.load(702, '1', 11);

  b.gen(901, '1', 610, 800);
  b.gen(902, '1', 210, 250);
  b.gen(902, '2', 0, 250, false);
  b.gen(903, 'PV', 64, 90);
  b.gen(904, 'W1', 18, 45);
  c.generators[c.generators.length - 1].windMode = 1;
  b.gen(907, '1', 400, 1000);
  b.gen(603, '1', 5, 10);
  b.gen(603, 'B1', -2, 4);
  b.gen(703, '1', 12, 25);
  b.gen(704, '1', 17, 25);

  c.switchedShunts.push(
    { bus: 204, id: '1', inService: true, b: -45.5 },
    { bus: 601, id: '1', inService: true, b: 12 },
    { bus: 601, id: '2', inService: true, b: 0 }
  );
  return c;
}

/**
 * Rarer records, on 9 invented buses: three-winding
 * transformer records (one with a winding out), a switching device between two
 * sections (closed, and open on another pair), and fixed shunts.
 *
 * @returns {PsseCase}
 */
export function extrasCase() {
  const c = blankCase(['INVENTED EXTRAS CASE']);
  c.areas = [{ number: 1, name: 'NORTH' }];
  c.zones = [{ number: 10, name: 'COAST' }];
  c.owners = [{ number: 1, name: 'GRID CO' }];
  const b = builder(c);
  b.bus(11, 'PINE 400', 400, 1, 10, 3);
  b.bus(12, 'PINE 400 B', 400, 1, 10);
  b.bus(13, 'QUINCE 400', 400, 1, 10);
  b.bus(21, 'PINE 220', 220, 1, 10);
  b.bus(22, 'QUINCE 220', 220, 1, 10);
  b.bus(23, 'QUINCE 220 B', 220, 1, 10);
  b.bus(31, 'PINE 33', 33, 1, 10);
  b.bus(32, 'QUINCE 33', 33, 1, 10);
  b.bus(33, 'PINE G1', 20, 1, 10, 2);
  b.line(11, 13, '1', 0.0133, { name: 'PINE-QUINCE 1' });
  b.line(21, 22, '1', 0.0301);
  b.trafo([11, 21, 31], '1', 0.0211, 600, { name: 'PINE AT1' });
  b.trafo([13, 22, 32], '1', 0.0211, 600, { name: 'QUINCE AT1' });
  c.transformers[1].windings[2].inService = false;
  b.trafo([12, 33], '1', 0.0155, 700, { name: 'PINE G1' });
  c.switchingDevices.push(
    { from: 11, to: 12, circuit: '1', name: 'PINE CB1', closed: true },
    { from: 22, to: 23, circuit: '1', name: 'QUINCE CB1', closed: false }
  );
  c.fixedShunts.push(
    { bus: 31, id: '1', inService: true, g: 0, b: -30 },
    { bus: 23, id: '1', inService: false, g: 0, b: 25 }
  );
  b.load(22, '1', 150);
  b.load(23, '1', 60);
  b.gen(33, '1', 210, 600);
  return c;
}

/**
 * An invented grid of about `size` buses: substations on a jittered lattice,
 * each a 220 kV bus, one in three with a 400 kV one, one in two with a
 * generator or load bus behind a transformer.
 *
 * @returns {PsseCase}
 */
export function largeCase(/** @type {number} */ size) {
  const c = blankCase(['INVENTED LARGE CASE', `${size} BUSES`]);
  const b = builder(c);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sites = Math.max(4, Math.round(size / 1.84));
  const cols = Math.ceil(Math.sqrt(sites));
  for (let a = 1; a <= 4; a++) c.areas.push({ number: a, name: `AREA ${a}` });
  for (let z = 1; z <= 9; z++) c.zones.push({ number: z, name: `ZONE ${z}` });
  c.owners.push({ number: 1, name: 'GRID CO' });
  const mv = (/** @type {number} */ i) => 20000 + i;
  const hv = (/** @type {number} */ i) => 10000 + i;
  const has400 = (/** @type {number} */ i) => i % 3 === 0;
  for (let i = 0; i < sites; i++) {
    const [x, y] = [i % cols, Math.floor(i / cols)];
    const half = cols / 2;
    const area = 1 + (x >= half ? 1 : 0) + (y >= half ? 2 : 0);
    const zone = 1 + Math.min(2, Math.floor((3 * x) / cols)) + 3 * Math.min(2, Math.floor((3 * y) / cols));
    const name = `NODE${String(i).padStart(4, '0')}`;
    b.bus(mv(i), `${name} 220`, 220, area, zone, i === 0 ? 3 : 1);
    if (has400(i)) {
      b.bus(hv(i), `${name} 400`, 400, area, zone);
      b.trafo([hv(i), mv(i)], '1', 0.02, 600);
    }
    if (i % 2 === 0) {
      b.bus(90000 + i, `${name} G`, 20, area, zone, 2);
      b.trafo([mv(i), 90000 + i], '1', 0.09, 100);
      if (i % 4 === 0) b.gen(90000 + i, '1', 40, 90);
      else b.load(90000 + i, '1', 30);
    }
    b.load(mv(i), '1', Math.round(random() * 800) / 10);
    const near = (/** @type {number} */ v) => Number((v * (0.7 + 0.6 * random())).toFixed(5));
    if (x > 0 && random() < 0.85) b.line(mv(i - 1), mv(i), '1', near(0.03));
    if (y > 0) b.line(mv(i - cols), mv(i), '1', near(0.03));
    if (has400(i) && i >= 3) b.line(hv(i - 3), hv(i), '1', near(0.012));
    if (has400(i) && i >= 3 * cols) b.line(hv(i - 3 * cols), hv(i), '1', near(0.012));
  }
  return c;
}

// ── .raw ─────────────────────────────────────────────────────────────────────

/** A quoted, padded text field. */
const q = (/** @type {string} */ text = '', width = 0) => `'${text.padEnd(width)}'`;
const flag = (/** @type {boolean} */ on) => (on ? 1 : 0);
/** `n` ratings, padded with zeros. */
const rates = (/** @type {number[]} */ ratings, /** @type {number} */ n) =>
  Array.from({ length: n }, (_, k) => (ratings[k] ?? 0).toFixed(2));

/** PSS/E's `STAT` of a transformer: 1 all in, 0 all out, 2 / 3 / 4 = winding 2 / 3 / 1 out. */
function trafoStatus(/** @type {import('../src/model/case').PsseTransformer} */ t) {
  const out = t.windings.map((w, i) => (w.inService ? -1 : i)).filter((i) => i >= 0);
  if (out.length === 0) return 1;
  if (out.length === 1 && t.windings.length === 3) return [4, 2, 3][out[0]];
  return 0;
}

/** PSS/E lists the records of a section by bus number. */
const sorted = (/** @type {any[]} */ rows, /** @type {(r: any) => number} */ by) =>
  [...rows].sort((a, b) => by(a) - by(b));

/** @returns {string} the case as `.raw`, revision 33, 34 or 35 */
export function toRaw(/** @type {PsseCase} */ c, /** @type {33 | 34 | 35} */ revision = 35) {
  const v35 = revision === 35;
  // Revision 34 brought the column names, 12 ratings and the new sections.
  const v34 = revision >= 34;
  const nRates = v34 ? 12 : 3;
  const { areaOf, zoneOf } = lookup(c);
  /** @type {string[]} */
  const out = [];
  if (v34) out.push('@!IC,SBASE,REV,XFRRAT,NXFRAT,BASFRQ');
  out.push(
    `0,${c.baseMva.toFixed(2).padStart(8)}, ${revision},     0,     1, ${(c.frequency ?? 50).toFixed(2)}     / INVENTED CASE`,
    c.title[0] ?? '',
    c.title[1] ?? ''
  );
  /** A section: its rows, and the line that ends it and names the next one. */
  const section = (
    /** @type {string} */ name,
    /** @type {string} */ next,
    /** @type {string[]} */ header,
    /** @type {(string | (string | number)[])[]} */ rows
  ) => {
    if (v34) for (const h of header) out.push(`@!${h}`);
    for (const row of rows) out.push(typeof row === 'string' ? row : ` ${row.join(',')}`);
    out.push(`0 / END OF ${name} DATA${next ? `, BEGIN ${next} DATA` : ''}`);
  };

  if (v34) {
    out.push(
      `GENERAL, THRSHZ=${c.zeroImpedance}, PQBRAK=0.7, BLOWUP=5.0, MaxIsolLvls=4, CAMaxReptSln=20, ChkDupCntLbl=0`,
      'GAUSS, ITMX=100, ACCP=1.6, ACCQ=1.6, ACCM=1.0, TOL=0.0001',
      'NEWTON, ITMXN=100, ACCN=1.0, TOLN=0.1, VCTOLQ=0.1, VCTOLV=0.00001, DVLIM=0.99, NDVFCT=0.99',
      'ADJUST, ADJTHR=0.005, ACCTAP=1.0, TAPLIM=0.05, SWVBND=100.0, MXTPSS=99, MXSWIM=10',
      'TYSL, ITMXTY=20, ACCTY=1.0, TOLTY=0.00001',
      'SOLVER, FNSL'
    );
    for (let k = 1; k <= 12; k++)
      out.push(`RATING,${String(k).padStart(2)}, "${`RATE${k}`.padEnd(6)}", "${`RATING SET ${k}`.padEnd(32)}"`);
    out.push('0 / END OF SYSTEM-WIDE DATA, BEGIN BUS DATA');
  }

  section(
    'BUS',
    'LOAD',
    ["   I,'NAME        ', BASKV, IDE,AREA,ZONE,OWNER, VM,        VA,    NVHI,   NVLO,   EVHI,   EVLO"],
    sorted(c.buses, (b) => b.number).map((b) => [
      b.number,
      q(b.name, 12),
      b.baseKv.toFixed(4),
      b.type ?? 1,
      b.area ?? 1,
      b.zone ?? 1,
      b.owner ?? 1,
      (b.vm ?? 1).toFixed(5),
      (b.va ?? 0).toFixed(4),
      '1.10000,0.90000,1.10000,0.90000'
    ])
  );
  section(
    'LOAD',
    'FIXED SHUNT',
    [
      "   I,'ID',STAT,AREA,ZONE,      PL,        QL,        IP,        IQ,        YP,        YQ, OWNER,SCALE,INTRPT,  DGENP,     DGENQ,DGENF" +
        (v35 ? ",'  LOAD TYPE '" : '')
    ],
    sorted(c.loads, (l) => l.bus).map((l) => [
      l.bus,
      q(l.id, 2),
      flag(l.inService),
      areaOf(l.bus),
      zoneOf(l.bus),
      (l.p ?? 0).toFixed(3),
      (l.q ?? 0).toFixed(3),
      '0.000,0.000,0.000,0.000,1,1,0',
      ...(v34 ? ['0.000,0.000,0'] : []),
      ...(v35 ? [q('', 12)] : [])
    ])
  );
  section(
    'FIXED SHUNT',
    'GENERATOR',
    ["   I,'ID',STATUS,  GL,        BL"],
    sorted(c.fixedShunts, (s) => s.bus).map((s) => [
      s.bus,
      q(s.id, 2),
      flag(s.inService),
      (s.g ?? 0).toFixed(3),
      (s.b ?? 0).toFixed(3)
    ])
  );
  section(
    'GENERATOR',
    'BRANCH',
    [
      v35
        ? "   I,'ID',      PG,        QG,        QT,        QB,     VS,    IREG,NREG,     MBASE,     ZR,         ZX,         RT,         XT,     GTAP,STAT, RMPCT,      PT,        PB,BASLOD,O1,    F1,  O2,    F2,  O3,    F3,  O4,    F4,WMOD, WPF"
        : "   I,'ID',      PG,        QG,        QT,        QB,     VS,    IREG,     MBASE,     ZR,         ZX,         RT,         XT,     GTAP,STAT, RMPCT,      PT,        PB,O1,    F1,  O2,    F2,  O3,    F3,  O4,    F4,WMOD, WPF,NREG"
    ],
    // PSS/E leaves out the trailing fields that hold their default (WMOD, WPF).
    sorted(c.generators, (g) => g.bus).map((g) => [
      g.bus,
      q(g.id, 2),
      ...[g.p, g.q, g.qMax, g.qMin].map((v) => (v ?? 0).toFixed(3)),
      '1.00000',
      g.bus,
      ...(v35 ? [0] : []),
      (g.baseMva ?? 100).toFixed(3),
      '0.00000E+0, 2.00000E-1, 0.00000E+0, 0.00000E+0,1.00000',
      flag(g.inService),
      '100.0',
      (g.pMax ?? 0).toFixed(3),
      (g.pMin ?? 0).toFixed(3),
      ...(v35 ? [0] : []),
      '1,1.0000',
      ...(g.windMode ? ['0,1.0000,0,1.0000,0,1.0000', g.windMode, '1.0000'] : [])
    ])
  );
  section(
    'BRANCH',
    v34 ? 'SYSTEM SWITCHING DEVICE' : 'TRANSFORMER',
    [
      "   I,     J,'CKT',      R,           X,       B,                   'N A M E'                 ,  RATE1,  RATE2,  RATE3,  RATE4,  RATE5,  RATE6,  RATE7,  RATE8,  RATE9, RATE10, RATE11, RATE12,   GI,      BI,      GJ,      BJ,STAT,MET, LEN,  O1,  F1,    O2,  F2,    O3,  F3,    O4,  F4"
    ],
    sorted(c.branches, (l) => l.from).map((l) => [
      l.from,
      l.to,
      q(l.circuit, 2),
      (l.r ?? 0).toExponential(5).toUpperCase(),
      (l.x ?? 0).toExponential(5).toUpperCase(),
      (l.b ?? 0).toFixed(5),
      ...(v34 ? [q(l.name, 40)] : []),
      ...rates(l.ratings, nRates),
      '0.00000, 0.00000, 0.00000, 0.00000',
      flag(l.inService),
      1,
      (l.length ?? 0).toFixed(2),
      '1,1.0000'
    ])
  );
  if (v34)
    section(
      'SYSTEM SWITCHING DEVICE',
      'TRANSFORMER',
      [
        "   I,     J,'CKT',          X,  RATE1,  RATE2,  RATE3,  RATE4,  RATE5,  RATE6,  RATE7,  RATE8,  RATE9, RATE10, RATE11, RATE12, STAT,NSTAT,  MET,STYPE,'NAME'"
      ],
      c.switchingDevices.map((s) => [
        s.from,
        s.to,
        q(s.circuit, 2),
        '1.00000E-4',
        ...rates([], 12),
        flag(s.closed),
        1,
        1,
        2,
        q(s.name, 40)
      ])
    );
  else if (c.switchingDevices.length) throw new Error('switching devices need revision 34');

  const winding = (/** @type {number[]} */ ratings) =>
    [
      '1.00000, 0.000,  0.000',
      ...rates(ratings, nRates),
      '0,     0',
      ...(v34 ? [0] : []),
      '1.10000,0.90000,1.10000,0.90000,  33, 0,0.00000,0.00000, 0.000'
    ].join(',');
  section(
    'TRANSFORMER',
    'AREA',
    [
      "   I,     J,     K,'CKT',CW,CZ,CM,     MAG1,        MAG2,NMETR,               'N A M E',               STAT,O1,  F1,    O2,  F2,    O3,  F3,    O4,  F4,     'VECGRP', ZCOD",
      '   R1-2,       X1-2, SBASE1-2,     R2-3,       X2-3, SBASE2-3,     R3-1,       X3-1, SBASE3-1, VMSTAR,   ANSTAR',
      'WINDV1, NOMV1,   ANG1, RATE1-1, RATE1-2, RATE1-3, RATE1-4, RATE1-5, RATE1-6, RATE1-7, RATE1-8, RATE1-9,RATE1-10,RATE1-11,RATE1-12,COD1,CONT1,NOD1,  RMA1,   RMI1,   VMA1,   VMI1, NTP1,TAB1, CR1,    CX1,  CNXA1',
      'WINDV2, NOMV2,   ANG2, RATE2-1, RATE2-2, RATE2-3, RATE2-4, RATE2-5, RATE2-6, RATE2-7, RATE2-8, RATE2-9,RATE2-10,RATE2-11,RATE2-12,COD2,CONT2,NOD2,  RMA2,   RMI2,   VMA2,   VMI2, NTP2,TAB2, CR2,    CX2,  CNXA2',
      'WINDV3, NOMV3,   ANG3, RATE3-1, RATE3-2, RATE3-3, RATE3-4, RATE3-5, RATE3-6, RATE3-7, RATE3-8, RATE3-9,RATE3-10,RATE3-11,RATE3-12,COD3,CONT3,NOD3,  RMA3,   RMI3,   VMA3,   VMI3, NTP3,TAB3, CR3,    CX3,  CNXA3'
    ],
    sorted(c.transformers, (t) => t.windings[0].bus).flatMap((t) => {
      const [w1, w2, w3] = t.windings;
      const z = `${(t.r ?? 0).toExponential(5).toUpperCase()},${(t.x ?? 0).toExponential(5).toUpperCase()}, ${c.baseMva.toFixed(2)}`;
      const head = [
        w1.bus,
        w2.bus,
        w3?.bus ?? 0,
        q(t.circuit, 2),
        '1,1,1, 0.00000E+0, 0.00000E+0,2',
        q(t.name, 40),
        trafoStatus(t),
        '1,1.0000,   0,1.0000,   0,1.0000,   0,1.0000',
        q('', 12),
        ...(v34 ? [0] : [])
      ].join(',');
      if (!w3) return [` ${head}`, ` ${z}`, winding(w1.ratings), '1.00000, 0.000'];
      return [
        ` ${head}`,
        ` ${z}, ${z}, ${z},1.00000,   0.0000`,
        winding(w1.ratings),
        winding(w2.ratings),
        winding(w3.ratings)
      ];
    })
  );
  section(
    'AREA',
    'TWO-TERMINAL DC',
    [" I,   ISW,    PDES,     PTOL,    'ARNAME'"],
    c.areas.map((a) => [a.number, 0, '0.000,99999.000', q(a.name, 12)])
  );
  section('TWO-TERMINAL DC', 'VSC DC LINE', [], []);
  section('VSC DC LINE', 'IMPEDANCE CORRECTION', [], []);
  section('IMPEDANCE CORRECTION', 'MULTI-TERMINAL DC', [], []);
  section('MULTI-TERMINAL DC', 'MULTI-SECTION LINE', [], []);
  section('MULTI-SECTION LINE', 'ZONE', [], []);
  section(
    'ZONE',
    'INTER-AREA TRANSFER',
    [" I,   'ZONAME'"],
    c.zones.map((z) => [z.number, q(z.name, 12)])
  );
  section('INTER-AREA TRANSFER', 'OWNER', [], []);
  section(
    'OWNER',
    'FACTS DEVICE',
    [" I,   'OWNAME'"],
    c.owners.map((o) => [o.number, q(o.name, 12)])
  );
  section('FACTS DEVICE', 'SWITCHED SHUNT', [], []);
  section(
    'SWITCHED SHUNT',
    'GNE',
    [
      v35
        ? "   I,'ID',MODSW,ADJM,ST, VSWHI,  VSWLO, SWREG,NREG, RMPCT,   'RMIDNT',     BINIT,S1,N1,    B1, S2,N2,    B2, S3,N3,    B3, S4,N4,    B4, S5,N5,    B5, S6,N6,    B6, S7,N7,    B7, S8,N8,    B8"
        : "   I,MODSW,ADJM,ST, VSWHI,  VSWLO, SWREG, RMPCT,   'RMIDNT',     BINIT,N1,    B1,N2,    B2,N3,    B3,N4,    B4,N5,    B5,N6,    B6,N7,    B7,N8,    B8,NREG"
    ],
    // Before revision 35 a bus has one switched shunt, without an id.
    c.switchedShunts
      .filter((s, i, all) => v35 || all.findIndex((t) => t.bus === s.bus) === i)
      .map((s) => [
        s.bus,
        ...(v35 ? [q(s.id, 2)] : []),
        '1,0',
        flag(s.inService),
        '1.10000,0.90000',
        s.bus,
        ...(v35 ? [0] : []),
        '100.0',
        q('', 12),
        (s.b ?? 0).toFixed(2),
        ...(v35 ? [1] : []),
        1,
        (s.b || 10).toFixed(2)
      ])
  );
  section('GNE', 'INDUCTION MACHINE', [], []);
  section('INDUCTION MACHINE', v34 ? 'SUBSTATION' : '', [], []);
  if (v34) section('SUBSTATION', '', [], []);
  out.push('Q', '');
  return out.join('\r\n');
}

/** Area and zone of a bus, as the records of its equipment repeat them. */
function lookup(/** @type {PsseCase} */ c) {
  const at = new Map(c.buses.map((b) => [b.number, b]));
  return {
    areaOf: (/** @type {number} */ n) => at.get(n)?.area ?? 1,
    zoneOf: (/** @type {number} */ n) => at.get(n)?.zone ?? 1
  };
}

// ── .rawx ────────────────────────────────────────────────────────────────────

/** A number PSS/E writes with a trailing dot (`25.`), which JSON doesn't allow. */
class Dotted {
  constructor(/** @type {number} */ value) {
    this.value = value;
  }
}

/** @returns {string} the case as `.rawx` (revision 35) */
export function toRawx(/** @type {PsseCase} */ c) {
  const { areaOf, zoneOf } = lookup(c);
  const rateFields = (/** @type {string} */ prefix, sep = '') =>
    Array.from({ length: 12 }, (_, k) => `${prefix}${sep}${k + 1}`);
  const cell = (/** @type {unknown} */ v) =>
    v instanceof Dotted ? `${v.value}.` : v === undefined ? 'null' : JSON.stringify(v);
  const row = (/** @type {unknown[]} */ values) => `[${values.map(cell).join(', ')}]`;
  /** A table: `fields`, and one row per record with its values by field; a missing one is null. */
  const table = (
    /** @type {string} */ name,
    /** @type {string[]} */ fields,
    /** @type {Record<string, unknown>[]} */ records
  ) =>
    `        "${name}":{\n            "fields":${row(fields)}, \n            "data":[\n${records
      .map((r) => `                ${row(fields.map((f) => r[f]))}`)
      .join(', \n')}\n            ]\n        }`;
  const flat = (
    /** @type {string} */ name,
    /** @type {string[]} */ fields,
    /** @type {Record<string, unknown>} */ record
  ) =>
    `        "${name}":{\n            "fields":${row(fields)}, \n            "data":${row(fields.map((f) => record[f]))}\n        }`;
  const rated = (/** @type {number[]} */ ratings, /** @type {string[]} */ fields) =>
    Object.fromEntries(fields.map((f, k) => [f, ratings[k] ?? 0]));

  const windingFields = (/** @type {number} */ w) => [
    `windv${w}`,
    `nomv${w}`,
    `ang${w}`,
    ...rateFields(`wdg${w}rate`),
    `cod${w}`,
    `cont${w}`,
    `node${w}`
  ];
  const tables = [
    flat('caseid', ['ic', 'sbase', 'rev', 'xfrrat', 'nxfrat', 'basfrq', 'title1', 'title2'], {
      ic: 0,
      sbase: c.baseMva,
      rev: 35,
      xfrrat: 0,
      nxfrat: 1,
      basfrq: c.frequency ?? 50,
      title1: c.title[0] ?? '',
      title2: c.title[1] ?? ''
    }),
    flat('general', ['thrshz', 'pqbrak', 'blowup'], { thrshz: c.zeroImpedance, pqbrak: 0.7, blowup: 5 }),
    table(
      'bus',
      ['ibus', 'name', 'baskv', 'ide', 'area', 'zone', 'owner', 'vm', 'va', 'nvhi', 'nvlo', 'evhi', 'evlo'],
      sorted(c.buses, (b) => b.number).map((b) => ({
        ibus: b.number,
        name: b.name,
        baskv: b.baseKv,
        ide: b.type ?? 1,
        area: b.area,
        zone: b.zone,
        owner: b.owner,
        vm: b.vm,
        va: b.va,
        nvhi: 1.1,
        nvlo: 0.9,
        evhi: 1.1,
        evlo: 0.9
      }))
    ),
    table(
      'load',
      ['ibus', 'loadid', 'stat', 'area', 'zone', 'pl', 'ql', 'ip', 'iq', 'yp', 'yq', 'owner'],
      sorted(c.loads, (l) => l.bus).map((l) => ({
        ibus: l.bus,
        loadid: l.id,
        stat: flag(l.inService),
        area: areaOf(l.bus),
        zone: zoneOf(l.bus),
        pl: l.p,
        ql: l.q,
        ip: 0,
        iq: 0,
        yp: 0,
        yq: 0,
        owner: 1
      }))
    ),
    table(
      'fixshunt',
      ['ibus', 'shntid', 'stat', 'gl', 'bl'],
      sorted(c.fixedShunts, (s) => s.bus).map((s) => ({
        ibus: s.bus,
        shntid: s.id,
        stat: flag(s.inService),
        gl: s.g,
        bl: s.b
      }))
    ),
    table(
      'generator',
      ['ibus', 'machid', 'pg', 'qg', 'qt', 'qb', 'vs', 'ireg', 'nreg', 'mbase', 'stat', 'pt', 'pb', 'wmod', 'wpf'],
      sorted(c.generators, (g) => g.bus).map((g) => ({
        ibus: g.bus,
        machid: g.id,
        pg: g.p,
        qg: g.q,
        qt: g.qMax,
        qb: g.qMin,
        vs: 1,
        ireg: g.bus,
        nreg: 0,
        mbase: g.baseMva,
        stat: flag(g.inService),
        pt: g.pMax,
        pb: g.pMin,
        wmod: g.windMode
      }))
    ),
    table(
      'acline',
      ['ibus', 'jbus', 'ckt', 'rpu', 'xpu', 'bpu', 'name', ...rateFields('rate'), 'stat', 'met', 'len'],
      sorted(c.branches, (l) => l.from).map((l) => ({
        ibus: l.from,
        jbus: l.to,
        ckt: l.circuit,
        rpu: l.r,
        xpu: l.x,
        bpu: l.b,
        name: l.name ?? '',
        ...rated(l.ratings, rateFields('rate')),
        stat: flag(l.inService),
        met: 1,
        len: l.length
      }))
    ),
    table(
      'sysswd',
      ['ibus', 'jbus', 'ckt', 'xpu', ...rateFields('rate'), 'stat', 'nstat', 'met', 'stype', 'name'],
      c.switchingDevices.map((s) => ({
        ibus: s.from,
        jbus: s.to,
        ckt: s.circuit,
        xpu: 0.0001,
        ...rated([], rateFields('rate')),
        stat: flag(s.closed),
        nstat: 1,
        met: 1,
        stype: 2,
        name: s.name ?? ''
      }))
    ),
    table(
      'transformer',
      [
        ...['ibus', 'jbus', 'kbus', 'ckt', 'cw', 'cz', 'cm', 'name', 'stat', 'r1_2', 'x1_2', 'sbase1_2'],
        ...[1, 2, 3].flatMap(windingFields)
      ],
      sorted(c.transformers, (t) => t.windings[0].bus).map((t) => ({
        ibus: t.windings[0].bus,
        jbus: t.windings[1].bus,
        kbus: t.windings[2]?.bus ?? 0,
        ckt: t.circuit,
        cw: 1,
        cz: 1,
        cm: 1,
        name: t.name ?? '',
        stat: trafoStatus(t),
        r1_2: t.r,
        x1_2: t.x,
        sbase1_2: c.baseMva,
        // A two-winding transformer has ratings on winding 1 only.
        ...Object.assign(
          {},
          ...(t.windings.length === 3 ? t.windings : t.windings.slice(0, 1)).map((w, k) => ({
            [`windv${k + 1}`]: 1,
            [`nomv${k + 1}`]: 0,
            [`ang${k + 1}`]: 0,
            ...rated(w.ratings, rateFields(`wdg${k + 1}rate`)),
            [`cod${k + 1}`]: 0
          }))
        )
      }))
    ),
    table(
      'area',
      ['iarea', 'isw', 'pdes', 'ptol', 'arname'],
      c.areas.map((a) => ({ iarea: a.number, isw: 0, pdes: 0, ptol: 99999, arname: a.name }))
    ),
    table(
      'zone',
      ['izone', 'zoname'],
      c.zones.map((z) => ({ izone: z.number, zoname: z.name }))
    ),
    table(
      'owner',
      ['iowner', 'owname'],
      c.owners.map((o) => ({ iowner: o.number, owname: o.name }))
    ),
    table(
      'swshunt',
      ['ibus', 'shntid', 'modsw', 'adjm', 'stat', 'binit', 's1', 'n1', 'b1'],
      c.switchedShunts.map((s) => ({
        ibus: s.bus,
        shntid: s.id,
        modsw: 1,
        adjm: 0,
        stat: flag(s.inService),
        binit: s.b,
        s1: 1,
        n1: 1,
        b1: new Dotted(Math.round(s.b || 10))
      }))
    )
  ];
  return `{\n    "network":{\n${tables.join(', \n')}\n    }\n}\n`;
}

// ── Command line ─────────────────────────────────────────────────────────────

function main() {
  const value = (/** @type {string} */ name) => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : argv[i + 1];
  };
  const out = value('--out');
  if (!out) {
    console.error('Usage: node scripts/gen-case.mjs --out <folder> [--size <buses>]');
    process.exit(1);
  }
  // Relative to where the command was typed, also through `pnpm run`.
  const folder = resolve(value('--size') ? (env.INIT_CWD ?? cwd()) : cwd(), out);
  mkdirSync(folder, { recursive: true });
  const write = (/** @type {string} */ name, /** @type {string} */ content) => {
    // PSS/E writes a single-byte encoding.
    writeFileSync(join(folder, name), content, 'latin1');
    console.log(name);
  };
  const size = Number(value('--size') ?? 0);
  if (size) {
    const c = largeCase(size);
    write(`large-${size}.raw`, toRaw(c));
    write(`large-${size}.rawx`, toRawx(c));
    return;
  }
  const example = exampleCase();
  write('example.raw', toRaw(example));
  write('example-v34.raw', toRaw(example, 34));
  write('example-v33.raw', toRaw(example, 33));
  write('example.rawx', toRawx(example));
  const extras = extrasCase();
  write('extras.raw', toRaw(extras));
  write('extras.rawx', toRawx(extras));
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) main();
