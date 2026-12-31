import { describe, it, expect } from 'vitest';
import type { ExternalAssetKind } from '@sld-kit/schema';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSvgExporter,
  DEMAND_LEAD_LENGTH,
  DiagramInstance,
  MapResolver,
  SLD_LAYOUT,
  Serializer,
  arrowheadPath,
  buildDocument,
  discoverFilterScopes,
  filterLayout,
  filterVisibility,
  applyFilter,
  hangingLabelLayout,
  rectContains,
  type SldDocument
} from '../src';

/** A one-bar child whose bays each feed one asset (feeder id = `${id}-${asset}` unless given). */
/** Two-winding assets only: a `transformer3w` feeder also needs its `branch`. */
type SimpleAsset = Exclude<ExternalAssetKind, 'transformer3w'>;

function child(id: string, feeders: { asset: SimpleAsset; label: string; fid?: string }[]) {
  return buildDocument({
    meta: { id, name: id },
    busbars: [{ label: 'BB', row: 1 }],
    bays: feeders.map((f, col) => ({
      col,
      positions: [
        {
          type: f.asset,
          row: 0,
          feeder: { asset: f.asset, label: f.label, direction: 'up', tap: 'above', id: f.fid ?? `${id}-${f.asset}` }
        }
      ]
    }))
  });
}

function composite(boxMode: boolean) {
  const north = child('north', [
    { asset: 'line', label: 'TO SOUTH', fid: 'tie' }, // auto-linked to south
    { asset: 'renewable', label: 'WIND FARM' },
    { asset: 'demand', label: 'LOAD' },
    { asset: 'reactor', label: 'R1' },
    { asset: 'machine', label: 'G1' },
    { asset: 'storage', label: 'BESS' },
    { asset: 'transformer', label: '132 kV' }, // a tie to a level that isn't here
    { asset: 'line', label: 'FAR AWAY' } // a line to somewhere that isn't here
  ]);
  const south = child('south', [{ asset: 'line', label: 'TO NORTH', fid: 'tie' }]);
  const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode, defaultRouting: 'orthogonal' });
  doc.addChild(DiagramInstance.of({ id: 'n', libraryId: 'north', x: 0, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 's', libraryId: 'south', x: 0, y: 600 }));
  doc.resolveChildren(new MapResolver(new Map([north, south].map((d) => [d.meta.id, Serializer.toJSON(d)]))));
  return doc;
}

