import { describe, expect, it } from 'vitest';
import { isUuid, uuidv5 } from '../src';

const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('uuidv5', () => {
  it('matches the reference vectors', () => {
    expect(uuidv5('www.example.com', DNS)).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
    expect(uuidv5('python.org', DNS)).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('handles names longer than one SHA-1 block and non-ASCII text', () => {
    const long = 'x'.repeat(200);
    expect(uuidv5(long, DNS)).toBe(uuidv5(long, DNS));
    expect(uuidv5(long, DNS)).not.toBe(uuidv5(`${long}y`, DNS));
    expect(isUuid(uuidv5('Subestación', DNS))).toBe(true);
  });

  it('rejects a namespace that is not a UUID', () => {
    expect(() => uuidv5('a', 'nope')).toThrow(TypeError);
  });
});
