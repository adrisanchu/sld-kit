import { describe, it, expect } from 'vitest';
import {
  COMPOSITE_SCHEMA_VERSION,
  DEFAULT_LINE_NAME_PLACEMENT,
  LABEL_ANCHORS,
  LINE_NAME_ALONGS,
  LINE_NAME_ORIENTATIONS,
  LINE_NAME_SIDES,
  type ExternalDirection,
  type LineNamePlacement,
  type SldDocumentJson
} from '@sld-kit/schema';
import {
  Serializer,
  CompositeSerializer,
  CompositeLayoutEngine,
  CompositeSvgExporter,
  OrthogonalRouter,
  Position,
  lineFormat,
  SWITCH_OPEN_CONNECTION_FORMAT,
  BOX_SIZE,
  BOX_SECTION_GAP,
  sectionWorldCorners,
  CompositeLine,
  chordFrame,
  CommandStack,
  TransformChildCommand,
  SetChildLabelCommand,
  AddLineCommand,
  UpdateLineKindCommand,
  SetLineDataCommand,
  SetLineNameCommand,
  RemoveLineCommand,
  LINE_NAME_OFFSET,
  placeLineName,
  readableAngle,
  pointAtFraction,
  roomyPointAtFraction,
  lineNameLayout,
  lineNameFitSize,
  fittedLineNameSize,
  readableLineNameSize,
  LINE_NAME_FONT_SIZE,
  LINE_NAME_MAX_LINE_FRACTION,
  LINE_NAME_MIN_SCALE,
  SetBoxModeCommand,
  SetPortDirectionCommand,
  SetAutoFacingCommand,
  facingSide,
  orthogonalizePolyline,
  DiagramInstance,
  buildDocument,
  newId,
  resolveNameLabelLayout,
  MapResolver,
  Transform2D,
  linkConnections,
  lineConnections,
  CompositeDocument,
  type SldElement,
  type CompositeLayout,
  type BoxSectionsResolver,
  type Point
} from '../src';
import {
  buildSouth400,
  buildSouth220,
  buildWest400,
  buildSouthComposite,
  buildSouthCompositeWithLine,
  buildSouthWestComposite,
  SOUTH_400_ID,
  SOUTH_220_ID,
  WEST_400_ID,
  SOUTH_WEST_1,
  SOUTH_WEST_2,
  HV_INSTANCE_ID,
  MV_INSTANCE_ID,
  SHARED_LINK_ID
} from './fixtures';

const cycle = (v: unknown) => JSON.parse(JSON.stringify(v));

function resolver() {
  const docs = new Map<string, SldDocumentJson>([
    [SOUTH_400_ID, Serializer.toJSON(buildSouth400())],
    [SOUTH_220_ID, Serializer.toJSON(buildSouth220())]
  ]);
  return new MapResolver(docs);
}

describe('CompositeSerializer', () => {
  it('roundtrips (kind + version stable)', () => {
    const doc = buildSouthComposite();
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.kind).toBe('composite');
    expect(json1.version).toBe(COMPOSITE_SCHEMA_VERSION);
    const json2 = CompositeSerializer.toJSON(CompositeSerializer.fromJSON(cycle(json1)));
    expect(json2).toEqual(json1);
  });

  it('rejects a non-composite document', () => {
    expect(() => CompositeSerializer.fromJSON({ version: 1, kind: 'diagram', meta: {}, children: [] })).toThrow(
      /not a composite/
    );
  });

  it('roundtrips manual lines (point + anchor vertices)', () => {
    const doc = buildSouthCompositeWithLine();
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.version).toBe(COMPOSITE_SCHEMA_VERSION);
    expect(json1.lines).toHaveLength(1);
    expect(json1.lines[0].vertices).toHaveLength(3);
    const json2 = CompositeSerializer.toJSON(CompositeSerializer.fromJSON(cycle(json1)));
    expect(json2).toEqual(json1);
  });

  it('roundtrips a manual line with a rel bend', () => {
    const doc = buildSouthComposite();
    doc.addLine(
      new CompositeLine('rel-line', [
        { kind: 'anchor', instanceId: doc.allChildren()[0].id, connectionId: SHARED_LINK_ID },
        { kind: 'rel', t: 0.5, ox: 12, oy: -8 },
        { kind: 'anchor', instanceId: doc.allChildren()[1].id, connectionId: SHARED_LINK_ID }
      ])
    );
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.lines[0].vertices[1]).toEqual({ kind: 'rel', t: 0.5, ox: 12, oy: -8 });
    const json2 = CompositeSerializer.toJSON(CompositeSerializer.fromJSON(cycle(json1)));
    expect(json2).toEqual(json1);
  });

  it('rejects a rel vertex with non-finite coordinates', () => {
    const bad = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [],
      lines: [
        {
          id: 'l',
          vertices: [
            { kind: 'rel', t: 0.5, ox: 1, oy: 2 },
            { kind: 'rel', t: 0.5, ox: NaN, oy: 0 }
          ]
        }
      ]
    };
    expect(() => CompositeSerializer.fromJSON(bad)).toThrow(/invalid rel vertex/);
  });

  it('defaults label placement when a child omits it', () => {
    const doc = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [{ id: 'c', libraryId: 'lib', x: 0, y: 0, angleDeg: 0 }],
      lines: []
    };
    const json = CompositeSerializer.toJSON(CompositeSerializer.fromJSON(doc));
    expect(json.children[0].labelAnchor).toBe('top-left');
    expect(json.children[0].labelDirection).toBe(0);
  });

  it('roundtrips a non-default label placement', () => {
    const doc = buildSouthComposite();
    const child = doc.allChildren()[0];
    doc.setChildLabel(child.id, 'bottom-right', 90);
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.children[0].labelAnchor).toBe('bottom-right');
    expect(json1.children[0].labelDirection).toBe(90);
    const json2 = CompositeSerializer.toJSON(CompositeSerializer.fromJSON(cycle(json1)));
    expect(json2).toEqual(json1);
  });

  it('rejects a line with fewer than two vertices', () => {
    const bad = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [],
      lines: [{ id: 'l', vertices: [{ kind: 'point', x: 0, y: 0 }] }]
    };
    expect(() => CompositeSerializer.fromJSON(bad)).toThrow(/at least two vertices/);
  });
});

describe('CompositeLayoutEngine — manual lines', () => {
  it('resolves anchored ends to each child external connection tip', () => {
    const engine = new CompositeLayoutEngine();
    const withLine = buildSouthCompositeWithLine();
    withLine.resolveChildren(resolver());
    const layout = engine.layout(withLine);
    const [line] = layout.lines;
    expect(line.points).toHaveLength(3);
    // Each anchored end lands exactly on its child's connection tip — the same
    // point the auto-link would use (both go through externalTip). Comparing
    // within one composite keeps this independent of the fixture's transforms.
    const tipOf = (instanceId: string) =>
      layout.snapTips.find((t) => t.instanceId === instanceId && t.connectionId === SHARED_LINK_ID)!.point;
    expect(line.points[0]).toEqual(tipOf(HV_INSTANCE_ID));
    expect(line.points[2]).toEqual(tipOf(MV_INSTANCE_ID));
  });

  it('suppresses the auto-link for a connection id claimed by a manual line', () => {
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(resolver());
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.links.some((l) => l.connectionId === SHARED_LINK_ID)).toBe(false);
    expect(layout.lines).toHaveLength(1);
  });

  it('anchored ends follow their child; free bends stay put', () => {
    const engine = new CompositeLayoutEngine();
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(resolver());
    const before = engine.layout(doc).lines[0];

    const stack = new CommandStack<CompositeDocument>();
    stack.execute(
      new TransformChildCommand(
        'Move diagram',
        HV_INSTANCE_ID,
        { x: 0, y: 0, angleDeg: 90 },
        { x: 120, y: 0, angleDeg: 90 }
      ),
      doc
    );
    const moved = engine.layout(doc).lines[0];
    // The HV-anchored end shifted with the child; the free bend did not.
    expect(moved.points[0]).not.toEqual(before.points[0]);
    expect(moved.points[0].x).toBeCloseTo(before.points[0].x + 120, 6);
    expect(moved.points[1]).toEqual({ x: 250, y: 400 });

    stack.undo(doc);
    expect(engine.layout(doc).lines[0].points[0]).toEqual(before.points[0]);
  });

  it('resolves a rel bend to the same world point as the equivalent free bend', () => {
    const engine = new CompositeLayoutEngine();
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(resolver());
    const before = engine.layout(doc).lines[0]; // point bend at index 1
    const [a, , b] = before.points;
    const rel = chordFrame(a, b)!.toRel(before.points[1]);

    // Same line, but the free bend is now stored relative to the anchor chord.
    doc.setLineVertices('line-1', [
      { kind: 'anchor', instanceId: HV_INSTANCE_ID, connectionId: SHARED_LINK_ID },
      { kind: 'rel', ...rel },
      { kind: 'anchor', instanceId: MV_INSTANCE_ID, connectionId: SHARED_LINK_ID }
    ]);
    const resolved = engine.layout(doc).lines[0];
    expect(resolved.points[1].x).toBeCloseTo(before.points[1].x, 6);
    expect(resolved.points[1].y).toBeCloseTo(before.points[1].y, 6);
  });

  it('a rel bend follows the endpoints, translating rigidly without rotating', () => {
    const engine = new CompositeLayoutEngine();
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(resolver());
    const seed = engine.layout(doc).lines[0];
    const rel = chordFrame(seed.points[0], seed.points[2])!.toRel(seed.points[1]);
    doc.setLineVertices('line-1', [
      { kind: 'anchor', instanceId: HV_INSTANCE_ID, connectionId: SHARED_LINK_ID },
      { kind: 'rel', ...rel },
      { kind: 'anchor', instanceId: MV_INSTANCE_ID, connectionId: SHARED_LINK_ID }
    ]);
    const before = engine.layout(doc).lines[0];

    // Move BOTH children by the same delta: the whole line (anchors + bend) must
    // translate rigidly by that delta — a `point` bend would have stayed put, and
    // a similarity mapping would have swung the bend around the tilted chord.
    const dx = 120;
    const dy = -45;
    doc.setChildTransform(HV_INSTANCE_ID, 0 + dx, 0 + dy, 90); // HV starts at (0,0,90)
    doc.setChildTransform(MV_INSTANCE_ID, 400 + dx, 60 + dy, 90); // MV starts at (400,60,90)
    const after = engine.layout(doc).lines[0];
    for (let i = 0; i < 3; i++) {
      expect(after.points[i].x).toBeCloseTo(before.points[i].x + dx, 6);
      expect(after.points[i].y).toBeCloseTo(before.points[i].y + dy, 6);
    }
  });

  it('drops a rel bend when the line lacks two resolvable anchors (no chord)', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    doc.addLine(
      new CompositeLine('one-anchor', [
        { kind: 'anchor', instanceId: doc.allChildren()[0].id, connectionId: SHARED_LINK_ID },
        { kind: 'rel', t: 0.5, ox: 20, oy: -10 },
        { kind: 'point', x: 900, y: 900 }
      ])
    );
    const line = new CompositeLayoutEngine().layout(doc).lines.find((l) => l.line.id === 'one-anchor')!;
    // The rel bend is dropped (one anchor → no frame); the anchor tip and the
    // absolute point remain, so the line still renders with two points.
    expect(line.points).toHaveLength(2);
    expect(line.points).toContainEqual({ x: 900, y: 900 });
  });

  it('drops unresolvable anchors and omits a line with fewer than two points', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    doc.addLine(
      new CompositeLine('dangling', [
        { kind: 'anchor', instanceId: 'missing-a', connectionId: 'nope' },
        { kind: 'anchor', instanceId: 'missing-b', connectionId: 'nope' }
      ])
    );
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.lines).toHaveLength(0);
  });

  it('exposes external connection tips for snap/convert targets', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.snapTips.some((t) => t.connectionId === SHARED_LINK_ID)).toBe(true);
  });
});

