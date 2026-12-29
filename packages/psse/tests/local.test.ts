import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fromPsse, type PsseCase } from '../src/index';
import { readRaw } from '../src/read/raw';
import { danglingEnds, recordsIn, recordsOf } from './conserved';

/**
 * Checks on cases saved by PSS/E, which the fixtures can't stand in for:
 *
 *   PSSE_CASES=<folder> pnpm --filter @sld-kit/psse test local
 *
 * Every `.raw` of the folder must read clean, and give the same case as the
 * `.rawx` of the same name when there is one. It must also convert into valid
 * diagrams that keep every record. Skipped without the variable.
 * Files are numbered and only counts are shown: nothing of a case is printed.
 */
const folder = process.env.PSSE_CASES;
const names = folder && existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.raw')) : [];

const LISTS = [
  'buses',
  'loads',
  'fixedShunts',
  'switchedShunts',
  'generators',
  'branches',
  'switchingDevices',
  'transformers',
  'areas',
  'zones',
  'owners'
] as const;

/** Records as text, numbers to the 5 significant digits `.raw` keeps. */
const digest = (list: readonly object[]) =>
  list
    .map((record) =>
      JSON.stringify(record, (key, value) =>
        key === 'title' ? undefined : typeof value === 'number' ? Number(value.toPrecision(5)) : value
      )
    )
    .sort();

describe.skipIf(names.length === 0)('local cases', () => {
  const open = (name: string): PsseCase => {
    const { case: c, issues } = readRaw(readFileSync(join(folder as string, name)));
    expect(issues.map((i) => i.code)).toEqual([]);
    if (!c) throw new Error('no case');
    return c;
  };

  names.forEach((name, i) => {
    const twin = name.replace(/\.raw$/, '.rawx');
    const paired = existsSync(join(folder as string, twin));
    it(`case ${i + 1}${paired ? ', with its .rawx' : ''}`, () => {
      const raw = open(name);
      console.log(`case ${i + 1}:`, LISTS.map((key) => `${raw[key].length} ${key}`).join(', '));
      if (!paired) return;
      const rawx = open(twin);
      for (const key of LISTS) {
        const [a, b] = [digest(raw[key]), digest(rawx[key])];
        // Counted, not compared, so a failure shows no record.
        expect(b.length, key).toBe(a.length);
        expect(a.filter((record, k) => record !== b[k]).length, `${key} that differ`).toBe(0);
      }
      expect(rawx.zeroImpedance).toBe(raw.zeroImpedance);
    });

    it(`case ${i + 1}, as diagrams`, () => {
      const c = open(name);
      const r = fromPsse(c);
      const issues = r.issues.map(({ code, params }) => `${code} ×${params?.count ?? 1}`).join(', ') || 'none';
      console.log(
        `case ${i + 1}: ${r.documents.length} diagrams, ${r.grid.lines?.length ?? 0} lines, issues: ${issues}`
      );
      // Nothing left out: PSSE022 and PSSE023 say something was.
      expect(r.issues.map((issue) => issue.code).filter((code) => code >= 'PSSE022')).toEqual([]);
      expect(recordsIn(r)).toEqual(recordsOf(c));
      expect(danglingEnds(r.documents, r.grid)).toBe(0);
    });
  });
});
