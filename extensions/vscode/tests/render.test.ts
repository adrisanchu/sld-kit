import { MapResolver, type SldDocumentJson } from '@sld-kit/core';
import { describe, expect, it } from 'vitest';
import { parseJson } from '../src/json';
import { render } from '../src/render';
import { fixtures } from './fixtures';

const diagrams = fixtures
  .filter((f) => f.valid && f.kind === 'diagram')
  .map((f) => parseJson(f.text).value as SldDocumentJson);
const library = new MapResolver(new Map(diagrams.map((d) => [d.meta.id, d])));
const empty = new MapResolver(new Map());

describe('render', () => {
  it('renders every valid conformance file', () => {
    for (const f of fixtures.filter((f) => f.valid)) {
      const result = render(parseJson(f.text).value, f.kind, library);
      expect(result.errors, f.file).toEqual([]);
      expect(result.svg, f.file).toMatch(/^<svg[\s>]/);
      expect(result.unresolved, f.file).toEqual([]);
    }
  });

  it('lists every validation error instead of rendering an invalid file', () => {
    const f = fixtures.find((f) => f.file.includes('D090'))!;
    const result = render(parseJson(f.text).value, 'diagram', empty);
    expect(result.svg).toBeNull();
    expect(result.errors).toHaveLength(f.codes.length);
    expect(result.errors[0]).toMatch(/^D090 \/\S+: /);
  });

  it('renders unresolved composite children as placeholders and names them', () => {
    const f = fixtures.find((f) => f.file === 'composite/valid/south-west.json')!;
    const result = render(parseJson(f.text).value, 'composite', empty);
    expect(result.svg).toMatch(/^<svg[\s>]/);
    expect(result.unresolved.sort()).toEqual(['south-400', 'west-400']);
  });

  it('switches a composite between detail and box view', () => {
    const f = fixtures.find((f) => f.file === 'composite/valid/south-west.json')!;
    const value = parseJson(f.text).value;
    const detail = render(value, 'composite', library, { boxMode: false });
    const box = render(value, 'composite', library, { boxMode: true });
    expect(detail.boxMode).toBe(false);
    expect(box.boxMode).toBe(true);
    expect(box.svg).not.toBe(detail.svg);
  });
});