describe('CompositeLayoutEngine', () => {
  it('auto-links children by shared external connection id', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.children).toHaveLength(2);
    expect(layout.links.map((l) => l.connectionId)).toContain(SHARED_LINK_ID);
  });

  it('leaves an unresolved child as a placeholder (no crash)', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(new MapResolver(new Map())); // resolves nothing
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.children.every((c) => c.layout === null)).toBe(true);
    expect(layout.links).toHaveLength(0);
  });

  it('labels each child with its resolved meta.name at the frame top-left', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const layout = new CompositeLayoutEngine().layout(doc);
    const hv = layout.children.find((c) => c.instance.libraryId === SOUTH_400_ID)!;
    expect(hv.name).toBe('South 400 kV');
    // Anchor is the top-left frame corner plus a small inset (child-local).
    expect(hv.nameLabel.x).toBeGreaterThan(hv.frame.x);
    expect(hv.nameLabel.y).toBeGreaterThan(hv.frame.y);
    expect(hv.nameLabel.x).toBeLessThan(hv.frame.x + hv.frame.width);
  });

  it('falls back to the libraryId when the child is unresolved', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(new MapResolver(new Map()));
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(layout.children.map((c) => c.name)).toContain(SOUTH_400_ID);
  });

  it('places the name label at the chosen slot', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const child = doc.allChildren()[0];
    doc.setChildTransform(child.id, child.x, child.y, 0); // angle 0 isolates slot placement from the fixture's rotation
    doc.setChildLabel(child.id, 'bottom-right', 0);
    const c = new CompositeLayoutEngine().layout(doc).children.find((x) => x.instance.id === child.id)!;
    expect(c.nameLabel.textAnchor).toBe('end');
    // Bottom slot sits in the lower half of the frame.
    expect(c.nameLabel.y).toBeGreaterThan(c.frame.y + c.frame.height / 2);
  });

  it('adds labelDirection into the label rotation', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const child = doc.allChildren()[0];
    doc.setChildTransform(child.id, child.x, child.y, 0); // angle 0 isolates direction
    doc.setChildLabel(child.id, 'top-left', 90); // 0 + flip(0+90)=0 → 90
    const c = new CompositeLayoutEngine().layout(doc).children.find((x) => x.instance.id === child.id)!;
    expect(c.nameLabel.rotation).toBe(90);
  });

  it('flips the label 180 so it never reads upside-down', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const child = doc.allChildren()[0];
    doc.setChildTransform(child.id, child.x, child.y, 180); // upside-down half
    doc.setChildLabel(child.id, 'top-left', 0); // 0 + flip(180)=180
    const c = new CompositeLayoutEngine().layout(doc).children.find((x) => x.instance.id === child.id)!;
    expect(c.nameLabel.rotation).toBe(180);
  });
});

describe('SetChildLabelCommand', () => {
  it('sets and undoes a child label placement', () => {
    const doc = buildSouthComposite();
    const child = doc.allChildren()[0];
    const stack = new CommandStack<CompositeDocument>();
    const before = { anchor: child.labelAnchor, direction: child.labelDirection };
    stack.execute(new SetChildLabelCommand(child.id, before, { anchor: 'bottom-center', direction: 270 }), doc);
    expect(child.labelAnchor).toBe('bottom-center');
    expect(child.labelDirection).toBe(270);
    stack.undo(doc);
    expect(child.labelAnchor).toBe(before.anchor);
    expect(child.labelDirection).toBe(before.direction);
  });

  it('normalizes an off-quarter direction to the nearest quarter turn', () => {
    const doc = buildSouthComposite();
    const child = doc.allChildren()[0];
    doc.setChildLabel(child.id, 'top-left', 100);
    expect(child.labelDirection).toBe(90);
    expect(LABEL_ANCHORS).toContain(child.labelAnchor);
  });

  it('keeps the label anchor inside the frame for every slot, direction and tilt', () => {
    const frame = { x: 0, y: 0, width: 360, height: 240 };
    for (const anchor of LABEL_ANCHORS) {
      for (const direction of [0, 90, 180, 270]) {
        // Sample tilts including the ones that trip the readability flip.
        for (const angleDeg of [0, 20, 90, 135, 200, 340]) {
          const { x, y } = resolveNameLabelLayout(frame, anchor, direction, angleDeg);
          expect(x).toBeGreaterThanOrEqual(frame.x);
          expect(x).toBeLessThanOrEqual(frame.x + frame.width);
          expect(y).toBeGreaterThanOrEqual(frame.y);
          expect(y).toBeLessThanOrEqual(frame.y + frame.height);
        }
      }
    }
  });
});

describe('DiagramInstance.of', () => {
  it('fills constructor defaults (fresh id, origin, no rotation, top-left label)', () => {
    const inst = DiagramInstance.of({ libraryId: 'lib-x' });
    expect(inst.libraryId).toBe('lib-x');
    expect(inst.id).toBeTruthy();
    expect([inst.x, inst.y, inst.angleDeg]).toEqual([0, 0, 0]);
    expect(inst.labelAnchor).toBe('top-left');
    expect(inst.labelDirection).toBe(0);
  });

  it('places a child with an explicit label anchor + direction in one pass', () => {
    const inst = DiagramInstance.of({
      id: 'inst-a',
      libraryId: 'lib-x',
      x: 10,
      y: 20,
      angleDeg: 90,
      label: { anchor: 'center-left', direction: 90 }
    });
    expect(inst.id).toBe('inst-a');
    expect([inst.x, inst.y, inst.angleDeg]).toEqual([10, 20, 90]);
    expect(inst.labelAnchor).toBe('center-left');
    expect(inst.labelDirection).toBe(90);
  });

  it('normalizes an off-quarter label direction', () => {
    const inst = DiagramInstance.of({ libraryId: 'lib-x', label: { anchor: 'top-right', direction: 100 } });
    expect(inst.labelDirection).toBe(90);
  });

  it('roundtrips the label through toJSON/fromJSON', () => {
    const inst = DiagramInstance.of({ libraryId: 'lib-x', label: { anchor: 'bottom-center', direction: 270 } });
    const back = DiagramInstance.fromJSON(cycle(inst.toJSON()));
    expect(back.labelAnchor).toBe('bottom-center');
    expect(back.labelDirection).toBe(270);
  });
});

describe('CompositeSvgExporter', () => {
  it('exports a PowerPoint-safe SVG for a resolved composite', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<foreignObject');
    expect(svg.startsWith('<svg')).toBe(true);
  });

  it('renders a manual line as a plain path and stays Office-safe', () => {
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(resolver());
    const svg = new CompositeSvgExporter().export(doc);
    // The free bend vertex {250,400} lands verbatim in the line path's `d`.
    expect(svg).toContain('250 400');
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('<foreignObject');
  });

  it('renders each child diagram name into the export', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).toContain('South 400 kV');
    expect(svg).toContain('South 220 kV');
  });

  it('renders the libraryId as the name for an unresolved child', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(new MapResolver(new Map()));
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).toContain(SOUTH_400_ID);
  });

  it('renders the diagram name bold and stays Office-safe', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).toContain('font-weight="700"');
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<style');
  });

  // A consumer-side resolver: style any element flagged `data.mark`. The core
  // never reads `data` — it just applies this over the tie-line's backing
  // connections (see `firstFormat` + `linkConnections`/`lineConnections`).
  const byMark = (el: SldElement) =>
    (el.data as { mark?: boolean } | undefined)?.mark ? { strokeWidth: 4, dashArray: '2 3' } : undefined;

  function taggedResolver(id: string) {
    const s400 = buildSouth400();
    s400.getElement(id)!.data = { mark: true };
    return new MapResolver(
      new Map<string, SldDocumentJson>([
        [SOUTH_400_ID, Serializer.toJSON(s400)],
        [SOUTH_220_ID, Serializer.toJSON(buildSouth220())]
      ])
    );
  }

  it('restyles the auto-link tie-line from a resolver match in one child', () => {
    // Flag the shared connection in the 400 kV child only; the tie-line must pick it up.
    const doc = buildSouthComposite();
    doc.resolveChildren(taggedResolver(SHARED_LINK_ID));
    const svg = new CompositeSvgExporter().export(doc, { theme: { resolveElementFormat: byMark } });
    expect(svg).toContain('stroke-dasharray="2 3"');
    expect(svg).toContain('stroke-width="4"');
  });

  it('exposes the backing connections of an auto-link (both ends, structural)', () => {
    const doc = buildSouthComposite();
    doc.resolveChildren(taggedResolver(SHARED_LINK_ID));
    const layout = new CompositeLayoutEngine().layout(doc);
    const link = layout.links.find((l) => l.connectionId === SHARED_LINK_ID)!;
    const conns = linkConnections(link, layout.children);
    // Two ends resolve; exactly the flagged one carries the consumer's tag.
    expect(conns.length).toBe(2);
    expect(conns.filter((c) => (c.data as { mark?: boolean } | undefined)?.mark)).toHaveLength(1);
  });

  it('restyles a hand-drawn manual line from a resolver match on its anchored connection', () => {
    // `buildSouthCompositeWithLine` draws a manual line anchored to SHARED_LINK_ID.
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(taggedResolver(SHARED_LINK_ID));
    const layout = new CompositeLayoutEngine().layout(doc);
    const line = layout.lines.find((l) => l.line.id === 'line-1')!;
    // The tag is reachable through the manual line's anchor vertices.
    expect(lineConnections(line.line, layout.children).some((c) => (c.data as { mark?: boolean }).mark)).toBe(true);

    const svg = new CompositeSvgExporter().export(doc, { theme: { resolveElementFormat: byMark } });
    expect(svg).toContain('stroke-dasharray="2 3"');
  });
});

describe('Transform2D', () => {
  it('apply then invert is the identity', () => {
    const t = new Transform2D(400, 60, 90, { x: 100, y: 80 });
    const p = { x: 33, y: 77 };
    const back = t.invert(t.apply(p));
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.y).toBeCloseTo(p.y, 6);
  });

  it('a 0° transform is a pure translation', () => {
    const t = new Transform2D(10, 20, 0, { x: 0, y: 0 });
    expect(t.apply({ x: 5, y: 5 })).toEqual({ x: 15, y: 25 });
  });
});

