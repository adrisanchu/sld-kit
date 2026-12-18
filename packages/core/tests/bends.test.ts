import { describe, it, expect } from 'vitest';
import type { ExternalDirection, LineRouting, LineVertexJson } from '@sld-kit/schema';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  DiagramInstance,
  MapResolver,
  OrthogonalRouter,
  Port,
  Serializer,
  buildDocument,
  joinLegs,
  lineChordFrame,
  relativeBends,
  segmentMidpoints,
  type BaySpec,
  type CompositeLayout,
  type Point
} from '../src';

/** One single-bus substation with a line bay per feeder (id → exit side). */
const sub = (id: string, feeders: Record<string, ExternalDirection>) =>
  buildDocument({
    meta: { id, name: id.toUpperCase(), voltageKv: 220 },
    busbars: [{ label: 'BB', row: 0 }],
    bays: Object.entries(feeders).map(([fid, direction], col): BaySpec => ({
      col,
      positions: [{ type: 'line', row: 1, feeder: { asset: 'line', label: fid, direction, id: fid } }]
    }))
  });

const anchor = (instanceId: string, connectionId: string): LineVertexJson => ({
  kind: 'anchor',
  instanceId,
  connectionId
});

/**
 * A (feeder leaving right) and B (feeder leaving left) far apart and offset, in
 * box view, joined by one line whose interior vertices are `bends`.
 */
function twoBoxes(bends: LineVertexJson[], routing: LineRouting = 'orthogonal') {
  const docs = { a: sub('a', { 'a-b': 'right' }), b: sub('b', { 'b-a': 'left' }) };
  const doc = new CompositeDocument({ id: 'x', name: 'x', boxMode: true, defaultRouting: routing });
  doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'a', x: 0, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'b', libraryId: 'b', x: 1200, y: 600 }));
  doc.addLine(new CompositeLine('ab', [anchor('a', 'a-b'), ...bends, anchor('b', 'b-a')]));
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

const lineOf = (layout: CompositeLayout, id = 'ab') => layout.lines.find((l) => l.line.id === id)!;
const axisAligned = (pts: Point[]) => pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y);
const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** Whether `p` lies on the polyline. */
function onPolyline(pts: Point[], p: Point): boolean {
  return pts.some((q, i) => {
    if (i === 0) return false;
    const a = pts[i - 1];
    const within = (v: number, lo: number, hi: number) => v >= Math.min(lo, hi) - 1e-6 && v <= Math.max(lo, hi) + 1e-6;
    const cross = (q.x - a.x) * (p.y - a.y) - (q.y - a.y) * (p.x - a.x);
    return Math.abs(cross) < 1e-6 && within(p.x, a.x, q.x) && within(p.y, a.y, q.y);
  });
}

/** Whether any run doubles straight back over the one before it. */
function doublesBack(pts: Point[]): boolean {
  return pts.some((p, i) => {
    if (i < 2) return false;
    const [a, b] = [pts[i - 2], pts[i - 1]];
    const d1 = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
    const d2 = { x: Math.sign(p.x - b.x), y: Math.sign(p.y - b.y) };
    return d1.x === -d2.x && d1.y === -d2.y;
  });
}

