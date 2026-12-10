import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import diagramSchema from '../schema/diagram.v2.schema.json';
import compositeSchema from '../schema/composite.v2.schema.json';
import { COMPOSITE_RULES, DIAGRAM_RULES } from '../src';
import { entries, load } from './conformance';

// A plain draft-07 validator, as any other language would use: the files must
// stand on their own, with no TypeScript involved.
const ajv = new Ajv({ allErrors: true, strict: true });
const validate = { diagram: ajv.compile(diagramSchema), composite: ajv.compile(compositeSchema) };

const structural = new Set<string>(
  [...DIAGRAM_RULES, ...COMPOSITE_RULES].filter((r) => r.structural).map((r) => r.code)
);

describe('JSON Schema files', () => {
  it.each(entries.filter((e) => e.valid))('accepts valid $file', (entry) => {
    const ok = validate[entry.kind](load(entry));
    expect(validate[entry.kind].errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  // A structural rule is one the schema enforces: breaking it must fail here too.
  it.each(entries.filter((e) => e.codes.some((c) => structural.has(c))))('rejects $file ($codes)', (entry) => {
    expect(validate[entry.kind](load(entry))).toBe(false);
  });

  // A semantic rule needs the whole document: the schema can't see it, so a
  // file that only breaks semantic rules is schema-valid. If this fails, the
  // rule is really structural and its flag should say so.
  it.each(entries.filter((e) => !e.valid && e.codes.every((c) => !structural.has(c))))(
    'accepts semantically invalid $file ($codes)',
    (entry) => {
      expect(validate[entry.kind](load(entry))).toBe(true);
    }
  );

  it('publishes each schema at its $id', () => {
    expect(diagramSchema.$id).toBe('https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json');
    expect(compositeSchema.$id).toBe('https://adrisanchu.github.io/sld-kit/schema/composite/v2.json');
  });
});