describe('South ⇄ West 400 kV (high-level authoring)', () => {
  it('builds a valid West 400 kV via the high-level API', () => {
    // The AddPositionCommand-based builder must produce a fully valid document
    // (auto-wiring + the two relinked tie-feeders), with no dangling refs.
    expect(buildWest400().validate()).toEqual([]);
  });

  it('exposes the two shared tie-feeder ids on both substations', () => {
    const west = buildWest400();
    const westIds = west.connections().map((c) => c.id);
    expect(westIds).toContain(SOUTH_WEST_1);
    expect(westIds).toContain(SOUTH_WEST_2);
    const southIds = buildSouth400()
      .connections()
      .map((c) => c.id);
    expect(southIds).toContain(SOUTH_WEST_1);
    expect(southIds).toContain(SOUTH_WEST_2);
  });

  it('draws the two custom tie-lines and suppresses their auto-links', () => {
    const doc = buildSouthWestComposite();
    doc.resolveChildren(
      new MapResolver(
        new Map<string, SldDocumentJson>([
          [SOUTH_400_ID, Serializer.toJSON(buildSouth400())],
          [WEST_400_ID, Serializer.toJSON(buildWest400())]
        ])
      )
    );
    const layout = new CompositeLayoutEngine().layout(doc);
    // Two hand-routed lines claim south-west-1/2, so the straight auto-links are
    // replaced by the polylines (each: 2 anchored ends + 4 free bends).
    expect(layout.lines).toHaveLength(2);
    for (const line of layout.lines) expect(line.points).toHaveLength(6);
    const linkIds = layout.links.map((l) => l.connectionId);
    expect(linkIds).not.toContain(SOUTH_WEST_1);
    expect(linkIds).not.toContain(SOUTH_WEST_2);
  });

  it('the seed tie-lines relativize on open and then follow the diagrams', () => {
    // The demo authors these lines with absolute `point` bends; the editor's
    // on-load upgrade converts them to `rel`. Replicate that here against the
    // real seed data and confirm the bends then translate with the diagrams
    // instead of staying frozen.
    const engine = new CompositeLayoutEngine();
    const doc = buildSouthWestComposite();
    doc.resolveChildren(
      new MapResolver(
        new Map<string, SldDocumentJson>([
          [SOUTH_400_ID, Serializer.toJSON(buildSouth400())],
          [WEST_400_ID, Serializer.toJSON(buildWest400())]
        ])
      )
    );

    for (const ln of engine.layout(doc).lines) {
      const vs = ln.line.vertices;
      if (ln.points.length !== vs.length) continue;
      let first = -1;
      let last = -1;
      vs.forEach((v, i) => {
        if (v.kind === 'anchor') {
          if (first < 0) first = i;
          last = i;
        }
      });
      if (first < 0 || first === last) continue;
      const frame = chordFrame(ln.points[first], ln.points[last]);
      if (!frame) continue;
      doc.setLineVertices(
        ln.line.id,
        vs.map((v, i) => (v.kind === 'point' ? { kind: 'rel' as const, ...frame.toRel(ln.points[i]) } : v))
      );
    }

    // Every free bend on both seed lines is now relative — nothing left absolute.
    for (const line of doc.allLines()) {
      expect(line.vertices.some((v) => v.kind === 'rel')).toBe(true);
      expect(line.vertices.filter((v) => v.kind === 'point')).toHaveLength(0);
    }

    // Shift both diagrams by the same delta: the whole line must translate rigidly.
    const before = engine.layout(doc);
    const [a, b] = doc.allChildren();
    const dx = 200;
    const dy = -120;
    doc.setChildTransform(a.id, a.x + dx, a.y + dy, a.angleDeg);
    doc.setChildTransform(b.id, b.x + dx, b.y + dy, b.angleDeg);
    const after = engine.layout(doc);
    for (let li = 0; li < before.lines.length; li++) {
      for (let i = 0; i < before.lines[li].points.length; i++) {
        expect(after.lines[li].points[i].x).toBeCloseTo(before.lines[li].points[i].x + dx, 6);
        expect(after.lines[li].points[i].y).toBeCloseTo(before.lines[li].points[i].y + dy, 6);
      }
    }
  });
});

describe('Box view — line kind', () => {
  it('defaults a line kind to `line` and roundtrips a non-default kind', () => {
    const doc = buildSouthCompositeWithLine();
    doc.getLine('line-1')!.kind = 'cable';
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.lines[0].kind).toBe('cable');
    const back = CompositeSerializer.fromJSON(cycle(json1));
    expect(back.getLine('line-1')!.kind).toBe('cable');
    expect(CompositeSerializer.toJSON(back)).toEqual(json1);
  });

  it('loads a v1 document (no kind, no boxMode) with defaults', () => {
    const v1 = {
      version: 1,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [],
      lines: [
        {
          id: 'l',
          vertices: [
            { kind: 'point', x: 0, y: 0 },
            { kind: 'point', x: 10, y: 0 }
          ]
        }
      ]
    };
    const doc = CompositeSerializer.fromJSON(v1);
    expect(doc.getLine('l')!.kind).toBe('line');
    expect(doc.meta.boxMode).toBeUndefined();
  });

  it('rejects an empty-string line kind', () => {
    const bad = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [],
      lines: [
        {
          id: 'l',
          kind: '',
          vertices: [
            { kind: 'point', x: 0, y: 0 },
            { kind: 'point', x: 1, y: 1 }
          ]
        }
      ]
    };
    expect(() => CompositeSerializer.fromJSON(bad)).toThrow(/invalid kind/);
  });

  it('places the transformer glyph at the polyline arc-length midpoint', () => {
    const doc = buildSouthCompositeWithLine();
    doc.getLine('line-1')!.kind = 'transformer';
    doc.resolveChildren(resolver());
    const line = new CompositeLayoutEngine().layout(doc).lines.find((l) => l.line.id === 'line-1')!;
    expect(line.kind).toBe('transformer');
    expect(line.glyph).toBeDefined();
    expect(line.glyph!.key).toBe('external:transformer');
    // The midpoint lies on the resolved polyline's bounding span.
    const xs = line.points.map((p) => p.x);
    const ys = line.points.map((p) => p.y);
    expect(line.glyph!.at.x).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-6);
    expect(line.glyph!.at.x).toBeLessThanOrEqual(Math.max(...xs) + 1e-6);
    expect(line.glyph!.at.y).toBeGreaterThanOrEqual(Math.min(...ys) - 1e-6);
    expect(line.glyph!.at.y).toBeLessThanOrEqual(Math.max(...ys) + 1e-6);
  });

  it('places the demand triangle at the line free (non-anchored) end', () => {
    const doc = buildSouthCompositeWithLine();
    doc.addLine(
      new CompositeLine(
        'dem',
        [
          { kind: 'anchor', instanceId: HV_INSTANCE_ID, connectionId: SHARED_LINK_ID },
          { kind: 'point', x: 999, y: -777 }
        ],
        'demand'
      )
    );
    doc.resolveChildren(resolver());
    const line = new CompositeLayoutEngine().layout(doc).lines.find((l) => l.line.id === 'dem')!;
    expect(line.terminus).toBeDefined();
    expect(line.terminus!.key).toBe('external:demand');
    expect(line.terminus!.at).toEqual({ x: 999, y: -777 });
  });

  it('gives a cable a structural dash default; plain lines stay solid', () => {
    const doc = buildSouthCompositeWithLine();
    doc.getLine('line-1')!.kind = 'cable';
    doc.resolveChildren(resolver());
    const cable = new CompositeLayoutEngine().layout(doc).lines.find((l) => l.line.id === 'line-1')!;
    expect(cable.dashArray).toBeTruthy();

    doc.getLine('line-1')!.kind = 'line';
    const solid = new CompositeLayoutEngine().layout(doc).lines.find((l) => l.line.id === 'line-1')!;
    expect(solid.dashArray).toBeUndefined();
    expect(solid.glyph).toBeUndefined();
    expect(solid.terminus).toBeUndefined();
  });

  it('UpdateLineKindCommand do/undo swaps the kind', () => {
    const doc = buildSouthCompositeWithLine();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new UpdateLineKindCommand('line-1', 'line', 'transformer'), doc);
    expect(doc.getLine('line-1')!.kind).toBe('transformer');
    stack.undo(doc);
    expect(doc.getLine('line-1')!.kind).toBe('line');
  });

  it('AddLineCommand carries the chosen kind', () => {
    const doc = buildSouthComposite();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(
      new AddLineCommand(
        new CompositeLine(
          'new',
          [
            { kind: 'point', x: 0, y: 0 },
            { kind: 'point', x: 5, y: 5 }
          ],
          'cable'
        )
      ),
      doc
    );
    expect(doc.getLine('new')!.kind).toBe('cable');
  });
});

describe('Box view — box mode', () => {
  it('roundtrips meta.boxMode and omits it when unset', () => {
    const doc = buildSouthComposite();
    expect(CompositeSerializer.toJSON(doc).meta.boxMode).toBeUndefined();
    doc.updateMeta({ boxMode: true });
    const json = CompositeSerializer.toJSON(doc);
    expect(json.meta.boxMode).toBe(true);
    expect(CompositeSerializer.fromJSON(cycle(json)).meta.boxMode).toBe(true);
  });

  it('SetBoxModeCommand do/undo toggles the flag', () => {
    const doc = buildSouthComposite();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new SetBoxModeCommand(false, true), doc);
    expect(doc.meta.boxMode).toBe(true);
    stack.undo(doc);
    expect(doc.meta.boxMode).toBe(false);
  });

  it('exports children as boxes (name + sub-label) and stays Office-safe', () => {
    const doc = buildSouthComposite();
    doc.updateMeta({ boxMode: true });
    doc.resolveChildren(resolver());
    const svg = new CompositeSvgExporter().export(doc, {
      boxFill: () => '#dbeafe',
      boxSubLabel: (c) => `#${c.instance.libraryId.slice(0, 4)}`
    });
    expect(svg).toContain('South 400 kV');
    expect(svg).toContain('#dbeafe');
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('<marker');
    expect(svg).not.toContain('<foreignObject');
  });

  it('roundtrips line.routing and meta.defaultRouting', () => {
    const doc = buildSouthCompositeWithLine();
    doc.updateMeta({ defaultRouting: 'orthogonal' });
    doc.getLine('line-1')!.routing = 'straight';
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.meta.defaultRouting).toBe('orthogonal');
    expect(json1.lines[0].routing).toBe('straight');
    const back = CompositeSerializer.fromJSON(cycle(json1));
    expect(back.meta.defaultRouting).toBe('orthogonal');
    expect(back.getLine('line-1')!.routing).toBe('straight');
    expect(CompositeSerializer.toJSON(back)).toEqual(json1);
  });

  it('exports cable lines dashed and transformer lines with a glyph, Office-safe', () => {
    const doc = buildSouthCompositeWithLine();
    doc.getLine('line-1')!.kind = 'transformer';
    doc.addLine(
      new CompositeLine(
        'cab',
        [
          { kind: 'anchor', instanceId: MV_INSTANCE_ID, connectionId: SHARED_LINK_ID },
          { kind: 'point', x: 120, y: 300 }
        ],
        'cable'
      )
    );
    doc.resolveChildren(resolver());
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).toContain('stroke-dasharray="6 4"'); // the cable
    expect(svg).not.toContain('<marker');
    expect(svg).not.toContain('class=');
  });
});