describe('OrthogonalRouter.routeLegs', () => {
  const router = new OrthogonalRouter();
  const a = new Port({ x: 0, y: 0 }, 'right');
  const b = new Port({ x: 800, y: 400 }, 'left');

  it('passes exactly through every via point, axis-aligned, one leg per stretch', () => {
    const via = [
      { x: 200, y: 300 },
      { x: 500, y: 100 }
    ];
    const legs = router.routeLegs(a, via, b);
    expect(legs).toHaveLength(3);
    expect(legs[0][0]).toEqual(a.point);
    expect(legs[2][legs[2].length - 1]).toEqual(b.point);
    // Each leg starts where the previous one ends, on a via point.
    expect(legs[0][legs[0].length - 1]).toEqual(via[0]);
    expect(legs[1][0]).toEqual(via[0]);
    expect(legs[1][legs[1].length - 1]).toEqual(via[1]);
    const pts = joinLegs(legs);
    expect(axisAligned(pts)).toBe(true);
    for (const v of via) expect(onPolyline(pts, v)).toBe(true);
    expect(doublesBack(pts)).toBe(false);
  });

  it('leaves and enters each port along its side', () => {
    const pts = joinLegs(router.routeLegs(a, [{ x: 400, y: -200 }], b));
    expect(pts[1].y).toBe(a.point.y);
    expect(pts[1].x).toBeGreaterThan(a.point.x); // out to the right
    const [p, q] = [pts[pts.length - 2], pts[pts.length - 1]];
    expect(p.y).toBe(q.y);
    expect(p.x).toBeLessThan(q.x); // into B from its left side
  });

  it('turns at a bend behind the line instead of doubling back', () => {
    // The bend sits behind A's exit: the route must not reverse along its stub.
    const pts = joinLegs(router.routeLegs(a, [{ x: -300, y: 200 }], b));
    expect(onPolyline(pts, { x: -300, y: 200 })).toBe(true);
    expect(doublesBack(pts)).toBe(false);
  });

  it('ends at the last via point when there is no far port (a free end)', () => {
    const legs = router.routeLegs(a, [{ x: 300, y: 300 }], null);
    expect(legs).toHaveLength(1);
    expect(legs[0][legs[0].length - 1]).toEqual({ x: 300, y: 300 });
  });

  it('is deterministic', () => {
    const via = [{ x: 250, y: 350 }];
    expect(router.routeLegs(a, via, b)).toEqual(router.routeLegs(a, via, b));
  });
});

describe('box view: orthogonal lines honour their bends', () => {
  it('routes through a `point` bend instead of ignoring it', () => {
    const bend = { x: 600, y: -200 };
    const ln = lineOf(new CompositeLayoutEngine().layout(twoBoxes([{ kind: 'point', ...bend }])));
    expect(axisAligned(ln.points)).toBe(true);
    expect(onPolyline(ln.points, bend)).toBe(true);
    // Without the bend the route never goes that far up.
    const plain = lineOf(new CompositeLayoutEngine().layout(twoBoxes([])));
    expect(onPolyline(plain.points, bend)).toBe(false);
  });

  it('resolves a `rel` bend against the port chord, so it follows a moved box', () => {
    const engine = new CompositeLayoutEngine();
    const doc = twoBoxes([{ kind: 'rel', t: 0.5, ox: 0, oy: -400 }]);
    const ln = lineOf(engine.layout(doc));
    const [pa, pb] = [ln.handles!.vertices[0], ln.handles!.vertices[2]];
    const bend = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 - 400 };
    expect(ln.handles!.vertices[1]).toEqual(bend);
    expect(onPolyline(ln.points, bend)).toBe(true);

    doc.setChildTransform('b', 1600, 600, 0);
    const moved = lineOf(engine.layout(doc));
    expect(moved.handles!.vertices[1].x).toBeGreaterThan(bend.x); // half of B's move
    expect(onPolyline(moved.points, moved.handles!.vertices[1])).toBe(true);
  });

  it('passes several bends in order', () => {
    const bends = [
      { x: 400, y: -300 },
      { x: 900, y: 900 }
    ];
    const ln = lineOf(new CompositeLayoutEngine().layout(twoBoxes(bends.map((b) => ({ kind: 'point', ...b })))));
    expect(axisAligned(ln.points)).toBe(true);
    for (const b of bends) expect(onPolyline(ln.points, b)).toBe(true);
  });

  it('curved takes the same route and reports its corner radius', () => {
    const v: LineVertexJson[] = [{ kind: 'point', x: 600, y: -200 }];
    const ortho = lineOf(new CompositeLayoutEngine().layout(twoBoxes(v)));
    const curved = lineOf(new CompositeLayoutEngine().layout(twoBoxes(v, 'curved')));
    expect(curved.points).toEqual(ortho.points);
    expect(curved.cornerRadius).toBeGreaterThan(0);
  });

  it('a line without bends routes exactly as before', () => {
    const ln = lineOf(new CompositeLayoutEngine().layout(twoBoxes([])));
    expect(ln.points.length).toBe(4); // stub, Z jog, stub → one Z
  });

  it('frozen layout keeps the route until the bend moves', () => {
    const engine = new CompositeLayoutEngine(undefined, undefined, undefined, { freeze: true });
    const doc = twoBoxes([{ kind: 'point', x: 600, y: -200 }]);
    const before = lineOf(engine.layout(doc)).points;
    expect(lineOf(engine.layout(doc)).points).toEqual(before);
    doc.setLineVertices('ab', [anchor('a', 'a-b'), { kind: 'point', x: 600, y: 1000 }, anchor('b', 'b-a')]);
    const after = lineOf(engine.layout(doc)).points;
    expect(after).not.toEqual(before);
    expect(onPolyline(after, { x: 600, y: 1000 })).toBe(true);
  });
});

