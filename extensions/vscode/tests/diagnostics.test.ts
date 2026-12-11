import { COMPOSITE_RULES, DIAGRAM_RULES } from '@sld-kit/schema';
import { describe, expect, it } from 'vitest';
import { findProblems, UNRESOLVED_CHILD } from '../src/diagnostics';
import { parseJson } from '../src/json';
import { fixtures } from './fixtures';

const structural = new Set<string>(
  [...DIAGRAM_RULES, ...COMPOSITE_RULES].filter((r) => r.structural).map((r) => r.code)
);

describe('findProblems', () => {
  it('reports exactly the conformance codes when no JSON Schema is applied', () => {
    for (const f of fixtures) {
      const problems = findProblems(parseJson(f.text), { kind: f.kind, via: 'sniff' });
      expect(
        problems.map((p) => p.code),
        f.file
      ).toEqual(f.codes);
    }
  });

  it('leaves structural rules to the JSON Schema when one is applied', () => {
    for (const f of fixtures) {
      const problems = findProblems(parseJson(f.text), { kind: f.kind, via: 'name' });
      expect(
        problems.map((p) => p.code),
        f.file
      ).toEqual(f.codes.filter((c) => !structural.has(c)));
    }
  });

  it('places every problem inside the text and links its rule', () => {
    for (const f of fixtures.filter((f) => !f.valid)) {
      for (const p of findProblems(parseJson(f.text), { kind: f.kind, via: 'sniff' })) {
        expect(p.range.offset + p.range.length, f.file).toBeLessThanOrEqual(f.text.length);
        expect(p.range.length, f.file).toBeGreaterThan(0);
        expect(p.href).toBe(`https://adrisanchu.github.io/sld-kit/docs/schema/validation/rules/#${p.code}`);
      }
    }
  });

  it('underlines the broken reference', () => {
    const f = fixtures.find((f) => f.file.includes('D090'))!;
    const [p] = findProblems(parseJson(f.text), { kind: 'diagram', via: 'sniff' });
    expect(f.text.slice(p.range.offset, p.range.offset + p.range.length)).toMatch(/^"\w+"$/);
  });

  it('warns once per unresolved composite child', () => {
    const f = fixtures.find((f) => f.file === 'composite/valid/south-west.json')!;
    const problems = findProblems(
      parseJson(f.text),
      { kind: 'composite', via: 'sniff' },
      { isResolved: (id) => id !== 'west-400' }
    );
    expect(problems.length).toBeGreaterThan(0);
    for (const p of problems) {
      expect(p.code).toBe(UNRESOLVED_CHILD);
      expect(p.severity).toBe('warning');
      expect(p.message).toContain('west-400');
      expect(f.text.slice(p.range.offset, p.range.offset + p.range.length)).toBe('"libraryId"');
    }
  });

  it('stays quiet on text that does not parse', () => {
    expect(findProblems(parseJson('{ "version": '), { kind: 'diagram', via: 'name' })).toEqual([]);
  });
});