describe('Box view — uniform box size', () => {
  // TOP has two bays (feeders down + right), BOTTOM one bay (feeder up): their
  // content-derived frames differ in width, the uniform frames don't.
  const columnDoc = () => {
    const sub = (id: string, feeders: { id: string; dir: ExternalDirection }[]) =>
      buildDocument({
        meta: { id, name: id.toUpperCase(), substation: id, voltageKv: 220 },
        busbars: [{ label: 'BB', row: 0 }],
        bays: feeders.map((f, i) => ({
          col: i,
          positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: f.id, direction: f.dir, id: f.id } }]
        }))
      });
    const res = new MapResolver(
      new Map([
        [
          'top',
          Serializer.toJSON(
            sub('top', [
              { id: 't-b', dir: 'down' },
              { id: 't-x', dir: 'right' }
            ])
          )
        ],
        ['bot', Serializer.toJSON(sub('bot', [{ id: 'b-t', dir: 'up' }]))]
      ])
    );
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true, defaultRouting: 'orthogonal' });
    doc.addChild(DiagramInstance.of({ id: 'top', libraryId: 'top', x: 0, y: 0 }));
    doc.addChild(DiagramInstance.of({ id: 'bot', libraryId: 'bot', x: 0, y: 400 }));
    doc.addLine(
      new CompositeLine('tie', [
        { kind: 'anchor', instanceId: 'top', connectionId: 't-b' },
        { kind: 'anchor', instanceId: 'bot', connectionId: 'b-t' }
      ])
    );
    doc.resolveChildren(res);
    return doc;
  };
  const frames = (layout: CompositeLayout) => layout.children.map((c) => c.frame);

  it('gives every box-mode child the same BOX_SIZE frame', () => {
    const [top, bot] = frames(new CompositeLayoutEngine().layout(columnDoc()));
    expect(top).toEqual({ x: 0, y: 0, width: BOX_SIZE.width, height: BOX_SIZE.height });
    expect(bot).toEqual(top);
  });

  it('draws an exactly vertical tie between aligned boxes with the snap disabled', () => {
    const engine = new CompositeLayoutEngine(undefined, undefined, new OrthogonalRouter(undefined, 0));
    const tie = engine.layout(columnDoc()).lines[0].points;
    expect(tie.length).toBe(2);
    expect(tie[0].x).toBe(tie[1].x);
  });

  it('boxSize: null keeps the content-derived compact frames', () => {
    const [top, bot] = frames(
      new CompositeLayoutEngine(undefined, undefined, undefined, { boxSize: null }).layout(columnDoc())
    );
    expect(top.width).not.toBe(bot.width);
  });

  it('detail view ignores boxSize', () => {
    const doc = columnDoc();
    doc.updateMeta({ boxMode: false });
    const [top] = frames(new CompositeLayoutEngine().layout(doc));
    expect(top.width).not.toBe(BOX_SIZE.width);
  });
});

describe('Box view — line labels', () => {
  // NORTH above SOUTH (vertical tie), WEST left of NORTH (horizontal tie).
  const gridDoc = (opts: { boxMode?: boolean; kind?: string } = {}) => {
    const sub = (id: string, feeders: { id: string; dir: ExternalDirection }[]) =>
      buildDocument({
        meta: { id, name: id.toUpperCase(), substation: id, voltageKv: 220 },
        busbars: [{ label: 'BB', row: 0 }],
        bays: feeders.map((f, i) => ({
          col: i,
          positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: f.id, direction: f.dir, id: f.id } }]
        }))
      });
    const res = new MapResolver(
      new Map([
        [
          'n',
          Serializer.toJSON(
            sub('n', [
              { id: 'n-s', dir: 'down' },
              { id: 'n-w', dir: 'left' }
            ])
          )
        ],
        ['s', Serializer.toJSON(sub('s', [{ id: 's-n', dir: 'up' }]))],
        ['w', Serializer.toJSON(sub('w', [{ id: 'w-n', dir: 'right' }]))]
      ])
    );
    const doc = new CompositeDocument({
      id: 'c',
      name: 'c',
      boxMode: opts.boxMode ?? true,
      defaultRouting: 'orthogonal'
    });
    doc.addChild(DiagramInstance.of({ id: 'n', libraryId: 'n', x: 600, y: 0 }));
    doc.addChild(DiagramInstance.of({ id: 's', libraryId: 's', x: 600, y: 400 }));
    doc.addChild(DiagramInstance.of({ id: 'w', libraryId: 'w', x: 0, y: 0 }));
    const anchor = (instanceId: string, connectionId: string) => ({
      kind: 'anchor' as const,
      instanceId,
      connectionId
    });
    doc.addLine(
      new CompositeLine('ns', [anchor('n', 'n-s'), anchor('s', 's-n')], opts.kind ?? 'line', undefined, {
        rows: ['1200/1500', '1100/1300']
      })
    );
    doc.addLine(
      new CompositeLine('wn', [anchor('w', 'w-n'), anchor('n', 'n-w')], 'line', undefined, { rows: ['80/80'] })
    );
    doc.addLine(new CompositeLine('bare', [anchor('n', 'n-s'), { kind: 'point', x: 0, y: 900 }]));
    doc.resolveChildren(res);
    return doc;
  };
  const rowsOf = (line: CompositeLine) => (line.data as { rows?: string[] } | undefined)?.rows;
  const engine = () => new CompositeLayoutEngine(undefined, undefined, undefined, { lineLabels: rowsOf });
  const lineById = (layout: CompositeLayout, id: string) => layout.lines.find((l) => l.line.id === id)!;

  it('roundtrips line.data (deep-copied) and omits it when unset', () => {
    const doc = gridDoc();
    const json = CompositeSerializer.toJSON(doc);
    expect(json.lines.find((l) => l.id === 'ns')!.data).toEqual({ rows: ['1200/1500', '1100/1300'] });
    expect('data' in json.lines.find((l) => l.id === 'bare')!).toBe(false);
    const back = CompositeSerializer.fromJSON(cycle(json));
    expect(back.getLine('ns')!.data).toEqual({ rows: ['1200/1500', '1100/1300'] });
    expect(back.getLine('ns')!.data).not.toBe(doc.getLine('ns')!.data);
    expect(CompositeSerializer.toJSON(back)).toEqual(json);
  });

  it('SetLineDataCommand do/undo replaces the data', () => {
    const doc = gridDoc();
    const stack = new CommandStack<CompositeDocument>();
    const before = doc.getLine('wn')!.data;
    stack.execute(new SetLineDataCommand('wn', before, { rows: ['90/90'] }), doc);
    expect(rowsOf(doc.getLine('wn')!)).toEqual(['90/90']);
    stack.undo(doc);
    expect(rowsOf(doc.getLine('wn')!)).toEqual(['80/80']);
  });

  it('places stacked rows to the right of a vertical line', () => {
    const layout = engine().layout(gridDoc());
    const ns = lineById(layout, 'ns');
    const x = ns.points[0].x;
    expect(ns.label!.rows.map((r) => r.text)).toEqual(['1200/1500', '1100/1300']);
    expect(ns.label!.textAnchor).toBe('start');
    expect(ns.label!.box.x).toBeGreaterThan(x);
    expect(ns.label!.rows[1].y).toBeGreaterThan(ns.label!.rows[0].y);
  });

  it('centres the label above a horizontal line', () => {
    const wn = lineById(engine().layout(gridDoc()), 'wn');
    const y = wn.points[0].y;
    expect(wn.label!.textAnchor).toBe('middle');
    expect(wn.label!.box.y + wn.label!.box.height).toBeLessThan(y);
  });

  it('pushes the label further out on a transformer line (clears the glyph)', () => {
    const plain = lineById(engine().layout(gridDoc()), 'ns').label!.box.x;
    const tx = lineById(engine().layout(gridDoc({ kind: 'transformer' })), 'ns').label!.box.x;
    expect(tx).toBeGreaterThan(plain);
  });

  it('omits labels when the resolver returns nothing, or without a resolver', () => {
    expect(lineById(engine().layout(gridDoc()), 'bare').label).toBeUndefined();
    expect(lineById(new CompositeLayoutEngine().layout(gridDoc()), 'ns').label).toBeUndefined();
  });

  it('labels follow the line in detail view too', () => {
    const ns = lineById(engine().layout(gridDoc({ boxMode: false })), 'ns');
    expect(ns.label!.rows[0].text).toBe('1200/1500');
  });

  it('exports labels as office-safe text', () => {
    const svg = new CompositeSvgExporter(engine()).export(gridDoc());
    expect(svg).toContain('>1200/1500<');
    expect(svg).toContain('>1100/1300<');
    expect(svg).toContain('>80/80<');
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('currentColor');
  });
});