describe('box view: hanging ties', () => {
  it('draws every hanging-asset feeder leaving its box, with glyph and label', () => {
    const layout = new CompositeLayoutEngine().layout(composite(true));
    expect(layout.hangers.map((h) => [h.connectionId, h.terminus?.key, h.label?.text])).toEqual([
      ['north-renewable', 'external:renewable', 'WIND FARM'],
      ['north-demand', 'external:demand', 'LOAD'],
      ['north-reactor', 'external:reactor', 'R1'],
      ['north-machine', 'external:machine', 'G1'],
      ['north-storage', 'external:storage', 'BESS'],
      ['north-transformer', 'external:transformer', '132 kV'],
      ['north-line', undefined, 'FAR AWAY'] // a line has no glyph
    ]);
    // The shared line is an auto-link instead.
    expect(layout.links.map((l) => l.connectionId)).toEqual(['tie']);
  });

  it('leaves from the feeder port (the snap target) and ends at the glyph', () => {
    const layout = new CompositeLayoutEngine().layout(composite(true));
    const h = layout.hangers.find((x) => x.asset === 'reactor')!;
    const tip = layout.snapTips.find((t) => t.instanceId === 'n' && t.connectionId === 'north-reactor')!;
    expect(h.points[0]).toEqual(tip.point);
    expect(h.terminus!.at).toEqual(h.points[h.points.length - 1]);
    expect(h.label!.at.y).toBeLessThan(h.terminus!.at.y); // an up lead: label above the glyph
    expect(layout.bounds.y).toBeLessThanOrEqual(h.label!.at.y - 12); // the label is inside the bounds
  });

  it('yields to a manual line on the same feeder', () => {
    const doc = composite(true);
    doc.addLine(
      new CompositeLine(
        'l-load',
        [
          { kind: 'anchor', instanceId: 'n', connectionId: 'north-demand' },
          { kind: 'point', x: 0, y: 0 }
        ],
        'demand'
      )
    );
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.hangers.map((h) => h.connectionId)).not.toContain('north-demand');
    expect(layout.lines.map((l) => l.line.id)).toEqual(['l-load']);
  });

  it('is box view only: detail view and expanded children draw their own feeders', () => {
    expect(new CompositeLayoutEngine().layout(composite(false)).hangers).toEqual([]);
    expect(new CompositeLayoutEngine().layout(composite(true), { expanded: ['n'] }).hangers).toEqual([]);
  });

  it('closes the lead with an asset that ends here, and carries on past a transformer to an arrowhead', () => {
    const { hangers, bounds } = new CompositeLayoutEngine().layout(composite(true));
    expect(hangers.filter((h) => h.arrow).map((h) => h.asset)).toEqual(['transformer', 'line']);
    const t = hangers.find((h) => h.asset === 'transformer')!;
    const [start, end] = t.points;
    // Straight up: port, glyph, end of the lead, arrow tip, label.
    expect([t.terminus!.at.x, end.x, t.arrow!.at.x]).toEqual([start.x, start.x, start.x]);
    expect(t.terminus!.at.y).toBeLessThan(start.y);
    expect(end.y).toBeLessThan(t.terminus!.at.y - SLD_LAYOUT.symbolSize / 2); // a visible stem after the glyph
    expect(t.arrow).toEqual({ at: { x: start.x, y: end.y - SLD_LAYOUT.arrowSize }, angle: -90 });
    expect(t.label!.at.y).toBeLessThan(t.arrow!.at.y);
    expect(bounds.y).toBeLessThanOrEqual(t.label!.at.y - SLD_LAYOUT.labelFontSize);
  });

  it('ends a line in an arrowhead, with its label beyond it', () => {
    const h = new CompositeLayoutEngine().layout(composite(true)).hangers.find((x) => x.asset === 'line')!;
    const [start, end] = h.points;
    expect(h.terminus).toBeUndefined();
    expect(start.y - end.y).toBe(DEMAND_LEAD_LENGTH + (h.stagger ?? 0));
    expect(h.arrow).toEqual({ at: { x: start.x, y: end.y - SLD_LAYOUT.arrowSize }, angle: -90 });
    expect(h.label!.at.y).toBeLessThan(h.arrow!.at.y);
  });

  it('keeps the label past the arrowhead when a zoom-aware view resizes it', () => {
    const t = new CompositeLayoutEngine().layout(composite(true)).hangers.find((h) => h.asset === 'transformer')!;
    expect(hangingLabelLayout(t)).toEqual(t.label);
    expect(hangingLabelLayout(t, 20)!.at).toEqual(t.label!.at); // an up lead: the baseline stays put
  });

  it('exports the ties office-safe', () => {
    const svg = new CompositeSvgExporter().export(composite(true));
    expect(svg).toContain('>WIND FARM<');
    expect(svg).toContain('V 8.6 L 14.9 13.2'); // the machine glyph's "M"
    expect(svg).toContain('>132 kV<');
    expect(svg).toContain('>FAR AWAY<');
    const { arrow } = new CompositeLayoutEngine().layout(composite(true)).hangers.find((h) => h.arrow)!;
    expect(svg).toContain(arrowheadPath(arrow!.at, arrow!.angle, SLD_LAYOUT.arrowSize));
    expect(svg).not.toContain('<marker');
    expect(svg).not.toContain('currentColor');
  });
});

/** Children side by side, 600 apart, each its own library entry. */
function row(...docs: SldDocument[]) {
  const doc = new CompositeDocument({ id: 'r', name: 'r', boxMode: true, defaultRouting: 'orthogonal' });
  docs.forEach((d, i) => doc.addChild(DiagramInstance.of({ id: d.meta.id, libraryId: d.meta.id, x: i * 600, y: 0 })));
  doc.resolveChildren(new MapResolver(new Map(docs.map((d) => [d.meta.id, Serializer.toJSON(d)]))));
  return doc;
}
const hanging = (doc: CompositeDocument) =>
  new CompositeLayoutEngine().layout(doc).hangers.map((h) => `${h.instanceId}/${h.connectionId}`);
const anchor = (instanceId: string, connectionId: string) => ({ kind: 'anchor' as const, instanceId, connectionId });

