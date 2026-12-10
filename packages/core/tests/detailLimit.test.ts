import { describe, it, expect } from 'vitest';
import type { ExternalDirection } from '@sld-kit/schema';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSvgExporter,
  DiagramInstance,
  MapResolver,
  Serializer,
  buildDocument
} from '../src';

/** A one-bar substation with one feeder per entry (`id → side`). */
function sub(id: string, feeders: Record<string, ExternalDirection>) {
  return buildDocument({
    meta: { id, name: id },
    busbars: [{ label: 'BB', row: 0 }],
    bays: Object.entries(feeders).map(([fid, direction], col) => ({
      col,
      positions: [{ type: 'line' as const, row: 1, feeder: { asset: 'line' as const, label: fid, direction, id: fid } }]
    }))
  });
}

/**
 * Five substations in a row, detail view: A–B and C–D joined by lines, and A
 * and E sharing the feeder `ae` (an auto-link).
 */
function grid() {
  const docs = {
    a: sub('a', { ab: 'right', ae: 'down' }),
    b: sub('b', { ab: 'left' }),
    c: sub('c', { cd: 'right' }),
    d: sub('d', { cd: 'left' }),
    e: sub('e', { ae: 'up' })
  };
  const doc = new CompositeDocument({ id: 'g', name: 'g', boxMode: false, defaultRouting: 'orthogonal' });
  Object.keys(docs).forEach((id, i) => doc.addChild(DiagramInstance.of({ id, libraryId: id, x: i * 1500, y: 0 })));
  const anchor = (instanceId: string, connectionId: string) => ({ kind: 'anchor' as const, instanceId, connectionId });
  doc.addLine(new CompositeLine('ab', [anchor('a', 'ab'), anchor('b', 'ab')]));
  doc.addLine(new CompositeLine('cd', [anchor('c', 'cd'), anchor('d', 'cd')]));
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

const ids = (xs: { instance: { id: string } }[]) => xs.map((c) => c.instance.id);

describe('detail view limit (maxDetailChildren)', () => {
  it('lays out detail view up to the limit, and box view beyond it', () => {
    const doc = grid();
    const within = new CompositeLayoutEngine(undefined, undefined, undefined, { maxDetailChildren: 5 }).layout(doc);
    expect(within.boxMode).toBe(false);
    expect(within.detailLimited).toBeUndefined();
    const beyond = new CompositeLayoutEngine(undefined, undefined, undefined, { maxDetailChildren: 4 }).layout(doc);
    expect(beyond.boxMode).toBe(true);
    expect(beyond.detailLimited).toBe(true);
    expect(beyond.hangers.length + beyond.lines.length).toBeGreaterThan(0);
  });

  it('counts only the shown children', () => {
    const engine = new CompositeLayoutEngine(undefined, undefined, undefined, { maxDetailChildren: 2 });
    expect(engine.layout(grid()).detailLimited).toBe(true);
    const two = engine.layout(grid(), { visible: ['a', 'b'] });
    expect(two.boxMode).toBe(false);
    expect(two.detailLimited).toBeUndefined();
  });

  it('defaults to 100', () => {
    expect(new CompositeLayoutEngine().layout(grid()).boxMode).toBe(false);
  });
});

describe('layout of a shown subset (visible)', () => {
  it('detail view lays out only the shown children, and only their lines', () => {
    const layout = new CompositeLayoutEngine().layout(grid(), { visible: ['a', 'b', 'c'] });
    expect(ids(layout.children)).toEqual(['a', 'b', 'c']);
    expect(layout.lines.map((l) => l.line.id)).toEqual(['ab']); // cd touches the hidden D
    expect(layout.links).toEqual([]); // ae's other end, E, is hidden
  });

  it('box view lays everything out (the view hides the rest in place)', () => {
    const layout = new CompositeLayoutEngine().layout(grid(), { boxMode: true, visible: ['a', 'b'] });
    expect(layout.boxMode).toBe(true);
    expect(ids(layout.children)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('a line touching a hidden child still claims its feeder: no auto-link replaces it', () => {
    // F also carries A's line feeder `ab`: the A–B line claims that id, so A and
    // F never auto-link — hiding B (and with it the line) must not change that.
    const doc = grid();
    doc.addChild(DiagramInstance.of({ id: 'f', libraryId: 'f', x: 0, y: 1500 }));
    doc.getChild('f')!.resolve(new MapResolver(new Map([['f', Serializer.toJSON(sub('f', { ab: 'up' }))]])));
    expect(doc.allChildren().every((c) => c.resolved)).toBe(true);
    const all = new CompositeLayoutEngine().layout(doc);
    expect(all.links.map((l) => l.connectionId)).not.toContain('ab');
    const shown = new CompositeLayoutEngine().layout(doc, { visible: ['a', 'f'] });
    expect(shown.lines).toEqual([]);
    expect(shown.links.map((l) => l.connectionId)).not.toContain('ab');
  });

  it('boxMode overrides the document for one pass', () => {
    const doc = grid();
    expect(new CompositeLayoutEngine().layout(doc, { boxMode: true }).boxMode).toBe(true);
    expect(doc.meta.boxMode).toBe(false);
  });

  it('the exporter draws the view the layout came out as', () => {
    const doc = grid();
    const limited = new CompositeLayoutEngine(undefined, undefined, undefined, { maxDetailChildren: 2 });
    const svg = new CompositeSvgExporter(limited).export(doc);
    // Boxes: each child's name centred in its box, no bus bar label "BB".
    expect(svg).not.toContain('>BB<');
    const detail = new CompositeSvgExporter(new CompositeLayoutEngine()).export(doc);
    expect(detail).toContain('>BB<');
  });
});