describe('Box view — section boxes (boxSections)', () => {
  // MID: a double bus — feeder m-w on BB1, m-e on BB2, coupler between the bars.
  // WEST sits left of MID, EAST right of it; one line from each to MID.
  const sectionDoc = (opts: { boxMode?: boolean } = {}) => {
    const mid = buildDocument({
      meta: { id: 'mid', name: 'MID', substation: 'MID', voltageKv: 220 },
      busbars: [
        { id: 'bb-1', label: 'BB1', row: 1 },
        { id: 'bb-2', label: 'BB2', row: 3 }
      ],
      bays: [
        {
          col: 0,
          positions: [
            { id: 'p-w', type: 'line', row: 0, feeder: { asset: 'line', label: 'W', direction: 'up', id: 'm-w' } }
          ]
        },
        { col: 1, positions: [{ id: 'cpl', type: 'coupler', row: 2 }] },
        {
          col: 2,
          positions: [
            { id: 'p-e', type: 'line', row: 4, feeder: { asset: 'line', label: 'E', direction: 'down', id: 'm-e' } }
          ]
        }
      ]
    });
    const single = (id: string, feederId: string, dir: ExternalDirection) =>
      buildDocument({
        meta: { id, name: id.toUpperCase(), substation: id, voltageKv: 220 },
        busbars: [{ label: 'BB', row: 0 }],
        bays: [
          {
            col: 0,
            positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'L', direction: dir, id: feederId } }]
          }
        ]
      });
    const res = new MapResolver(
      new Map([
        ['mid', Serializer.toJSON(mid)],
        ['west', Serializer.toJSON(single('west', 'w-m', 'right'))],
        ['east', Serializer.toJSON(single('east', 'e-m', 'left'))]
      ])
    );
    const doc = new CompositeDocument({
      id: 'c',
      name: 'c',
      boxMode: opts.boxMode ?? true,
      defaultRouting: 'orthogonal',
      autoFacing: true
    });
    doc.addChild(DiagramInstance.of({ id: 'mid', libraryId: 'mid', x: 0, y: 0 }));
    doc.addChild(DiagramInstance.of({ id: 'west', libraryId: 'west', x: -600, y: 0 }));
    doc.addChild(DiagramInstance.of({ id: 'east', libraryId: 'east', x: 900, y: 0 }));
    const anchor = (instanceId: string, connectionId: string) => ({
      kind: 'anchor' as const,
      instanceId,
      connectionId
    });
    doc.addLine(new CompositeLine('lw', [anchor('mid', 'm-w'), anchor('west', 'w-m')]));
    doc.addLine(new CompositeLine('le', [anchor('mid', 'm-e'), anchor('east', 'e-m')]));
    doc.resolveChildren(res);
    return doc;
  };
  const split = (inst: DiagramInstance) =>
    inst.id === 'mid'
      ? {
          sections: [
            { key: 'bb-1', connectionIds: ['m-w'], data: { ids: [1] } },
            { key: 'bb-2', connectionIds: ['m-e'], data: { ids: [2] } }
          ],
          ties: [{ a: 'bb-1', b: 'bb-2' }]
        }
      : null;
  const engine = (boxSections?: BoxSectionsResolver) =>
    new CompositeLayoutEngine(undefined, undefined, undefined, { boxSections });
  const childOf = (layout: CompositeLayout, id: string) => layout.children.find((c) => c.instance.id === id)!;
  const lineOf = (layout: CompositeLayout, id: string) => layout.lines.find((l) => l.line.id === id)!;

  it('without a resolver (or with null) a child stays one box', () => {
    const mid = childOf(engine().layout(sectionDoc()), 'mid');
    expect(mid.boxes).toBeUndefined();
    expect(mid.frame).toEqual({ x: 0, y: 0, width: BOX_SIZE.width, height: BOX_SIZE.height });
    expect(childOf(engine(split).layout(sectionDoc()), 'west').boxes).toBeUndefined();
  });

  it('a single section keeps the default frame but carries its section', () => {
    const one = engine((i) => (i.id === 'mid' ? { sections: [{ key: 'all', connectionIds: ['m-w', 'm-e'] }] } : null));
    const mid = childOf(one.layout(sectionDoc()), 'mid');
    expect(mid.frame).toEqual({ x: 0, y: 0, width: BOX_SIZE.width, height: BOX_SIZE.height });
    expect(mid.boxes!.map((b) => b.key)).toEqual(['all']);
    expect(mid.boxes![0].frame).toEqual(mid.frame);
  });

  it('two sections lay two boxes side by side, joined by a tie', () => {
    const mid = childOf(engine(split).layout(sectionDoc()), 'mid');
    const [a, b] = mid.boxes!;
    expect(a.frame).toEqual({ x: 0, y: 0, width: BOX_SIZE.width, height: BOX_SIZE.height });
    expect(b.frame.x).toBe(BOX_SIZE.width + BOX_SECTION_GAP);
    expect(mid.frame.width).toBe(2 * BOX_SIZE.width + BOX_SECTION_GAP);
    expect(mid.ties).toEqual([
      {
        a: 'bb-1',
        b: 'bb-2',
        points: [
          { x: BOX_SIZE.width, y: BOX_SIZE.height / 2 },
          { x: BOX_SIZE.width + BOX_SECTION_GAP, y: BOX_SIZE.height / 2 }
        ]
      }
    ]);
  });

  it('sectionWorldCorners maps a section box through the child transform (rotation included)', () => {
    const flat = childOf(engine(split).layout(sectionDoc()), 'mid');
    const [, b] = flat.boxes!;
    expect(sectionWorldCorners(flat, 'bb-2')).toEqual(flat.transform.applyRect(b.frame));
    expect(sectionWorldCorners(flat, 'bb-2')![0]).toEqual({ x: b.frame.x, y: b.frame.y });
    expect(sectionWorldCorners(flat, 'nope')).toBeNull();
    expect(sectionWorldCorners(childOf(engine().layout(sectionDoc()), 'mid'), 'bb-1')).toBeNull();

    const doc = sectionDoc();
    doc.getChild('mid')!.angleDeg = 90;
    const turned = childOf(engine(split).layout(doc), 'mid');
    const corners = sectionWorldCorners(turned, 'bb-1')!;
    // A quarter turn: the section's top edge (TL→TR) now runs vertically.
    expect(corners[0].x).toBeCloseTo(corners[1].x);
    expect(Math.abs(corners[1].y - corners[0].y)).toBeCloseTo(BOX_SIZE.width);
    // The section boxes tile the child: every section corner lies inside the child's world bounds.
    const wb = turned.worldBounds;
    for (const p of corners) {
      expect(p.x).toBeGreaterThanOrEqual(wb.x - 1e-6);
      expect(p.x).toBeLessThanOrEqual(wb.x + wb.width + 1e-6);
    }
  });

  it("each feeder attaches to its own section's box, which faces its own peer", () => {
    const layout = engine(split).layout(sectionDoc());
    const [a, b] = childOf(layout, 'mid').boxes!;
    const lw = lineOf(layout, 'lw').points[0];
    const le = lineOf(layout, 'le').points[0];
    // Box A (BB1) faces WEST: its line leaves A's left edge.
    expect(lw.x).toBe(a.frame.x);
    expect(lw.y).toBeGreaterThan(a.frame.y);
    expect(lw.y).toBeLessThan(a.frame.y + a.frame.height);
    // Box B (BB2) faces EAST: its line leaves B's right edge.
    expect(le.x).toBe(b.frame.x + b.frame.width);
  });

  it("a line anchored to an open bay's feeder gets the open-connection look (screen + export)", () => {
    const doc = sectionDoc();
    const mid = doc.getChild('mid')!.resolved!;
    (mid.getElement('p-e') as Position).state = 'open';
    const layout = engine().layout(doc);
    expect(lineFormat(lineOf(layout, 'le').line, layout.children)).toEqual(SWITCH_OPEN_CONNECTION_FORMAT);
    expect(lineFormat(lineOf(layout, 'lw').line, layout.children)).toBeUndefined();
    const svg = new CompositeSvgExporter(engine()).export(doc);
    expect(svg).toContain('stroke="#94a3b8"');
  });

  it('expands one child in place (box view): detail drawing centred on its box, feeders at its tips', () => {
    const doc = sectionDoc();
    const plain = engine().layout(doc);
    const open = engine(split).layout(doc, { expanded: ['mid'] });
    const box = childOf(plain, 'mid');
    const mid = childOf(open, 'mid');
    expect(mid.expanded).toBe(true);
    expect(mid.boxes).toBeUndefined(); // the split only applies to boxes
    expect(mid.frame.width).toBeGreaterThan(BOX_SIZE.width); // the full drawing
    const centre = (r: { x: number; y: number; width: number; height: number }) => ({
      x: r.x + r.width / 2,
      y: r.y + r.height / 2
    });
    expect(centre(mid.worldBounds).x).toBeCloseTo(centre(box.worldBounds).x);
    expect(centre(mid.worldBounds).y).toBeCloseTo(centre(box.worldBounds).y);
    // Others stay boxes.
    expect(childOf(open, 'west').expanded).toBeUndefined();
    expect(childOf(open, 'west').frame.width).toBe(BOX_SIZE.width);
    // MID's line now leaves from inside its (big) frame — a drawing tip, not the perimeter.
    const p = lineOf(open, 'lw').points[0];
    const fb = mid.worldBounds;
    expect(p.x).toBeGreaterThan(fb.x);
    expect(p.x).toBeLessThan(fb.x + fb.width);
  });

  it('ignores `expanded` in detail view', () => {
    const doc = sectionDoc({ boxMode: false });
    expect(childOf(engine().layout(doc, { expanded: ['mid'] }), 'mid').expanded).toBeUndefined();
  });

  it('detail view ignores the split', () => {
    const mid = childOf(engine(split).layout(sectionDoc({ boxMode: false })), 'mid');
    expect(mid.boxes).toBeUndefined();
    expect(mid.ties).toBeUndefined();
  });

  it('exports one box per section with its own sub-label, a muted tie, and a format-stroked line', () => {
    const svg = new CompositeSvgExporter(engine(split)).export(sectionDoc(), {
      boxSubLabel: (child, section) => (section ? `#${(section.data as { ids: number[] }).ids.join('/')}` : child.name),
      // Lines are styled through the one seam: the anchored child connection's format.
      theme: { resolveElementFormat: (el) => (el.id === 'm-e' ? { stroke: '#999999' } : undefined) }
    });
    expect(svg).toContain('>#1<');
    expect(svg).toContain('>#2<');
    expect(svg.match(/>MID</g)).toHaveLength(2); // the name on both boxes
    expect(svg).toContain('stroke-opacity="0.45"');
    expect(svg).toContain('stroke="#999999"');
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<style');
  });
});

describe('Line routing', () => {
  const axisAligned = (pts: { x: number; y: number }[]) =>
    pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y);

  it('orthogonalizePolyline inserts a dominant-axis elbow (or nothing when aligned)', () => {
    expect(
      orthogonalizePolyline([
        { x: 0, y: 0 },
        { x: 10, y: 4 }
      ])
    ).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 }
    ]);
    expect(
      orthogonalizePolyline([
        { x: 0, y: 0 },
        { x: 4, y: 10 }
      ])
    ).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 4, y: 10 }
    ]);
    expect(
      orthogonalizePolyline([
        { x: 0, y: 0 },
        { x: 10, y: 0 }
      ])
    ).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 }
    ]);
  });

  it('meta.defaultRouting orthogonal makes every resolved line segment axis-aligned', () => {
    const doc = buildSouthCompositeWithLine();
    doc.updateMeta({ defaultRouting: 'orthogonal' });
    doc.resolveChildren(resolver());
    const line = new CompositeLayoutEngine().layout(doc).lines[0];
    expect(line.points.length).toBeGreaterThanOrEqual(2);
    expect(axisAligned(line.points)).toBe(true);
  });

  it('a per-line straight override opts out of an orthogonal default', () => {
    const doc = buildSouthCompositeWithLine();
    doc.updateMeta({ defaultRouting: 'orthogonal' });
    doc.getLine('line-1')!.routing = 'straight';
    doc.resolveChildren(resolver());
    const line = new CompositeLayoutEngine().layout(doc).lines[0];
    // The free bend at {250,400} stays a diagonal join — not re-routed.
    expect(line.points).toContainEqual({ x: 250, y: 400 });
    expect(axisAligned(line.points)).toBe(false);
  });

  // A demand's free end is a node-relative *lead* off its feeder, resolved per
  // view — never the stored placeholder coordinate. The floating model runs in
  // both the box and detail views of a box-epic composite, so toggling boxMode
  // must not strand the demand at the origin (regression: the box→detail toggle
  // flips meta.boxMode, so the lead has to survive the non-box view too).
  it('resolves a demand to a node-relative lead in both box and detail views', () => {
    const child = buildDocument({
      meta: { id: 'fox', name: 'FOXTROT', substation: 'FOXTROT', voltageKv: 220 },
      busbars: [{ label: 'BB', row: 0 }],
      bays: [
        {
          col: 0,
          positions: [
            { type: 'line', row: 1, feeder: { asset: 'line', label: 'D1', direction: 'down', id: 'fox-dem' } }
          ]
        }
      ]
    });
    const res = new MapResolver(new Map([['fox', Serializer.toJSON(child)]]));

    for (const boxMode of [true, false]) {
      const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode, defaultRouting: 'orthogonal' });
      doc.addChild(DiagramInstance.of({ id: 'fox', libraryId: 'fox', x: 0, y: 0 }));
      doc.addLine(
        new CompositeLine(
          newId(),
          [
            { kind: 'anchor', instanceId: 'fox', connectionId: 'fox-dem' },
            { kind: 'point', x: 0, y: 0 }
          ],
          'demand'
        )
      );
      doc.resolveChildren(res);
      const [demand] = new CompositeLayoutEngine().layout(doc).lines;
      const [a, b] = [demand.points[0], demand.points[demand.points.length - 1]];
      expect(demand.kind).toBe('demand');
      // A straight vertical lead (the 'down' feeder), never the stored (0,0).
      expect(demand.points).toHaveLength(2);
      expect(a.x).toBe(b.x);
      expect(b.y).toBeGreaterThan(a.y);
      expect(demand.points).not.toContainEqual({ x: 0, y: 0 });
      // The triangle sits on the free (outward) end.
      expect(demand.terminus?.at).toEqual(b);
    }
  });
});