describe('line handles', () => {
  it('maps one handle per vertex and one add-point per segment, on the drawn line', () => {
    const ln = lineOf(new CompositeLayoutEngine().layout(twoBoxes([{ kind: 'point', x: 600, y: -200 }])));
    const h = ln.handles!;
    expect(h.vertices).toHaveLength(3);
    expect(h.segments).toHaveLength(2);
    expect(near(h.vertices[0], ln.points[0])).toBe(true);
    expect(near(h.vertices[2], ln.points[ln.points.length - 1])).toBe(true);
    for (const s of h.segments) expect(onPolyline(ln.points, s)).toBe(true);
  });

  it('straight lines get handles too', () => {
    const ln = lineOf(new CompositeLayoutEngine().layout(twoBoxes([{ kind: 'point', x: 600, y: -200 }], 'straight')));
    expect(ln.handles!.vertices[1]).toEqual({ x: 600, y: -200 });
    expect(ln.handles!.segments).toHaveLength(2);
  });

  it('a dragged point converts to `rel` and resolves back where it was dropped', () => {
    const engine = new CompositeLayoutEngine();
    const doc = twoBoxes([{ kind: 'point', x: 600, y: -200 }]);
    const ln = lineOf(engine.layout(doc));
    const dropped = { x: 700, y: -250 };
    const frame = lineChordFrame(ln.line.vertices, ln.handles!.vertices)!;
    doc.setLineVertices('ab', [anchor('a', 'a-b'), { kind: 'rel', ...frame.toRel(dropped) }, anchor('b', 'b-a')]);
    const back = lineOf(engine.layout(doc)).handles!.vertices[1];
    expect(back.x).toBeCloseTo(dropped.x, 6);
    expect(back.y).toBeCloseTo(dropped.y, 6);
  });
});

describe('relativeBends / segmentMidpoints', () => {
  it('rewrites point bends as rel against the anchor chord, leaving anchors', () => {
    const vertices: LineVertexJson[] = [anchor('a', 'x'), { kind: 'point', x: 50, y: 20 }, anchor('b', 'y')];
    const out = relativeBends(vertices, [
      { x: 0, y: 0 },
      { x: 50, y: 20 },
      { x: 100, y: 0 }
    ]);
    expect(out[0]).toEqual(vertices[0]);
    expect(out[1]).toEqual({ kind: 'rel', t: 0.5, ox: 0, oy: 20 });
  });

  it('keeps vertices as they are without two anchors', () => {
    const vertices: LineVertexJson[] = [anchor('a', 'x'), { kind: 'point', x: 5, y: 5 }];
    expect(
      relativeBends(vertices, [
        { x: 0, y: 0 },
        { x: 5, y: 5 }
      ])
    ).toEqual(vertices);
  });

  it('puts each segment point halfway along the run between its vertices', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 300, y: 100 }
    ];
    // Vertices at the ends and at (100, 50), mid-way down the vertical run.
    const mids = segmentMidpoints(pts, [
      { x: 0, y: 0 },
      { x: 100, y: 50 },
      { x: 300, y: 100 }
    ]);
    expect(mids).toEqual([
      { x: 75, y: 0 },
      { x: 175, y: 100 }
    ]);
  });
});
