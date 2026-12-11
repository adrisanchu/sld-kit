import { describe, expect, it } from 'vitest';
import { classify, SCHEMA_URLS } from '../src/detect';
import { parseJson } from '../src/json';
import { fixtures, readRepoFile } from './fixtures';

const value = (text: string) => parseJson(text).value;

describe('classify', () => {
  it('sniffs every valid conformance file as its kind', () => {
    for (const f of fixtures.filter((f) => f.valid)) {
      expect(classify(f.file, value(f.text)), f.file).toEqual({ kind: f.kind, via: 'sniff' });
    }
  });

  it('ignores unrelated JSON', () => {
    for (const path of ['package.json', 'tsconfig.base.json', 'packages/schema/schema/diagram.v2.schema.json']) {
      expect(classify(path, value(readRepoFile(path))), path).toBeNull();
    }
    expect(classify('x.json', value('{"version": 1, "meta": {}}'))).toBeNull();
    expect(classify('x.json', undefined)).toBeNull();
  });

  it('does not sniff when detection by content is off', () => {
    const minimal = fixtures.find((f) => f.file === 'diagram/valid/minimal.json')!;
    expect(classify('minimal.json', value(minimal.text), false)).toBeNull();
  });

  it('recognises the naming convention, whatever the content', () => {
    expect(classify('a/Plant.SLD.json', {}, false)).toEqual({ kind: 'diagram', via: 'name' });
    expect(classify('a/plant.composite.json', undefined, false)).toEqual({ kind: 'composite', via: 'name' });
  });

  it('recognises $schema first, for any format version', () => {
    expect(classify('x.sld.json', { $schema: SCHEMA_URLS.composite }, false)).toEqual({
      kind: 'composite',
      via: 'schema'
    });
    const v3 = 'https://adrisanchu.github.io/sld-kit/schema/diagram/v3.json';
    expect(classify('x.json', { $schema: v3 }, false)).toEqual({ kind: 'diagram', via: 'schema' });
    expect(classify('x.json', { $schema: 'https://example.com/diagram/v2.json' }, false)).toBeNull();
  });
});