describe('Port direction override (COALESCE)', () => {
  // A child with one explicit-direction feeder ('a' → down) and one implicit
  // feeder ('b', no authored direction — the layout derives it from row).
  const childDoc = () =>
    buildDocument({
      meta: { id: 'k', name: 'K', substation: 'K', voltageKv: 220 },
      busbars: [{ label: 'BB', row: 0 }],
      bays: [
        {
          col: 0,
          positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'A', direction: 'down', id: 'a' } }]
        },
        { col: 1, positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'B', id: 'b' } }] }
      ]
    });
  const childResolver = () => new MapResolver(new Map([['k', Serializer.toJSON(childDoc())]]));

  it('effectiveDirection coalesces pin → facing → authored (implicit → null)', () => {
    const inst = DiagramInstance.of({ id: 'k', libraryId: 'k' });
    inst.resolve(childResolver());

    // Authored base: explicit feeder direction, else null (implicit).
    expect(inst.authoredDirection('a')).toBe('down');
    expect(inst.authoredDirection('b')).toBeNull();
    expect(inst.effectiveDirection('a')).toBe('down');
    expect(inst.effectiveDirection('b')).toBeNull();

    // Injected facing beats authored; a manual pin beats facing.
    expect(inst.effectiveDirection('a', { facing: 'left' })).toBe('left');
    inst.portDirections = { a: 'right' };
    expect(inst.effectiveDirection('a')).toBe('right');
    expect(inst.effectiveDirection('a', { facing: 'left' })).toBe('right');
  });

  it('a pin flips the feeder exit side in the box view', () => {
    const build = () => {
      const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true, defaultRouting: 'orthogonal' });
      doc.addChild(DiagramInstance.of({ id: 'k', libraryId: 'k' }));
      doc.addLine(
        new CompositeLine(
          newId(),
          [
            { kind: 'anchor', instanceId: 'k', connectionId: 'a' },
            { kind: 'point', x: 0, y: 0 }
          ],
          'demand'
        )
      );
      doc.resolveChildren(childResolver());
      return doc;
    };
    const engine = new CompositeLayoutEngine();

    const doc = build();
    const authored = engine.layout(doc).lines[0].points;
    // Authored 'down': the lead runs vertically downward.
    expect(authored[authored.length - 1].y).toBeGreaterThan(authored[0].y);
    expect(authored[authored.length - 1].x).toBe(authored[0].x);

    doc.setPortDirection('k', 'a', 'right');
    const pinned = engine.layout(doc).lines[0].points;
    // Pinned 'right': the lead now runs horizontally to the right.
    expect(pinned[pinned.length - 1].x).toBeGreaterThan(pinned[0].x);
    expect(pinned[pinned.length - 1].y).toBe(pinned[0].y);
  });

  it('SetPortDirectionCommand pins and undo clears the pin', () => {
    const doc = new CompositeDocument({ id: 'c', name: 'c' });
    doc.addChild(DiagramInstance.of({ id: 'k', libraryId: 'k' }));
    const stack = new CommandStack<CompositeDocument>();

    stack.execute(new SetPortDirectionCommand('Pin feeder', 'k', 'a', undefined, 'left'), doc);
    expect(doc.getChild('k')!.portDirections).toEqual({ a: 'left' });
    stack.undo(doc);
    expect(doc.getChild('k')!.portDirections).toEqual({});
  });

  it('roundtrips child.portDirections and omits it when empty', () => {
    const doc = buildSouthComposite();
    const child = doc.allChildren()[0];
    expect(CompositeSerializer.toJSON(doc).children[0].portDirections).toBeUndefined();

    doc.setPortDirection(child.id, 'feeder-x', 'up');
    const json = CompositeSerializer.toJSON(doc);
    expect(json.children[0].portDirections).toEqual({ 'feeder-x': 'up' });
    const back = CompositeSerializer.fromJSON(cycle(json));
    expect(back.getChild(child.id)!.portDirections).toEqual({ 'feeder-x': 'up' });
  });

  it('rejects an invalid port direction', () => {
    const bad = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [{ id: 'a', libraryId: 'l', x: 0, y: 0, angleDeg: 0, portDirections: { f: 'sideways' } }],
      lines: []
    };
    expect(() => CompositeSerializer.fromJSON(bad)).toThrow(/invalid port direction/);
  });

  it('loads a document with no portDirections as an empty pin map', () => {
    const doc = CompositeSerializer.fromJSON({
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'm', name: 'x' },
      children: [{ id: 'a', libraryId: 'l', x: 0, y: 0, angleDeg: 0 }],
      lines: []
    });
    expect(doc.getChild('a')!.portDirections).toEqual({});
  });
});

describe('Auto-facing policy', () => {
  it('facingSide picks the dominant axis (diagonals quantise to it)', () => {
    const o = { x: 0, y: 0 };
    expect(facingSide(o, { x: 10, y: 3 })).toBe('right');
    expect(facingSide(o, { x: -10, y: 3 })).toBe('left');
    expect(facingSide(o, { x: 3, y: 10 })).toBe('down');
    expect(facingSide(o, { x: 3, y: -10 })).toBe('up');
    // Diagonal: the bigger delta wins.
    expect(facingSide(o, { x: 10, y: 9 })).toBe('right');
    expect(facingSide(o, { x: 9, y: 10 })).toBe('down');
  });

  // ALPHA (feeder authored 'right') tied to BRAVO (authored 'left'); BRAVO placed
  // at `bravoX`. A single overhead line between them, box mode, orthogonal.
  const twoBoxDoc = (
    bravoX: number,
    opts: { autoFacing?: boolean; pinAlpha?: ExternalDirection; boxMode?: boolean } = {}
  ) => {
    const box = (id: string, name: string, feederId: string, dir: ExternalDirection) =>
      buildDocument({
        meta: { id, name, substation: name, voltageKv: 400 },
        busbars: [{ label: 'BB', row: 0 }],
        bays: [
          {
            col: 0,
            positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'L1', direction: dir, id: feederId } }]
          }
        ]
      });
    const res = new MapResolver(
      new Map([
        ['al', Serializer.toJSON(box('al', 'ALPHA', 'a-b', 'right'))],
        ['br', Serializer.toJSON(box('br', 'BRAVO', 'b-a', 'left'))]
      ])
    );
    const doc = new CompositeDocument({
      id: 'c',
      name: 'c',
      boxMode: opts.boxMode ?? true,
      defaultRouting: 'orthogonal',
      autoFacing: opts.autoFacing ?? true
    });
    doc.addChild(
      DiagramInstance.of({
        id: 'al',
        libraryId: 'al',
        x: 0,
        y: 0,
        portDirections: opts.pinAlpha ? { 'a-b': opts.pinAlpha } : {}
      })
    );
    doc.addChild(DiagramInstance.of({ id: 'br', libraryId: 'br', x: bravoX, y: 0 }));
    doc.addLine(
      new CompositeLine(
        newId(),
        [
          { kind: 'anchor', instanceId: 'al', connectionId: 'a-b' },
          { kind: 'anchor', instanceId: 'br', connectionId: 'b-a' }
        ],
        'line'
      )
    );
    doc.resolveChildren(res);
    return doc;
  };

  // ALPHA's resolved exit side: the heading of the line's first segment, which
  // leaves the attach point (kept exactly by the router) along the port's side.
  // Robust even when a straight run simplifies the stub away, and independent of
  // where the tip sits inside the child frame (a detail-view tip can sit near a
  // frame corner).
  const alphaSide = (doc: CompositeDocument): ExternalDirection => {
    const layout = new CompositeLayoutEngine().layout(doc);
    const [at, next] = layout.lines[0].points;
    const dx = next.x - at.x;
    const dy = next.y - at.y;
    return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'down' : 'up';
  };

  it('derives the exit side from live positions', () => {
    expect(alphaSide(twoBoxDoc(500))).toBe('right'); // BRAVO to the right → ALPHA faces right
    expect(alphaSide(twoBoxDoc(-500))).toBe('left'); // BRAVO to the left → ALPHA faces left
  });

  it('re-derives facing when a box is dragged across its peer (drag frame)', () => {
    const doc = twoBoxDoc(500);
    expect(alphaSide(doc)).toBe('right');
    doc.setChildTransform('br', -500, 0, 0); // simulate a transient drag past ALPHA
    expect(alphaSide(doc)).toBe('left'); // the feeder flipped live, no command, no persisted side
  });

  it('a manual pin beats auto-facing', () => {
    // BRAVO is to the right (auto would face right), but ALPHA is pinned 'up'.
    expect(alphaSide(twoBoxDoc(500, { pinAlpha: 'up' }))).toBe('up');
  });

  it('strict mode (autoFacing off) keeps the authored side', () => {
    // BRAVO to the left, but strict → ALPHA keeps its authored 'right'.
    expect(alphaSide(twoBoxDoc(-500, { autoFacing: false }))).toBe('right');
  });

  it('detail view re-lays out the child so the arrow tip moves to the effective side', () => {
    // Detail view renders real geometry: the arrow tip itself must move, not just
    // the port side. BRAVO to the left → ALPHA's L1 tip lands on ALPHA's own left.
    const detail = twoBoxDoc(-500, { boxMode: false });
    expect(alphaSide(detail)).toBe('left');
    // The re-layout changes the child frame vs the authored ('right') layout.
    const authoredWidth = new CompositeLayoutEngine()
      .layout(twoBoxDoc(500, { boxMode: false }))
      .children.find((c) => c.instance.id === 'al')!.frame.width;
    const flippedWidth = new CompositeLayoutEngine().layout(detail).children.find((c) => c.instance.id === 'al')!.frame
      .width;
    expect(flippedWidth).not.toBe(authoredWidth);
  });

  it('box and detail views agree on the effective side (both-views consistency)', () => {
    for (const bravoX of [500, -500]) {
      const box = alphaSide(twoBoxDoc(bravoX, { boxMode: true }));
      const detail = alphaSide(twoBoxDoc(bravoX, { boxMode: false }));
      expect(detail).toBe(box);
    }
  });

  // Draw-mode snap targets (#62): each must sit on the line end it would create,
  // i.e. follow the active view and the effective side, not the authored one.
  const snapOf = (layout: CompositeLayout, instanceId: string, connectionId: string) =>
    layout.snapTips.find((t) => t.instanceId === instanceId && t.connectionId === connectionId)!.point;
  const alphaEdge = (layout: CompositeLayout, p: Point): ExternalDirection | null => {
    const b = layout.children.find((c) => c.instance.id === 'al')!.worldBounds;
    if (p.x === b.x) return 'left';
    if (p.x === b.x + b.width) return 'right';
    if (p.y === b.y) return 'up';
    if (p.y === b.y + b.height) return 'down';
    return null;
  };

  it('box-view snap tips follow auto-facing and match the line end', () => {
    const layout = new CompositeLayoutEngine().layout(twoBoxDoc(-500));
    const tip = snapOf(layout, 'al', 'a-b');
    expect(alphaEdge(layout, tip)).toBe('left'); // authored 'right', faces BRAVO on the left
    expect(tip).toEqual(layout.lines[0].points[0]);
  });

  it('detail-view snap tips are the moved SLD arrow tips, not perimeter points', () => {
    const layout = new CompositeLayoutEngine().layout(twoBoxDoc(-500, { boxMode: false }));
    const tip = snapOf(layout, 'al', 'a-b');
    expect(tip).toEqual(layout.lines[0].points[0]);
    expect(alphaEdge(layout, tip)).toBeNull();
  });

  it('box-view snap tips follow a pin and stay authored in strict mode', () => {
    const pinned = new CompositeLayoutEngine().layout(twoBoxDoc(500, { pinAlpha: 'up' }));
    expect(alphaEdge(pinned, snapOf(pinned, 'al', 'a-b'))).toBe('up');
    const strict = new CompositeLayoutEngine().layout(twoBoxDoc(-500, { autoFacing: false }));
    expect(alphaEdge(strict, snapOf(strict, 'al', 'a-b'))).toBe('right');
  });

  it('every anchored line end coincides with its snap tip (both views, both policies)', () => {
    for (const boxMode of [true, false])
      for (const autoFacing of [true, false])
        for (const bravoX of [500, -500]) {
          const layout = new CompositeLayoutEngine().layout(twoBoxDoc(bravoX, { boxMode, autoFacing }));
          const pts = layout.lines[0].points;
          expect(pts[0]).toEqual(snapOf(layout, 'al', 'a-b'));
          expect(pts[pts.length - 1]).toEqual(snapOf(layout, 'br', 'b-a'));
        }
  });

  it('SetAutoFacingCommand toggles the policy with undo', () => {
    const doc = new CompositeDocument({ id: 'c', name: 'c' });
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new SetAutoFacingCommand(false, true), doc);
    expect(doc.meta.autoFacing).toBe(true);
    stack.undo(doc);
    expect(doc.meta.autoFacing).toBe(false);
  });

  it('roundtrips meta.autoFacing and omits it when unset', () => {
    const doc = buildSouthComposite();
    expect(CompositeSerializer.toJSON(doc).meta.autoFacing).toBeUndefined();
    doc.updateMeta({ autoFacing: true });
    expect(CompositeSerializer.toJSON(doc).meta.autoFacing).toBe(true);
    expect(CompositeSerializer.fromJSON(cycle(CompositeSerializer.toJSON(doc))).meta.autoFacing).toBe(true);
  });
});

