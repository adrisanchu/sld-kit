import { describe, expect, it } from 'vitest';
import {
  COMPOSITE_RULES,
  DIAGRAM_RULES,
  DuplicateIdError,
  SldParseError,
  checkComposite,
  checkDiagram,
  jsonPointer,
  validateDiagram
} from '../src';

const meta = { id: 'doc', name: 'Example' };

/** A small valid diagram: one bar, one bay, wired. */
function diagram() {
  return {
    version: 2,
    meta: { ...meta },
    grid: { rows: 2, cols: 1 },
    elements: [
      { id: 'bb', kind: 'busbar', label: 'BB1', row: 0 },
      { id: 'p', kind: 'position', label: 'L1', type: 'line', row: 1, col: 0 },
      {
        id: 'c',
        kind: 'connection',
        label: '',
        from: { kind: 'element', id: 'p' },
        to: { kind: 'element', id: 'bb' }
      }
    ] as Record<string, unknown>[]
  };
}

function composite() {
  return {
    version: 2,
    kind: 'composite',
    meta: { ...meta },
    children: [{ id: 'c1', libraryId: 'lib', x: 0, y: 0, angleDeg: 0 }] as Record<string, unknown>[],
    lines: [
      {
        id: 'l1',
        vertices: [
          { kind: 'point', x: 0, y: 0 },
          { kind: 'point', x: 10, y: 0 }
        ]
      }
    ] as Record<string, unknown>[]
  };
}

const codes = (r: { errors: SldParseError[] }) => r.errors.map((e) => [e.code, e.path]);

describe('rule catalogue', () => {
  it('has unique, well-formed codes', () => {
    for (const [rules, prefix] of [
      [DIAGRAM_RULES, 'D'],
      [COMPOSITE_RULES, 'C']
    ] as const) {
      const all = rules.map((r) => r.code);
      expect(new Set(all).size).toBe(all.length);
      for (const code of all) expect(code).toMatch(new RegExp(`^${prefix}\\d{3}$`));
    }
  });
});

describe('diagram errors carry a code and a JSON path', () => {
  it('accepts the valid fixture', () => {
    expect(checkDiagram(diagram())).toEqual({ ok: true, errors: [] });
  });

  it('points at the document, version, meta and grid', () => {
    expect(codes(checkDiagram([]))).toEqual([['D001', '']]);
    expect(codes(checkDiagram({ ...diagram(), version: '2' }))).toEqual([['D002', '/version']]);
    expect(codes(checkDiagram({ ...diagram(), version: 9 }))).toEqual([['D003', '/version']]);
    expect(codes(checkDiagram({ ...diagram(), version: 0 }))).toEqual([['D004', '/version']]);
    expect(codes(checkDiagram({ ...diagram(), meta: { id: '', name: 1 } }))).toEqual([
      ['D011', '/meta/id'],
      ['D012', '/meta/name']
    ]);
    expect(codes(checkDiagram({ ...diagram(), grid: { rows: -1, cols: 1 } }))).toEqual([['D021', '/grid']]);
  });

  it('points into the element list', () => {
    const doc = diagram();
    doc.elements[1] = { ...doc.elements[1], id: 'bb', row: 0 };
    expect(codes(checkDiagram(doc))).toEqual([
      ['D041', '/elements/1/id'],
      ['D065', '/elements/1/row'],
      ['D090', '/elements/2/from/id'] // the connection still points at the renamed `p`
    ]);
  });

  it('points into connection endpoints', () => {
    const doc = diagram();
    doc.elements[2] = {
      ...doc.elements[2],
      from: { kind: 'element', id: 'ghost' },
      to: { kind: 'external', asset: 'line', label: 'F', direction: 'sideways', branch: { id: 'b', label: '' } }
    };
    expect(codes(checkDiagram(doc))).toEqual([
      ['D075', '/elements/2/to/direction'],
      ['D080', '/elements/2/to/branch'],
      ['D090', '/elements/2/from/id']
    ]);
  });

  it('keeps the first error as the thrown one, unchanged', () => {
    const doc = diagram();
    doc.elements[2] = { ...doc.elements[2], to: { kind: 'element', id: 'ghost' } };
    expect(() => validateDiagram(doc)).toThrowError('Connection c: references missing element ghost');
    try {
      validateDiagram(doc);
    } catch (e) {
      expect(e).toBeInstanceOf(SldParseError);
      expect((e as SldParseError).code).toBe('D090');
      expect((e as SldParseError).path).toBe('/elements/2/to/id');
    }
  });
});

describe('composite errors carry a code and a JSON path', () => {
  it('accepts the valid fixture', () => {
    expect(checkComposite(composite())).toEqual({ ok: true, errors: [] });
  });

  it('points into children, port pins and line vertices', () => {
    const doc = composite();
    doc.children.push({ id: 'c1', libraryId: 'lib', x: 0, y: 0, angleDeg: 0, portDirections: { 'a/b': 'north' } });
    doc.lines[0] = { id: 'l1', vertices: [{ kind: 'point', x: 0, y: 0 }, { kind: 'arc' }] };
    expect(codes(checkComposite(doc))).toEqual([
      ['C022', '/children/1/id'],
      ['C028', '/children/1/portDirections/a~1b'],
      ['C051', '/lines/0/vertices/1/kind']
    ]);
  });

  it('flags a non-composite', () => {
    expect(codes(checkComposite({ ...composite(), kind: 'diagram' }))).toEqual([['C004', '/kind']]);
  });
});

describe('error classes', () => {
  it('defaults DuplicateIdError to D041 and keeps its ids', () => {
    const e = new DuplicateIdError(['a', 'b']);
    expect(e.code).toBe('D041');
    expect(e.ids).toEqual(['a', 'b']);
    expect(new DuplicateIdError(['x'], 'Duplicate line id: x', { code: 'C042' }).code).toBe('C042');
  });

  it('leaves code and path unset outside validation', () => {
    const e = new SldParseError('Not a zip file');
    expect(e.code).toBeUndefined();
    expect(e.path).toBeUndefined();
    expect(Object.keys(e)).not.toContain('code');
  });

  it('escapes JSON Pointer segments', () => {
    expect(jsonPointer('children', 0, 'portDirections', 'a/b~c')).toBe('/children/0/portDirections/a~1b~0c');
  });
});
