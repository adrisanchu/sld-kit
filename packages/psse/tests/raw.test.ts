import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PsseCase, PsseIssue } from '../src/index';
import { readRaw } from '../src/read/raw';

const bytes = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
/** A byte order mark. */
const BOM = String.fromCharCode(0xfeff);
const text = (name: string) => bytes(name).toString('latin1');

/** Read a case that must have no problem. */
function read(input: Uint8Array | string): PsseCase {
  const { case: c, issues } = readRaw(input);
  expect(issues).toEqual([]);
  if (!c) throw new Error('no case');
  return c;
}

const codes = (issues: PsseIssue[]) => issues.map((i) => i.code);
/** The file without its column names. */
const withoutHeaders = (raw: string) =>
  raw
    .split('\r\n')
    .filter((line) => !line.startsWith('@!'))
    .join('\r\n');

/** The invented cases as the generator builds them, before any format. */
let source: { exampleCase(): PsseCase; extrasCase(): PsseCase; largeCase(size: number): PsseCase };
let write: { toRaw(c: PsseCase, revision?: number): string; toRawx(c: PsseCase): string };
beforeAll(async () => {
  const generator = fileURLToPath(new URL('../scripts/gen-case.mjs', import.meta.url));
  source = write = await import(/* @vite-ignore */ generator);
});