describe('Line names', () => {
  const PLACEMENT: LineNamePlacement = { along: 'start', side: 'below', orientation: 'perpendicular' };

  function linked() {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const engine = new CompositeLayoutEngine();
    const link = engine.layout(doc).links.find((l) => l.connectionId === SHARED_LINK_ID)!;
    return { doc, engine, link };
  }

  it("leaves an unnamed line's JSON unchanged (no name fields)", () => {
    const json = CompositeSerializer.toJSON(buildSouthCompositeWithLine());
    expect(json.lines[0]).not.toHaveProperty('name');
    expect(json.lines[0]).not.toHaveProperty('namePlacement');
  });

  it('roundtrips a name and its placement', () => {
    const doc = buildSouthCompositeWithLine();
    const id = doc.allLines()[0].id;
    doc.setLineName(id, 'L-400 kV West-South 1', PLACEMENT);
    const json1 = CompositeSerializer.toJSON(doc);
    expect(json1.lines[0].name).toBe('L-400 kV West-South 1');
    expect(json1.lines[0].namePlacement).toEqual(PLACEMENT);
    const back = CompositeSerializer.fromJSON(cycle(json1));
    expect(back.getLine(id)!.name).toBe('L-400 kV West-South 1');
    expect(back.getLine(id)!.namePlacement).toEqual(PLACEMENT);
    expect(CompositeSerializer.toJSON(back)).toEqual(json1);
  });

  it('normalizes an empty name to unnamed and drops an orphan placement', () => {
    const line = CompositeLine.fromJSON({
      id: 'x',
      vertices: [
        { kind: 'point', x: 0, y: 0 },
        { kind: 'point', x: 10, y: 0 }
      ],
      name: '',
      namePlacement: PLACEMENT
    });
    expect(line.name).toBeUndefined();
    const json = line.toJSON();
    expect(json).not.toHaveProperty('name');
    expect(json).not.toHaveProperty('namePlacement');
  });

  it('rejects an invalid name or placement', () => {
    const json = cycle(CompositeSerializer.toJSON(buildSouthCompositeWithLine()));
    json.lines[0].namePlacement = { along: 'middle', side: 'left', orientation: 'parallel' };
    expect(() => CompositeSerializer.fromJSON(json)).toThrow(/invalid name placement/);
    json.lines[0].namePlacement = undefined;
    json.lines[0].name = 42;
    expect(() => CompositeSerializer.fromJSON(json)).toThrow(/invalid name/);
  });

  it('SetLineNameCommand renames and moves the label, undoably', () => {
    const doc = buildSouthCompositeWithLine();
    const id = doc.allLines()[0].id;
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new SetLineNameCommand(id, {}, { name: 'Tie 1', placement: DEFAULT_LINE_NAME_PLACEMENT }), doc);
    expect(doc.getLine(id)!.name).toBe('Tie 1');
    stack.execute(
      new SetLineNameCommand(
        id,
        { name: 'Tie 1', placement: DEFAULT_LINE_NAME_PLACEMENT },
        { name: 'Tie 1', placement: PLACEMENT }
      ),
      doc
    );
    expect(doc.getLine(id)!.namePlacement).toEqual(PLACEMENT);
    stack.undo(doc);
    expect(doc.getLine(id)!.namePlacement).toEqual(DEFAULT_LINE_NAME_PLACEMENT);
    stack.undo(doc);
    expect(doc.getLine(id)!.name).toBeUndefined();
    expect(doc.getLine(id)!.namePlacement).toBeUndefined();
  });

  it('fromLink materializes an auto-link as a named line with id = connection id', () => {
    const { doc, engine, link } = linked();
    const line = CompositeLine.fromLink(link, { name: 'Tie 1' });
    expect(line.id).toBe(SHARED_LINK_ID);
    expect(line.name).toBe('Tie 1');
    expect(line.vertices).toEqual([
      { kind: 'anchor', instanceId: link.a.instanceId, connectionId: SHARED_LINK_ID },
      { kind: 'anchor', instanceId: link.b.instanceId, connectionId: SHARED_LINK_ID }
    ]);

    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new AddLineCommand(line), doc);
    const after = engine.layout(doc);
    // The line replaces the auto-link, drawn on exactly the same chord.
    expect(after.links.map((l) => l.connectionId)).not.toContain(SHARED_LINK_ID);
    const drawn = after.lines.find((l) => l.line.id === SHARED_LINK_ID)!;
    expect(drawn.points).toEqual(link.points);

    // Deleting the named line brings back the unnamed auto-link.
    stack.execute(new RemoveLineCommand(SHARED_LINK_ID), doc);
    expect(engine.layout(doc).links.map((l) => l.connectionId)).toContain(SHARED_LINK_ID);
    stack.undo(doc);
    expect(doc.getLine(SHARED_LINK_ID)!.name).toBe('Tie 1');
  });
});