describe('box view: which feeders hang', () => {
  it('a transformer hangs until something joins its other side', () => {
    const a = child('a', [{ asset: 'transformer', label: 'T1', fid: 't1' }]);
    const b = child('b', [{ asset: 'transformer', label: 'T1', fid: 't1' }]);
    const c = child('c', [{ asset: 'transformer', label: 'T9', fid: 't9' }]);
    expect(hanging(row(a, c))).toEqual(['a/t1', 'c/t9']);
    expect(hanging(row(a, b))).toEqual([]); // auto-linked
    const drawn = row(a, c);
    drawn.addLine(new CompositeLine('l', [anchor('a', 't1'), anchor('c', 't9')], 'transformer'));
    expect(hanging(drawn)).toEqual([]);
    drawn.removeLine('l');
    expect(hanging(drawn)).toEqual(['a/t1', 'c/t9']);
  });

  it('draws one tie per transformer, so parallel ones can be counted', () => {
    const a = child('a', [
      { asset: 'transformer', label: 'T1 (20 kV)', fid: 't1' },
      { asset: 'transformer', label: 'T2 (20 kV)', fid: 't2' }
    ]);
    expect(hanging(row(a))).toEqual(['a/t1', 'a/t2']);
  });

  it('hangs the third child sharing an id: only the first two auto-link', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => child(id, [{ asset: 'transformer', label: 'T1', fid: 't1' }]));
    expect(hanging(row(a, b, c))).toEqual(['c/t1']);
  });

  it("a line on another child's feeder with the same id takes only that one", () => {
    const a = child('a', [{ asset: 'demand', label: 'LOAD', fid: 'dem' }]);
    const b = child('b', [{ asset: 'demand', label: 'LOAD', fid: 'dem' }]);
    const doc = row(a, b);
    doc.addLine(new CompositeLine('l', [anchor('a', 'dem'), { kind: 'point', x: 0, y: -300 }], 'demand'));
    expect(hanging(doc)).toEqual(['b/dem']);
  });

  it("a line that can't be drawn doesn't take its feeder", () => {
    const doc = row(child('a', [{ asset: 'demand', label: 'LOAD', fid: 'dem' }]));
    doc.addLine(new CompositeLine('l', [anchor('a', 'dem'), anchor('a', 'gone')], 'line'));
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.lines).toEqual([]);
    expect(layout.hangers.map((h) => h.connectionId)).toEqual(['dem']);
  });
});

describe('box view: hanging three-winding transformers', () => {
  const three = () =>
    buildDocument({
      meta: { id: 'w', name: 'W' },
      busbars: [{ label: 'BB', row: 1 }],
      bays: [
        {
          col: 0,
          positions: [
            {
              type: 'transformer',
              row: 0,
              feeder: {
                asset: 'transformer3w',
                label: '220 kV',
                direction: 'up',
                tap: 'above',
                id: 'main',
                branch: { id: 'third', label: '33 kV' }
              }
            }
          ]
        }
      ]
    });
  const end = (id: string, fid: string) => child(id, [{ asset: 'transformer', label: 'T', fid }]);
  const ties = (doc: CompositeDocument) =>
    new CompositeLayoutEngine()
      .layout(doc)
      .hangers.map((h) => [h.connectionId, h.terminus?.key, h.label?.text, !!h.arrow]);

  it('hangs once, labelled with both ends, when neither is taken', () => {
    expect(ties(row(three()))).toEqual([['main', 'external:transformer3w', '220 kV / 33 kV', true]]);
  });

  it('hangs only the free end when the other is taken', () => {
    expect(ties(row(three(), end('m', 'main')))).toEqual([['third', undefined, '33 kV', true]]);
    expect(ties(row(three(), end('t', 'third')))).toEqual([['main', undefined, '220 kV', true]]);
    expect(ties(row(three(), end('m', 'main'), end('t', 'third')))).toEqual([]);
  });

  it('shows its glyph once: the free end is a plain arrow when what takes the other draws it', () => {
    const drawn = (kind: 'transformer3w' | 'line') => {
      const doc = row(three(), child('m', [{ asset: 'transformer', label: 'T', fid: 'other' }]));
      doc.addLine(new CompositeLine('l', [anchor('w', 'main'), anchor('m', 'other')], kind));
      return doc;
    };
    expect(ties(drawn('transformer3w'))).toEqual([['third', undefined, '33 kV', true]]);
    // A plain line draws no glyph, so the free end does.
    expect(ties(drawn('line'))).toEqual([['third', 'external:transformer3w', '33 kV', true]]);
    // Cutting the line moves the glyph to the end that is left.
    const cut = filterLayout(new CompositeLayoutEngine().layout(drawn('transformer3w')), new Set(['w']));
    expect(cut.hangers.map((h) => [h.connectionId, h.terminus?.key])).toEqual([
      ['third', undefined],
      ['main', 'external:transformer3w']
    ]);
  });

  it('hangs once when a filter cuts both its ends', () => {
    const doc = row(three(), end('m', 'main'), end('t', 'third'));
    const cut = filterLayout(new CompositeLayoutEngine().layout(doc), new Set(['w']));
    expect(cut.hangers.map((h) => [h.connectionId, h.terminus?.key, h.label?.text])).toEqual([
      ['main', 'external:transformer3w', '220 kV / 33 kV']
    ]);
  });

  it('goes with its feeder when a filter hides it, whichever end hangs', () => {
    const layout = new CompositeLayoutEngine().layout(row(three(), end('m', 'main')));
    expect(layout.hangers.map((h) => h.connectionId)).toEqual(['third']);
    const scopes = discoverFilterScopes(layout, {
      builtIns: { position: [{ key: 'type', label: 'Type', value: ({ element }) => element.type }] }
    });
    const shown = applyFilter(layout, filterVisibility(layout, scopes, { type: ['line'] }));
    expect(shown.hangers).toEqual([]);
    expect(shown.snapTips).toEqual([]);
  });
});

