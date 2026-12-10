import { describe, expect, it } from 'vitest';
import { COMPOSITE_RULES, DIAGRAM_RULES, checkComposite, checkDiagram } from '../src';
import { entries, filesOnDisk, load } from './conformance';

const check = { diagram: checkDiagram, composite: checkComposite };

describe('conformance suite', () => {
  it('lists every fixture on disk, once', () => {
    const listed = entries.map((e) => e.file);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(filesOnDisk());
  });

  it.each(entries)('$file', (entry) => {
    const { ok, errors } = check[entry.kind](load(entry));
    expect(ok).toBe(entry.valid);
    expect(errors.map((e) => e.code)).toEqual(entry.codes);
    // Every validation error says where it is.
    for (const e of errors) expect(typeof e.path).toBe('string');
  });

  it('covers every rule with an invalid fixture', () => {
    const covered = new Set(entries.flatMap((e) => e.codes));
    const missing = [...DIAGRAM_RULES, ...COMPOSITE_RULES].map((r) => r.code).filter((c) => !covered.has(c));
    expect(missing).toEqual([]);
  });
});
