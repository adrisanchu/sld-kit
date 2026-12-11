import { describe, expect, it } from 'vitest';
import { parseJson, parsePointer, pointerRange, setSchemaEdits } from '../src/json';

const TEXT = `{
  "meta": { "id": "m", "name": "x" },
  "elements": [
    { "id": "a", "to": { "id": "b" } },
    "plain"
  ],
  "a/b": 1
}`;

const { root } = parseJson(TEXT);
const marked = (pointer: string) => {
  const r = pointerRange(root, pointer);
  return TEXT.slice(r.offset, r.offset + r.length);
};

describe('parsePointer', () => {
  it('unescapes RFC 6901 segments', () => {
    expect(parsePointer('')).toEqual([]);
    expect(parsePointer('/a~1b/~0c/0')).toEqual(['a/b', '~c', '0']);
  });
});

describe('pointerRange', () => {
  it('marks the key of a property value', () => {
    expect(marked('/meta/name')).toBe('"name"');
    expect(marked('/elements/0/to/id')).toBe('"id"');
    expect(marked('/a~1b')).toBe('"a/b"');
  });

  it('marks only the opening bracket of a container array item, and a primitive item whole', () => {
    const r = pointerRange(root, '/elements/0');
    expect(TEXT[r.offset]).toBe('{');
    expect(r.length).toBe(1);
    expect(marked('/elements/1')).toBe('"plain"');
  });

  it('falls back to the closest existing ancestor', () => {
    expect(marked('/meta/missing')).toBe('"meta"');
    expect(marked('/elements/9/id')).toBe('"elements"');
  });

  it('marks the first character for the whole document', () => {
    expect(pointerRange(root, '')).toEqual({ offset: 0, length: 1 });
    expect(pointerRange(undefined, '/x')).toEqual({ offset: 0, length: 0 });
  });

  it('gives no value for text with syntax errors', () => {
    expect(parseJson('{ "a": 1, }').value).toBeUndefined();
    expect(parseJson('{ "a": 1 }').value).toEqual({ a: 1 });
  });
});

describe('setSchemaEdits', () => {
  const apply = (text: string) =>
    setSchemaEdits(text, 'https://x/v2.json')
      .sort((a, b) => b.offset - a.offset)
      .reduce((t, e) => t.slice(0, e.offset) + e.content + t.slice(e.offset + e.length), text);

  it('inserts $schema first, with the file indentation', () => {
    expect(apply('{\n    "version": 2\n}')).toBe('{\n    "$schema": "https://x/v2.json",\n    "version": 2\n}');
    expect(apply('{\n\t"version": 2\n}')).toBe('{\n\t"$schema": "https://x/v2.json",\n\t"version": 2\n}');
  });

  it('replaces an existing $schema', () => {
    expect(apply('{\n  "version": 2,\n  "$schema": "old"\n}')).toBe(
      '{\n  "version": 2,\n  "$schema": "https://x/v2.json"\n}'
    );
  });
});