/** A case with its records in one fixed order, and without what depends on the format. */
function comparable(c: PsseCase): Record<string, unknown> {
  const sorted = Object.entries({ ...c, format: undefined }).map(([key, value]) => [
    key,
    Array.isArray(value) && key !== 'title'
      ? (value as object[]).map((record) => JSON.stringify(plain(record))).sort()
      : value
  ]);
  return Object.fromEntries(sorted);
}
/** Without empty values, the ratings' trailing zeros and the defaults a reader leaves out. */
function plain(record: object): object {
  const entries = Object.entries(record).filter(
    ([key, value]) => value !== undefined && !(key === 'length' && value === 0)
  );
  return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

describe('readRaw', () => {
  it('reads back every record of the invented cases, from both formats', () => {
    for (const [name, expected] of [
      ['example', source.exampleCase()],
      ['extras', source.extrasCase()]
    ] as const) {
      const raw = read(bytes(`${name}.raw`));
      const rawx = read(bytes(`${name}.rawx`));
      expect(raw.format).toBe('raw');
      expect(rawx.format).toBe('rawx');
      expect(comparable(raw), name).toEqual(comparable(rawx));
      if (name === 'example') expect(comparable(raw), name).toEqual(comparable(expected));
      expect(raw.buses).toHaveLength(expected.buses.length);
    }
  });

  it('gives the same case from bytes and from text', () => {
    expect(read(text('example.raw'))).toEqual(read(bytes('example.raw')));
    const buffer = new Uint8Array(bytes('example.rawx')).buffer;
    expect(readRaw(buffer).case).toEqual(read(text('example.rawx')));
  });

  it('keeps commas and slashes in names', () => {
    const c = read(bytes('example.raw'));
    expect(c.buses.find((b) => b.number === 208)).toMatchObject({ name: 'JUNIPER, E', baseKv: 220, area: 2, zone: 30 });
    expect(c.buses.find((b) => b.number === 604)?.name).toBe('LOTUS/2 66');
    expect(c.branches.find((b) => b.from === 207 && b.to === 208)).toMatchObject({
      name: 'IVY/JUNIPER, 1',
      inService: true,
      x: 0.0267
    });
  });

  it('reads what the case says about itself', () => {
    const c = read(bytes('example.raw'));
    expect(c).toMatchObject({
      revision: 35,
      baseMva: 100,
      frequency: 50,
      title: ['INVENTED EXAMPLE CASE', 'NOT A REAL NETWORK'],
      zeroImpedance: 0.0001,
      notRead: []
    });
  });

  it('reads units as the file has them, and leaves out what it does not give', () => {
    const c = read(bytes('example.raw'));
    expect(c.generators.find((g) => g.bus === 904)).toEqual({
      bus: 904,
      id: 'W1',
      inService: true,
      p: 18,
      q: 0,
      pMax: 45,
      pMin: 0,
      qMax: 18,
      qMin: -18,
      baseMva: 54,
      windMode: 1
    });
    expect(c.generators.find((g) => g.bus === 901)).not.toHaveProperty('windMode');
    const coupler = c.branches.find((b) => b.from === 105 && b.to === 106);
    expect(coupler).toMatchObject({ inService: false, x: 0.0001, ratings: [2000, 2000, 2000] });
    expect(coupler).not.toHaveProperty('length');
    expect(coupler).not.toHaveProperty('name');
  });

  it('gives each winding its ratings and its state', () => {
    const { transformers } = read(bytes('extras.raw'));
    const quince = transformers.find((t) => t.name === 'QUINCE AT1');
    expect(quince?.windings.map((w) => [w.bus, w.inService])).toEqual([
      [13, true],
      [22, true],
      [32, false]
    ]);
    const two = transformers.find((t) => t.name === 'PINE G1');
    // Its two windings share the ratings of the first.
    expect(two?.windings).toEqual([
      { bus: 12, inService: true, ratings: [700, 700, 700] },
      { bus: 33, inService: true, ratings: [700, 700, 700] }
    ]);
  });

  it.each([
    [0, [false, false, false]],
    [1, [true, true, true]],
    [2, [true, false, true]],
    [3, [true, true, false]],
    [4, [false, true, true]]
  ])('reads a three-winding STAT of %i', (stat, expected) => {
    const raw = text('extras.raw').replace(/('PINE AT1 +'),1,/, `$1,${stat},`);
    const t = read(raw).transformers.find((x) => x.name === 'PINE AT1');
    expect(t?.windings.map((w) => w.inService)).toEqual(expected);
  });

  it('reads switching devices and fixed shunts', () => {
    const c = read(bytes('extras.raw'));
    expect(c.switchingDevices.map((s) => [s.from, s.to, s.closed])).toEqual([
      [11, 12, true],
      [22, 23, false]
    ]);
    expect(c.fixedShunts).toEqual([
      { bus: 23, id: '1', inService: false, g: 0, b: 25 },
      { bus: 31, id: '1', inService: true, g: 0, b: -30 }
    ]);
  });
});

describe('revisions', () => {
  /** What every revision can say: 33 names no branches, and only 35 has several switched shunts on a bus. */
  const common = (c: PsseCase) =>
    comparable({
      ...c,
      revision: 0,
      branches: c.branches.map((b) => ({ ...b, name: undefined })),
      switchedShunts: c.switchedShunts.filter((s) => s.id === '1')
    });

  it('reads the same case from revisions 33, 34 and 35', () => {
    const v35 = read(bytes('example.raw'));
    const v34 = read(bytes('example-v34.raw'));
    const v33 = read(bytes('example-v33.raw'));
    expect([v33.revision, v34.revision, v35.revision]).toEqual([33, 34, 35]);
    expect(common(v34)).toEqual(common(v35));
    expect(common(v33)).toEqual(common(v35));
    expect(v34.branches).toEqual(v35.branches);
  });

  it('needs no column names', () => {
    for (const name of ['example.raw', 'example-v34.raw', 'extras.raw']) {
      expect(read(withoutHeaders(text(name))), name).toEqual(read(text(name)));
    }
  });

  it('needs no comments on the records that end a section', () => {
    for (const name of ['example.raw', 'example-v34.raw', 'example-v33.raw', 'extras.raw']) {
      const bare = text(name).replace(/^0 \/ END OF .*$/gm, '0');
      expect(read(bare), name).toEqual(read(text(name)));
    }
  });

  it('follows the column names when they move', () => {
    // Swap PG and QG, names and values alike.
    let inGenerators = false;
    const moved = text('example.raw')
      .split('\r\n')
      .map((line) => {
        if (line.includes('BEGIN GENERATOR DATA')) inGenerators = true;
        else if (line.includes('END OF GENERATOR DATA')) inGenerators = false;
        else if (inGenerators) {
          const v = line.split(',');
          [v[2], v[3]] = [v[3], v[2]];
          return v.join(',');
        }
        return line;
      })
      .join('\r\n');
    expect(moved).not.toBe(text('example.raw'));
    expect(read(moved)).toEqual(read(text('example.raw')));
  });

  it('reads 31, 32 and later ones as the nearest it knows, and says so', () => {
    for (const [name, from, to] of [
      ['example-v33.raw', ' 33,', ' 32,'],
      ['example.raw', ' 35,', ' 36,']
    ]) {
      const { case: c, issues } = readRaw(text(name).replace(from, to));
      expect(issues).toEqual([{ code: 'PSSE003', params: { revision: Number(to.trim().slice(0, 2)) } }]);
      expect(c?.buses).toEqual(read(text(name)).buses);
    }
  });

  it('refuses the ones laid out differently', () => {
    expect(readRaw(text('example-v33.raw').replace(' 33,', ' 30,'))).toEqual({
      issues: [{ code: 'PSSE002', params: { revision: 30 } }]
    });
    // Before revision 31 the first record may not name one.
    expect(readRaw('0, 100.00 / OLD CASE\nA\nB\n1,X,220.0,1\n0\n')).toEqual({ issues: [{ code: 'PSSE002' }] });
  });
});

describe('files with problems', () => {
  /** Example's text with one line added at the start of a section. */
  const adding = (section: string, line: string) =>
    text('example-v33.raw').replace(new RegExp(`(BEGIN ${section} DATA\r\n)`), `$1${line}\r\n`);

  it.each([
    ['nothing', '', 'header'],
    ['another text', 'name,kv\nA,220\n', 'header'],
    ['another JSON', '{"kind":"composite"}', 'header'],
    ['broken JSON', '{"network":{', 'json'],
    ['a case without buses', '0,100.0,33,0,1,50.0\nA\nB\n0 / END OF BUS DATA, BEGIN LOAD DATA\n', 'buses']
  ])('says that %s is not a case', (_, input, reason) => {
    const { case: c, issues } = readRaw(input);
    expect(c).toBeUndefined();
    expect(issues).toContainEqual({ code: 'PSSE001', params: { reason } });
  });

  it('never throws on random bytes', () => {
    let seed = 1;
    const junk = Uint8Array.from({ length: 4000 }, () => (seed = (seed * 16807) % 2147483647) & 255);
    expect(readRaw(junk).case).toBeUndefined();
  });

  it('says where a file was cut', () => {
    const raw = text('example.raw');
    const inBranches = readRaw(raw.slice(0, raw.indexOf('GORSE-IVY')));
    expect(inBranches.issues).toEqual([{ code: 'PSSE010', params: { section: 'BRANCH' } }]);
    expect(inBranches.case?.buses).toHaveLength(37);
    // Cut right between two sections: nothing is half read, but the lines are missing.
    const between = readRaw(raw.slice(0, raw.indexOf('0 / END OF GENERATOR DATA') + 60));
    expect(codes(between.issues)).toEqual(['PSSE010']);
  });

  it('leaves out and counts what it cannot place', () => {
    const base = read(text('example-v33.raw'));
    const unknown = readRaw(adding('LOAD', "999,'1 ',1,1,1,5.0,1.0"));
    expect(unknown.issues).toEqual([{ code: 'PSSE013', params: { section: 'loads', count: 1 } }]);
    expect(unknown.case?.loads).toEqual(base.loads);

    const loop = readRaw(adding('BRANCH', "101,101,'1 ',0.0,0.01,0.0"));
    expect(loop.issues).toEqual([{ code: 'PSSE011', params: { section: 'branches', count: 1 } }]);
    expect(loop.case?.branches).toEqual(base.branches);
  });

  it('keeps the first of a repeated bus', () => {
    const raw = text('example-v33.raw').replace(/^ 102,.*$/m, (line) => `${line}\r\n102,'OTHER',220.0,1`);
    const { case: c, issues } = readRaw(raw);
    expect(issues).toEqual([{ code: 'PSSE012', params: { count: 1 } }]);
    expect(c?.buses.filter((b) => b.number === 102).map((b) => b.name)).toEqual(['ALDER 400']);
  });

  it('says which sections hold data it does not read', () => {
    const raw = readRaw(adding('FACTS DEVICE', "'F1',101,0,1").replace('BEGIN GNE DATA', 'BEGIN GNE DATA\r\nX,1'));
    expect(raw.issues).toEqual([
      { code: 'PSSE014', params: { section: 'facts' } },
      { code: 'PSSE014', params: { section: 'gne' } }
    ]);
    expect(raw.case?.notRead).toEqual(['facts', 'gne']);

    const json = JSON.parse(write.toRawx(source.extrasCase()));
    json.network.vscdc = { fields: ['name'], data: [['V1']] };
    json.network.twotermdc = { fields: ['name'], data: [] };
    expect(readRaw(JSON.stringify(json)).case?.notRead).toEqual(['dcLines']);
  });

  it('reads the metered end marked with a minus sign as the same bus', () => {
    const raw = text('example-v33.raw').replace(' 103,104,', ' 103,-104,');
    expect(read(raw).branches).toEqual(read(text('example-v33.raw')).branches);
  });
});

describe('text', () => {
  const bus = (record: string) =>
    read(
      `0,100.0,33,0,1,50.0\nA\nB\n${record}\n0 / END OF BUS DATA, BEGIN LOAD DATA\n` +
        ['LOAD', 'FIXED SHUNT', 'GENERATOR', 'BRANCH', 'TRANSFORMER'].map((s) => `0 / END OF ${s} DATA`).join('\n')
    ).buses[0];

  it('splits on commas or blanks, and stops at a comment', () => {
    const expected = { number: 7, name: 'YEW', baseKv: 220, type: 1, area: 2 };
    expect(bus("7,'YEW         ',220.0,1,2 / A COMMENT, WITH COMMAS")).toEqual(expected);
    expect(bus("  7 'YEW' 220.0 1 2")).toEqual(expected);
    expect(bus('7,YEW,220.,1,2,')).toEqual(expected);
    expect(bus("7,'YEW',2.2D+02,1,2")).toEqual(expected);
  });

  it('leaves out a value between two commas', () => {
    expect(bus("7,'YEW',220.0,,2")).toEqual({ number: 7, name: 'YEW', baseKv: 220, area: 2 });
  });

  it('keeps an apostrophe in a name', () => {
    expect(bus("7,'L'ORME      ',220.0,1").name).toBe("L'ORME");
  });

  it('works out the encoding', () => {
    const raw = text('example-v33.raw').replace("'ELM 400     '", "'CAÑÓN       '");
    const name = (input: Uint8Array) => read(input).buses.find((b) => b.number === 107)?.name;
    expect(name(Buffer.from(raw, 'latin1'))).toBe('CAÑÓN');
    expect(name(Buffer.from(raw, 'utf8'))).toBe('CAÑÓN');
    expect(name(Buffer.from(BOM + raw, 'utf8'))).toBe('CAÑÓN');
    expect(readRaw(BOM + raw).issues).toEqual([]);
  });
});

describe('.rawx', () => {
  it('completes numbers with a bare decimal point, but not inside names', () => {
    const source = text('example.rawx');
    expect(() => JSON.parse(source)).toThrow();
    const c = read(source.replace('"ELM 400"', '"ELM 4., 1.]"'));
    expect(c.buses.find((b) => b.number === 107)?.name).toBe('ELM 4., 1.]');
  });

  it('follows the order of the fields it gives', () => {
    const json = JSON.parse(write.toRawx(source.extrasCase()));
    const { bus } = json.network;
    bus.fields.reverse();
    for (const row of bus.data) row.reverse();
    expect(read(JSON.stringify(json))).toEqual(read(text('extras.rawx')));
  });

  it('reads substations: where they are, and their buses', () => {
    const json = JSON.parse(write.toRawx(source.extrasCase()));
    json.network.sub = {
      fields: ['isub', 'name', 'lati', 'long', 'srg'],
      data: [
        [1, 'PINE', 1.5, -2.25, 0.1],
        [2, 'QUINCE', 0, 0, 0.1]
      ]
    };
    json.network.subnode = {
      fields: ['isub', 'inode', 'name', 'ibus', 'stat'],
      data: [
        [1, 1, 'A', 11, 1],
        [1, 2, 'B', 11, 1],
        [1, 3, 'C', 21, 1],
        [2, 1, 'A', 13, 1],
        [2, 2, 'B', 999, 1]
      ]
    };
    expect(read(JSON.stringify(json)).substations).toEqual([
      { number: 1, name: 'PINE', latitude: 1.5, longitude: -2.25, buses: [11, 21] },
      { number: 2, name: 'QUINCE', buses: [13] }
    ]);
  });
});

describe('at scale', () => {
  it('reads a case of thousands of buses, the same from both formats', () => {
    const c = source.largeCase(3000);
    const raw = read(write.toRaw(c));
    expect(raw.buses).toHaveLength(c.buses.length);
    expect(raw.branches).toHaveLength(c.branches.length);
    expect(comparable(raw)).toEqual(comparable(read(write.toRawx(c))));
  });
});