describe('Line names — placement', () => {
  const P = (
    along: LineNamePlacement['along'],
    side: LineNamePlacement['side'],
    orientation: LineNamePlacement['orientation']
  ) => ({
    along,
    side,
    orientation
  });
  const H = [
    { x: 0, y: 0 },
    { x: 100, y: 0 }
  ];
  const V = [
    { x: 0, y: 0 },
    { x: 0, y: 100 }
  ];
  const ALL = LINE_NAME_ALONGS.flatMap((a) =>
    LINE_NAME_SIDES.flatMap((s) => LINE_NAME_ORIENTATIONS.map((o) => P(a, s, o)))
  );
  // Signed side of point p relative to the reading-frame "above" normal at the line point.
  const reading = (pts: Point[]) => {
    const [a, b] = [pts[0], pts[pts.length - 1]];
    return Math.abs(b.x - a.x) > 1e-6 ? (b.x < a.x ? [...pts].reverse() : pts) : b.y > a.y ? [...pts].reverse() : pts;
  };

  it('readableAngle reads left→right, and bottom→top within 10° of vertical', () => {
    expect(readableAngle(0)).toBe(0);
    expect(readableAngle(90)).toBe(-90);
    expect(readableAngle(-90)).toBe(-90);
    expect(readableAngle(180)).toBe(0);
    expect(readableAngle(135)).toBe(-45);
    expect(readableAngle(-135)).toBe(45);
    expect(readableAngle(270)).toBe(-90);
    // A hand-drawn "vertical" leaning just past vertical still reads upward.
    expect(readableAngle(-90.1)).toBeCloseTo(-90.1, 6);
    expect(readableAngle(89.9)).toBeCloseTo(-90.1, 6);
    expect(readableAngle(85)).toBe(-95);
    expect(readableAngle(75)).toBe(75);
  });

  it('pointAtFraction walks arc length and skips zero-length segments', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 }
    ];
    expect(pointAtFraction(pts, 0.25)).toEqual({ at: { x: 50, y: 0 }, dx: 1, dy: 0 });
    expect(pointAtFraction(pts, 0.75)).toEqual({ at: { x: 100, y: 50 }, dx: 0, dy: 1 });
    expect(pointAtFraction([{ x: 1, y: 1 }], 0.5)).toBeNull();
  });

  it('a horizontal line: parallel name centred above / below, clearing the stroke', () => {
    const above = placeLineName(H, 'Tie 1', P('middle', 'above', 'parallel'))!;
    expect(above).toMatchObject({ rotation: 0, textAnchor: 'middle', x: 50 });
    expect(above.box.y + above.box.height).toBeCloseTo(-LINE_NAME_OFFSET, 6);
    const below = placeLineName(H, 'Tie 1', P('middle', 'below', 'parallel'))!;
    expect(below.box.y).toBeCloseTo(LINE_NAME_OFFSET, 6);
  });

  it('a vertical line reads bottom→top, "above" on its left', () => {
    const n = placeLineName(V, 'Tie 1', P('middle', 'above', 'parallel'))!;
    expect(n.rotation).toBe(-90);
    expect(n.box.x + n.box.width).toBeCloseTo(-LINE_NAME_OFFSET, 6);
  });

  it('perpendicular grows away from the line on the chosen side', () => {
    const up = placeLineName(H, 'Tie 1', P('middle', 'above', 'perpendicular'))!;
    expect(up).toMatchObject({ rotation: -90, textAnchor: 'start' });
    expect(up.box.y + up.box.height).toBeCloseTo(-LINE_NAME_OFFSET, 6);
    const down = placeLineName(H, 'Tie 1', P('middle', 'below', 'perpendicular'))!;
    expect(down).toMatchObject({ rotation: -90, textAnchor: 'end' });
    expect(down.box.y).toBeCloseTo(LINE_NAME_OFFSET, 6);
  });

  it('horizontal text beside a vertical line anchors its near edge at the gap', () => {
    const left = placeLineName(V, 'Tie 1', P('middle', 'above', 'horizontal'))!;
    expect(left).toMatchObject({ rotation: 0, textAnchor: 'end', x: -LINE_NAME_OFFSET });
    const right = placeLineName(V, 'Tie 1', P('middle', 'below', 'horizontal'))!;
    expect(right).toMatchObject({ rotation: 0, textAnchor: 'start', x: LINE_NAME_OFFSET });
  });

  it('start / end follow reading order, not vertex order', () => {
    const rev = [...H].reverse();
    expect(placeLineName(rev, 'T', P('start', 'above', 'parallel'))!.x).toBeCloseTo(20, 6);
    expect(placeLineName(rev, 'T', P('end', 'above', 'parallel'))!.x).toBeCloseTo(80, 6);
    expect(placeLineName(V, 'T', P('start', 'above', 'parallel'))!.box.y).toBeGreaterThan(50); // bottom part
  });

  it('every direction × placement: readable, swap-invariant, on the chosen side', () => {
    const dirs = [0, 30, 45, 60, 88, 90, 92, 120, 135, 150, 180, 210, 225, 268, 270, 272, 315].map((deg) => {
      const r = (deg * Math.PI) / 180;
      return [
        { x: 10, y: 20 },
        { x: 10 + 200 * Math.cos(r), y: 20 + 200 * Math.sin(r) }
      ];
    });
    for (const pts of dirs) {
      for (const pl of ALL) {
        const a = placeLineName(pts, 'Line 1', pl)!;
        const b = placeLineName([...pts].reverse(), 'Line 1', pl)!;
        // Swapping the ends changes nothing.
        expect(b).toEqual(a);
        expect(a.rotation).toBeGreaterThanOrEqual(-100);
        expect(a.rotation).toBeLessThan(80);
        if (pl.orientation === 'horizontal') expect(a.rotation).toBe(0);
        // The label's centre sits on the requested side of the line.
        const [p0, p1] = reading(pts);
        const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const d = { x: (p1.x - p0.x) / len, y: (p1.y - p0.y) / len };
        const rd = readableAngle((Math.atan2(d.y, d.x) * 180) / Math.PI) * (Math.PI / 180);
        const above = { x: Math.sin(rd), y: -Math.cos(rd) };
        const c = { x: a.box.x + a.box.width / 2, y: a.box.y + a.box.height / 2 };
        const signed = (c.x - p0.x) * above.x + (c.y - p0.y) * above.y;
        if (pl.side === 'above') expect(signed).toBeGreaterThan(0);
        else expect(signed).toBeLessThan(0);
      }
    }
  });

  it('never sits on a short orthogonal jog: slides to the nearest roomy segment', () => {
    // A tie with an 8px dog-leg exactly at its midpoint (as the router draws
    // between two slightly misaligned boxes).
    const jog = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 8 },
      { x: 608, y: 8 }
    ];
    const n = placeLineName(jog, 'L-220 kV Alpha-Bravo', P('middle', 'above', 'parallel'))!;
    expect(n.rotation).toBe(0);
    for (const o of LINE_NAME_ORIENTATIONS) {
      const r = placeLineName(jog, 'L-220 kV Alpha-Bravo', P('middle', 'above', o))!;
      // Across / horizontal on the horizontal run, never rotated by the jog.
      expect(o === 'perpendicular' ? r.rotation === -90 : r.rotation === 0).toBe(true);
    }
    // The helper itself: target 0.5 lands on the jog, so it clamps onto a long run.
    const p = roomyPointAtFraction(jog, 0.5, 100)!;
    expect(p.dy).toBe(0);
    // Nothing roomy enough → the longest segment's midpoint.
    expect(roomyPointAtFraction(jog, 0.5, 1000)!.at).toEqual({ x: 454, y: 8 });
  });

  it('a larger font scales the gap with it', () => {
    const n = placeLineName(H, 'Tie 1', P('middle', 'above', 'parallel'), 0, 2 * LINE_NAME_FONT_SIZE)!;
    expect(n.fontSize).toBe(2 * LINE_NAME_FONT_SIZE);
    expect(n.box.y + n.box.height).toBeCloseTo(-2 * LINE_NAME_OFFSET, 6);
  });

  it('fits a name within 90% of its longest straight run (bends ignored)', () => {
    const text = 'L-220 kV Alpha-Bravo'; // 20 chars
    const width = (size: number) => text.length * size * 0.6;
    // A 100-long run: the fit size makes the name exactly 90 wide.
    expect(width(lineNameFitSize(H, text))).toBeCloseTo(LINE_NAME_MAX_LINE_FRACTION * 100, 6);
    // A bent line measures its longest run only (300), not the total (400).
    const bent = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 100 }
    ];
    expect(width(lineNameFitSize(bent, text))).toBeCloseTo(0.9 * 300, 6);
    expect(lineNameFitSize(H, '')).toBe(0);
  });

  it('fittedLineNameSize: normal size on a long line, shrunk on a short one, floored at half', () => {
    const text = 'L-220 kV Alpha-Bravo';
    const line = (len: number) => [
      { x: 0, y: 0 },
      { x: len, y: 0 }
    ];
    expect(fittedLineNameSize(line(1000), text, 16)).toBe(16); // plenty of room
    const fit = lineNameFitSize(line(200), text); // 15: shrinks to fit
    expect(fittedLineNameSize(line(200), text, 16)).toBeCloseTo(fit, 6);
    // A very short line: stops at half the normal size and overhangs.
    expect(fittedLineNameSize(line(20), text, 16)).toBe(16 * LINE_NAME_MIN_SCALE);
  });

  it('readableLineNameSize grows a name when zoomed out, but never past its line', () => {
    const long = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 }
    ];
    const label = placeLineName(long, 'Tie 1', P('middle', 'above', 'parallel'))!; // 12, may grow to fit 900
    expect(label.maxFontSize).toBeCloseTo(lineNameFitSize(long, 'Tie 1'), 6);
    // In sync up close: at/above 1 px/unit the layout size wins (no 18px cap).
    expect(readableLineNameSize(label, 1, 11)).toBe(12);
    expect(readableLineNameSize(label, 4, 11)).toBe(12);
    // Zoomed out: grown to 11px on screen…
    expect(readableLineNameSize(label, 0.5, 11) * 0.5).toBeCloseTo(11, 6);
    // …until it fills 90% of its line, then it shrinks with the drawing.
    expect(readableLineNameSize(label, 0.001, 11)).toBeCloseTo(label.maxFontSize, 6);
    // Unknown scale (SSR): the layout size.
    expect(readableLineNameSize(label, 0, 11)).toBe(12);
    expect(readableLineNameSize(label, Number.NaN, 11)).toBe(12);
  });

  it('a name already overhanging its short line never grows with the zoom', () => {
    const tiny = [
      { x: 0, y: 0 },
      { x: 20, y: 0 }
    ];
    const label = placeLineName(tiny, 'L-220 kV Alpha-Bravo', P('middle', 'above', 'parallel'), 0, 6)!;
    expect(label.maxFontSize).toBe(6);
    expect(readableLineNameSize(label, 0.01, 11)).toBe(6);
  });

  it('returns null for an empty name or a degenerate line', () => {
    expect(placeLineName(H, '')).toBeNull();
    expect(placeLineName([{ x: 0, y: 0 }], 'T')).toBeNull();
  });
});

describe('Line names — layout + export', () => {
  function named(placement?: LineNamePlacement, kind?: string) {
    const doc = buildSouthComposite();
    doc.resolveChildren(resolver());
    const engine = new CompositeLayoutEngine();
    const link = engine.layout(doc).links.find((l) => l.connectionId === SHARED_LINK_ID)!;
    const line = CompositeLine.fromLink(link, { name: 'Tie 1', namePlacement: placement });
    if (kind) line.kind = kind;
    doc.addLine(line);
    return { doc, engine };
  }

  it('legacy path: a named line carries a nameLabel inside the bounds', () => {
    const { doc, engine } = named();
    const layout = engine.layout(doc);
    const ln = layout.lines.find((l) => l.line.id === SHARED_LINK_ID)!;
    expect(ln.nameLabel).toMatchObject({ text: 'Tie 1' });
    const b = ln.nameLabel!.box;
    expect(b.x).toBeGreaterThanOrEqual(layout.bounds.x);
    expect(b.y).toBeGreaterThanOrEqual(layout.bounds.y);
    expect(b.x + b.width).toBeLessThanOrEqual(layout.bounds.x + layout.bounds.width + 1e-9);
  });

  it('an unnamed line has no nameLabel', () => {
    const doc = buildSouthCompositeWithLine();
    doc.resolveChildren(resolver());
    for (const ln of new CompositeLayoutEngine().layout(doc).lines) expect(ln.nameLabel).toBeUndefined();
  });

  it('floating path (box view): a named line carries a nameLabel', () => {
    const sub = (id: string, dir: ExternalDirection) =>
      buildDocument({
        meta: { id, name: id.toUpperCase(), substation: id, voltageKv: 220 },
        busbars: [{ label: 'BB', row: 0 }],
        bays: [
          {
            col: 0,
            positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: 'T', direction: dir, id: 'tie' } }]
          }
        ]
      });
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true, defaultRouting: 'orthogonal' });
    doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'a', x: 0, y: 0 }));
    doc.addChild(DiagramInstance.of({ id: 'b', libraryId: 'b', x: 0, y: 400 }));
    doc.resolveChildren(
      new MapResolver(
        new Map([
          ['a', Serializer.toJSON(sub('a', 'down'))],
          ['b', Serializer.toJSON(sub('b', 'up'))]
        ])
      )
    );
    const engine = new CompositeLayoutEngine();
    const link = engine.layout(doc).links[0];
    doc.addLine(CompositeLine.fromLink(link, { name: 'Tie 1' }));
    const ln = engine.layout(doc).lines[0];
    // A vertical tie: the parallel name reads bottom→top.
    expect(ln.nameLabel).toMatchObject({ text: 'Tie 1', rotation: -90 });
  });

  it('a transformer line at the midpoint pushes its name clear of the glyph', () => {
    const plain = named().engine.layout(named().doc).lines[0].nameLabel!;
    const t = named(undefined, 'transformer');
    const xf = t.engine.layout(t.doc).lines[0].nameLabel!;
    expect(Math.hypot(xf.x - plain.x, xf.y - plain.y)).toBeGreaterThan(10);
  });

  it('lineNameLayout re-places a laid-out name exactly as the layout does', () => {
    const { doc, engine } = named({ along: 'middle', side: 'below', orientation: 'perpendicular' });
    const ln = engine.layout(doc).lines[0];
    expect(lineNameLayout(ln)).toEqual(ln.nameLabel);
    // At twice the size the gap doubles too: the near edge sits twice as far.
    const big = lineNameLayout(ln, 2 * LINE_NAME_FONT_SIZE)!;
    expect(big.fontSize).toBe(2 * LINE_NAME_FONT_SIZE);
    const unnamed = { ...ln, line: CompositeLine.fromJSON({ ...ln.line.toJSON(), name: undefined }) };
    expect(lineNameLayout(unnamed)).toBeNull();
  });

  it('the lineNameFontSize option sizes names on screen and in the export', () => {
    const { doc } = named();
    const engine = new CompositeLayoutEngine(undefined, undefined, undefined, { lineNameFontSize: 16 });
    const nl = engine.layout(doc).lines[0].nameLabel!;
    expect(nl.fontSize).toBe(16);
    expect(nl.maxFontSize).toBeGreaterThanOrEqual(16);
    const svg = new CompositeSvgExporter(engine).export(doc);
    expect(svg).toMatch(/font-size="16"[^>]*>Tie 1</);
  });

  it('exports the name as Office-safe rotated text; unnamed output is untouched', () => {
    const { doc } = named({ along: 'middle', side: 'above', orientation: 'perpendicular' });
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).toContain('>Tie 1</text>');
    expect(svg).toMatch(/<g transform="rotate\(-?\d/);
    expect(svg).not.toContain('class=');
    expect(svg).not.toContain('<style');

    // Clearing the name restores the exact unnamed export.
    const unnamed = buildSouthComposite();
    unnamed.resolveChildren(resolver());
    unnamed.addLine(
      CompositeLine.fromLink(
        new CompositeLayoutEngine().layout(unnamed).links.find((l) => l.connectionId === SHARED_LINK_ID)!
      )
    );
    const base = new CompositeSvgExporter().export(unnamed);
    doc.setLineName(SHARED_LINK_ID, undefined, undefined);
    expect(new CompositeSvgExporter().export(doc).replace(/\d{4}-\d\d-\d\dT[^"<]*/g, '')).toBe(
      base.replace(/\d{4}-\d\d-\d\dT[^"<]*/g, '')
    );
  });
});