describe('box view: auto-linked transformers', () => {
  const pair = (a: SimpleAsset, b: SimpleAsset) =>
    row(child('a', [{ asset: a, label: 'T1', fid: 't' }]), child('b', [{ asset: b, label: 'T1', fid: 't' }]));
  const engine = new CompositeLayoutEngine();

  it('the link carries the symbol the boxes do not draw, at its midpoint', () => {
    const [link] = engine.layout(pair('transformer', 'transformer')).links;
    expect(link.kind).toBe('transformer');
    expect(link.glyph!.key).toBe('external:transformer');
    expect(link.glyph!.at.x).toBeCloseTo((link.a.point.x + link.b.point.x) / 2);
    expect(engine.layout(pair('line', 'transformer')).links[0].glyph).toBeDefined(); // either end says so
    const plain = engine.layout(pair('line', 'line')).links[0];
    expect([plain.kind, plain.glyph]).toEqual([undefined, undefined]);
  });

  it('not in detail view, nor beside an opened drawing that shows it', () => {
    const doc = pair('transformer', 'transformer');
    expect(engine.layout(doc, { boxMode: false }).links[0].glyph).toBeUndefined();
    const opened = engine.layout(doc, { expanded: ['a'] }).links[0];
    expect([opened.kind, opened.glyph]).toEqual(['transformer', undefined]);
  });

  it('exports it, and becomes a transformer line when promoted', () => {
    const doc = pair('transformer', 'transformer');
    const circles = (svg: string) => svg.split(' r="6"').length - 1;
    expect(circles(new CompositeSvgExporter().export(doc))).toBe(2); // the two windings, once
    expect(circles(new CompositeSvgExporter().export(pair('line', 'line')))).toBe(0);
    expect(CompositeLine.fromLink(engine.layout(doc).links[0]).kind).toBe('transformer');
  });
});

describe('box view: crowded hanging transformers', () => {
  it('staggers glyph, arrowhead and label together, clear of the neighbours', () => {
    const crowded = child(
      'a',
      [1, 2, 3, 4].map((n) => ({ asset: 'transformer' as const, label: `Transformer ${n} (20 kV)`, fid: `t${n}` }))
    );
    const { hangers } = new CompositeLayoutEngine().layout(row(crowded));
    expect(hangers.some((h) => h.stagger)).toBe(true);
    for (const h of hangers) {
      const [start, tip] = [h.points[0], h.arrow!.at];
      expect(start.y - h.terminus!.at.y).toBeCloseTo(DEMAND_LEAD_LENGTH + (h.stagger ?? 0));
      expect(h.points[1].y - tip.y).toBeCloseTo(SLD_LAYOUT.arrowSize);
      expect(h.label!.at.y).toBeLessThan(tip.y);
      const fs = SLD_LAYOUT.labelFontSize;
      const w = h.label!.text.length * fs * 0.5;
      const x = h.label!.at.x - (h.label!.textAnchor === 'middle' ? w / 2 : h.label!.textAnchor === 'end' ? w : 0);
      const box = { x, y: h.label!.at.y - fs, width: w, height: fs };
      for (const o of hangers) {
        if (o === h) continue;
        expect(rectContains(box, o.arrow!.at), `${h.connectionId} label × ${o.connectionId} arrow`).toBe(false);
        expect(rectContains(box, o.terminus!.at), `${h.connectionId} label × ${o.connectionId} glyph`).toBe(false);
      }
    }
  });
});
