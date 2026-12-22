import { describe, it, expect } from 'vitest';
import type { ExternalDirection, LineVertexJson } from '@sld-kit/schema';
import {
  AddTowerCommand,
  CommandStack,
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSerializer,
  CompositeSvgExporter,
  TOWER_BAR_MIN_TICK,
  TOWER_BAR_OVERHANG,
  TOWER_CIRCLE_RADIUS,
  filterLayout,
  CompositeTower,
  DiagramInstance,
  DuplicateIdError,
  MapResolver,
  MoveTowersCommand,
  RemoveTowerCommand,
  Serializer,
  UpdateTowerCommand,
  addTowerOnLineCommand,
  attachLineToTowerCommand,
  buildDocument,
  detachLineFromTowerCommand,
  nextTowerName,
  pinTowerCommand,
  removeTowerCommand,
  towerClickOnLine,
  segmentAt,
  type BaySpec,
  type CompositeLayout,
  type Point,
  type Rect
} from '../src';
import { offsetOrthogonal } from '../src/composite/polyline';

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
const tower = (towerId: string): LineVertexJson => ({ kind: 'tower', towerId });

/**
 * A feeds B and C over two lines (box view, orthogonal). Towers: T-1 pinned
 * between A and B, T-2 riding. Line `ab` passes T-1 then T-2; `ac` passes T-1.
 */
function grid() {
  const docs = {
    a: sub('a', { 'a-b': 'right', 'a-c': 'right' }),
    b: sub('b', { 'b-a': 'left' }),
    c: sub('c', { 'c-a': 'left' })
  };
  const doc = new CompositeDocument({ id: 'g', name: 'g', boxMode: true, defaultRouting: 'orthogonal' });
  doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'a', x: 0, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'b', libraryId: 'b', x: 1200, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'c', libraryId: 'c', x: 1200, y: 600 }));
  doc.addTower(new CompositeTower('t1', 'T-1', { x: 500, y: -200 }));
  doc.addTower(new CompositeTower('t2', 'T-2'));
  doc.addLine(new CompositeLine('ab', [anchor('a', 'a-b'), tower('t1'), tower('t2'), anchor('b', 'b-a')]));
  doc.addLine(new CompositeLine('ac', [anchor('a', 'a-c'), tower('t1'), anchor('c', 'c-a')]));
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

/** The point of a polyline nearest `p`. */
const nearestPointOf = (pts: Point[], p: Point): Point => {
  let best = pts[0];
  let bestD = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bestD) [best, bestD] = [q, d];
  }
  return best;
};

const onPolyline = (pts: Point[], p: Point) =>
  pts.some((q, i) => {
    if (i === 0) return false;
    const a = pts[i - 1];
    const within = (v: number, lo: number, hi: number) => v >= Math.min(lo, hi) - 1e-6 && v <= Math.max(lo, hi) + 1e-6;
    const cross = (q.x - a.x) * (p.y - a.y) - (q.y - a.y) * (p.x - a.x);
    return Math.abs(cross) < 1e-6 && within(p.x, a.x, q.x) && within(p.y, a.y, q.y);
  });

describe('CompositeTower model', () => {
  it('roundtrips towers (pinned, riding, order, lock, data) and tower vertices', () => {
    const doc = grid();
    doc.setTower({
      id: 't1',
      name: 'T-1',
      x: 500,
      y: -200,
      axis: 'h',
      circuitOrder: ['ac', 'ab'],
      locked: true,
      data: { cim: { constructionKind: 'tension' } }
    });
    const json = CompositeSerializer.toJSON(doc);
    expect(json.towers).toEqual([
      {
        id: 't1',
        name: 'T-1',
        x: 500,
        y: -200,
        axis: 'h',
        circuitOrder: ['ac', 'ab'],
        locked: true,
        data: { cim: { constructionKind: 'tension' } }
      },
      { id: 't2', name: 'T-2' }
    ]);
    expect(json.lines[0].vertices[1]).toEqual({ kind: 'tower', towerId: 't1' });
    const back = CompositeSerializer.toJSON(CompositeSerializer.fromJSON(json));
    expect(back.towers).toEqual(json.towers);
    expect(back.lines).toEqual(json.lines);
  });

  it('omits towers from the file when there are none', () => {
    const doc = new CompositeDocument({ id: 'e', name: 'e' });
    expect('towers' in CompositeSerializer.toJSON(doc)).toBe(false);
  });

  it('rejects a line attached to an unknown tower (C053)', () => {
    const json = CompositeSerializer.toJSON(grid());
    json.towers = json.towers!.filter((t) => t.id !== 't2');
    expect(() => CompositeSerializer.fromJSON(json)).toThrow(expect.objectContaining({ code: 'C053' }));
  });

  it('refuses a duplicate tower id with C062', () => {
    const doc = grid();
    try {
      doc.addTower(new CompositeTower('t1'));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DuplicateIdError);
      expect((e as DuplicateIdError).code).toBe('C062');
    }
  });

  it('derives the lines through a tower and a line’s towers in route order', () => {
    const doc = grid();
    expect(doc.linesThrough('t1').map((l) => l.id)).toEqual(['ab', 'ac']);
    expect(doc.linesThrough('t2').map((l) => l.id)).toEqual(['ab']);
    expect(doc.towersOf('ab').map((t) => t.name)).toEqual(['T-1', 'T-2']);
    expect(doc.getTower('t1')!.pinned).toBe(true);
    expect(doc.getTower('t2')!.pinned).toBe(false);
  });
});

describe('tower commands', () => {
  it('add / move / update / remove, each undoable', () => {
    const doc = grid();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new AddTowerCommand(new CompositeTower('t3', 'T-3', { x: 10, y: 20 })), doc);
    expect(doc.getTower('t3')?.position).toEqual({ x: 10, y: 20 });

    stack.execute(new MoveTowersCommand([{ id: 't3', before: { x: 10, y: 20 }, after: { x: 30, y: 40 } }]), doc);
    expect(doc.getTower('t3')?.position).toEqual({ x: 30, y: 40 });

    const before = doc.getTower('t3')!.toJSON();
    const unpinned = { ...before, x: undefined, y: undefined };
    stack.execute(new UpdateTowerCommand('Unpin tower', before, { ...unpinned, name: 'T-3b' }), doc);
    expect(doc.getTower('t3')?.pinned).toBe(false);
    expect(doc.getTower('t3')?.name).toBe('T-3b');

    stack.execute(new RemoveTowerCommand('t3'), doc);
    expect(doc.getTower('t3')).toBeUndefined();

    stack.undo(doc);
    expect(doc.getTower('t3')?.name).toBe('T-3b');
    stack.undo(doc);
    expect(doc.getTower('t3')?.toJSON()).toEqual(before);
    stack.undo(doc);
    expect(doc.getTower('t3')?.position).toEqual({ x: 10, y: 20 });
    stack.undo(doc);
    expect(doc.getTower('t3')).toBeUndefined();
  });

  it('removeTowerCommand detaches every line in the same step', () => {
    const doc = grid();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(removeTowerCommand(doc, 't1')!, doc);
    expect(doc.getTower('t1')).toBeUndefined();
    expect(doc.getLine('ab')!.towerIds()).toEqual(['t2']);
    expect(doc.getLine('ac')!.towerIds()).toEqual([]);
    stack.undo(doc);
    expect(doc.getTower('t1')).toBeDefined();
    expect(doc.getLine('ab')!.towerIds()).toEqual(['t1', 't2']);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1']);
    expect(removeTowerCommand(doc, 'nope')).toBeNull();
  });

  it('attaches a line to a tower at the segment nearest the point, once', () => {
    const doc = grid();
    doc.addTower(new CompositeTower('t3', 'T-3', { x: 1000, y: 300 }));
    const engine = new CompositeLayoutEngine();
    // `ac` runs a → T-1 → c: T-3 sits on the second stretch, so it goes after T-1.
    const cmd = attachLineToTowerCommand(doc, engine.layout(doc), 'ac', 't3');
    expect(cmd).not.toBeNull();
    cmd!.do(doc);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1', 't3']);
    expect(attachLineToTowerCommand(doc, engine.layout(doc), 'ac', 't3')).toBeNull(); // already passes it
    cmd!.undo(doc);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1']);
  });

  it('adds a tower on a line in one step: pinned on its route, attached in sequence', () => {
    const doc = grid();
    const engine = new CompositeLayoutEngine();
    const layout = engine.layout(doc);
    const drawn = layout.lines.find((l) => l.line.id === 'ac')!;
    // A click just off the line's last stretch.
    const [p, q] = drawn.points.slice(-2);
    const click = { x: (p.x + q.x) / 2 + 3, y: (p.y + q.y) / 2 + 3 };
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(addTowerOnLineCommand(doc, layout, 'ac', new CompositeTower('t9', 'T-9'), click)!, doc);
    const t9 = doc.getTower('t9')!;
    expect(t9.name).toBe('T-9');
    expect(t9.pinned).toBe(true);
    // Snapped onto the route, not where the pointer was.
    const onRoute = (pt: Point) =>
      drawn.points.some((a, i) => {
        const b = drawn.points[i + 1];
        if (!b) return false;
        const within = (v: number, u: number, w: number) => v >= Math.min(u, w) - 1e-6 && v <= Math.max(u, w) + 1e-6;
        const cross = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
        return Math.abs(cross) < 1e-6 && within(pt.x, a.x, b.x) && within(pt.y, a.y, b.y);
      });
    expect(onRoute(t9.position!)).toBe(true);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1', 't9']);
    stack.undo(doc); // one step
    expect(doc.getTower('t9')).toBeUndefined();
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1']);

    // Riding, and refused for a taken id.
    addTowerOnLineCommand(doc, layout, 'ac', new CompositeTower('t9'), click, false)!.do(doc);
    expect(doc.getTower('t9')!.pinned).toBe(false);
    expect(addTowerOnLineCommand(doc, layout, 'ac', new CompositeTower('t1'), click)).toBeNull();
  });

  it('detaches a line from a tower, keeping the tower', () => {
    const doc = grid();
    const cmd = detachLineFromTowerCommand(doc, 'ac', 't1')!;
    cmd.do(doc);
    expect(doc.getLine('ac')!.towerIds()).toEqual([]);
    expect(doc.getTower('t1')).toBeDefined();
    expect(detachLineFromTowerCommand(doc, 'ac', 't1')).toBeNull();
  });
});

/**
 * A double circuit: A feeds B (level with it) and C (below), both lines on
 * pinned towers T-1 and T-3 and riding T-2 between them.
 */
function corridor(opts: { boxMode?: boolean; riding?: string[]; order?: string[] } = {}) {
  const docs = {
    a: sub('a', { 'a-b': 'right', 'a-c': 'right' }),
    b: sub('b', { 'b-a': 'left' }),
    c: sub('c', { 'c-a': 'left' })
  };
  const boxMode = opts.boxMode ?? true;
  const doc = new CompositeDocument({
    id: 'k',
    name: 'k',
    boxMode,
    ...(boxMode ? { defaultRouting: 'orthogonal' as const } : {})
  });
  doc.addChild(DiagramInstance.of({ id: 'a', libraryId: 'a', x: 0, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'b', libraryId: 'b', x: 1200, y: 0 }));
  doc.addChild(DiagramInstance.of({ id: 'c', libraryId: 'c', x: 1200, y: 600 }));
  doc.addTower(new CompositeTower('t1', 'T-1', { x: 400, y: 40 }, undefined, opts.order));
  const riding = opts.riding ?? ['t2'];
  for (const id of riding) doc.addTower(new CompositeTower(id, id.toUpperCase().replace('T', 'T-')));
  doc.addTower(new CompositeTower('t3', 'T-3', { x: 800, y: 40 }));
  const through = ['t1', ...riding, 't3'].map(tower);
  doc.addLine(new CompositeLine('ab', [anchor('a', 'a-b'), ...through, anchor('b', 'b-a')]));
  doc.addLine(new CompositeLine('ac', [anchor('a', 'a-c'), ...through, anchor('c', 'c-a')]));
  doc.resolveChildren(new MapResolver(new Map(Object.entries(docs).map(([k, d]) => [k, Serializer.toJSON(d)]))));
  return doc;
}

const lineOf = (layout: CompositeLayout, id: string) => {
  const line = layout.lines.find((l) => l.line.id === id);
  if (!line) throw new Error(`no line ${id}`);
  return line;
};
const towerOf = (layout: CompositeLayout, id: string) => {
  const tower = layout.towers?.find((t) => t.tower.id === id);
  if (!tower) throw new Error(`no tower ${id}`);
  return tower;
};
/** The y of the one horizontal run of `points` covering x0..x1, or null. */
const runAcross = (points: Point[], x0: number, x1: number): number | null => {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (Math.abs(a.y - b.y) < 1e-6 && Math.min(a.x, b.x) <= x0 + 1e-6 && Math.max(a.x, b.x) >= x1 - 1e-6) return a.y;
  }
  return null;
};

/**
 * The corridor's lane spacing: its two circuits leave one box side from ports
 * 24 apart, so their lanes keep that spacing out of the box.
 */
const LANES = 24;

describe('towers in the layout', () => {
  it('routes each circuit through its own slot on a shared pinned tower', () => {
    const layout = new CompositeLayoutEngine().layout(grid());
    const t1 = towerOf(layout, 't1');
    expect(t1.slots.map((s) => s.lineId).sort()).toEqual(['ab', 'ac']);
    for (const slot of t1.slots) {
      const line = lineOf(layout, slot.lineId);
      expect(onPolyline(line.points, slot.at)).toBe(true);
      expect(line.handles?.vertices[1]).toEqual(slot.at);
    }
    const [p, q] = t1.slots.map((s) => s.at);
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(LANES);
  });

  it('a moved tower takes its lines along', () => {
    const doc = grid();
    doc.setTowerPosition('t1', { x: 600, y: 900 });
    const layout = new CompositeLayoutEngine().layout(doc);
    for (const slot of towerOf(layout, 't1').slots)
      expect(onPolyline(lineOf(layout, slot.lineId).points, slot.at)).toBe(true);
    expect(towerOf(layout, 't1').at).toEqual({ x: 600, y: 900 });
  });

  it('keeps a double circuit parallel between shared towers, a lane apart', () => {
    const layout = new CompositeLayoutEngine().layout(corridor());
    const yab = runAcross(lineOf(layout, 'ab').points, 400, 800);
    const yac = runAcross(lineOf(layout, 'ac').points, 400, 800);
    expect(yab).not.toBeNull();
    expect(yac).not.toBeNull();
    expect(Math.abs((yab ?? 0) - (yac ?? 0))).toBeCloseTo(LANES);
    // The circuit heading down to C runs on the lower lane, so they part without crossing.
    expect(yac ?? 0).toBeGreaterThan(yab ?? 0);
    // …and they part after the last shared tower.
    expect(lineOf(layout, 'ab').points.at(-1)?.y).toBeLessThan(100);
    expect(lineOf(layout, 'ac').points.at(-1)?.y).toBeGreaterThan(600);
  });

  it('a stored circuit order swaps the circuits, and the corridor follows', () => {
    const layout = new CompositeLayoutEngine().layout(corridor({ order: ['ac', 'ab'] }));
    expect(towerOf(layout, 't1').slots.map((s) => s.lineId)).toEqual(['ac', 'ab']);
    // T-3 has no stored order: it takes the same one, so the span stays parallel.
    expect(towerOf(layout, 't3').slots.map((s) => s.lineId)).toEqual(['ac', 'ab']);
    const yab = runAcross(lineOf(layout, 'ab').points, 400, 800) ?? 0;
    const yac = runAcross(lineOf(layout, 'ac').points, 400, 800) ?? 0;
    expect(yab - yac).toBeCloseTo(LANES);
  });

  it('spaces riding towers evenly between pinned ones, never bending the route', () => {
    const engine = new CompositeLayoutEngine();
    const bare = corridor({ riding: [] });
    const withRiding = corridor({ riding: ['t2', 't4'] });
    const before = engine.layout(bare);
    const after = new CompositeLayoutEngine().layout(withRiding);
    expect(lineOf(after, 'ab').points).toEqual(lineOf(before, 'ab').points);
    expect(lineOf(after, 'ac').points).toEqual(lineOf(before, 'ac').points);
    expect(towerOf(after, 't2').at.x).toBeCloseTo(400 + 400 / 3);
    expect(towerOf(after, 't4').at.x).toBeCloseTo(400 + 800 / 3);
    // On the corridor: one slot per circuit, on its lane.
    const t2 = towerOf(after, 't2');
    expect(t2.pinned).toBe(false);
    expect(t2.axis).toBe('h');
    expect(t2.slots.map((s) => s.at.y)).toEqual([...towerOf(after, 't1').slots.map((s) => s.at.y)]);
    // Each line's handles carry the riding towers too.
    expect(lineOf(after, 'ab').handles?.vertices).toHaveLength(6);
  });

  it('keeps a riding tower to its size when one of its circuits is re-routed away', () => {
    const doc = corridor();
    // Two bends below the corridor, either side of T-2, take `ac` off the shared stretch: it runs under T-2.
    const ac = doc.getLine('ac')!;
    const vs = [...ac.vertices];
    vs.splice(2, 0, { kind: 'point', x: 450, y: 150 });
    vs.splice(4, 0, { kind: 'point', x: 750, y: 150 });
    doc.removeLine('ac');
    doc.addLine(new CompositeLine('ac', vs, ac.kind));
    const t2 = towerOf(new CompositeLayoutEngine().layout(doc), 't2');
    const [p, q] = t2.bar;
    // Two circuits, a lane apart, plus the overhang each side: not the gap to the stray line.
    expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(LANES + 2 * TOWER_BAR_OVERHANG, 6);
    expect(t2.slots).toHaveLength(2);
  });

  it('places a riding tower on a line without pinned towers', () => {
    const doc = corridor({ riding: [] });
    const lone = new CompositeLayoutEngine().layout(doc);
    doc.addTower(new CompositeTower('r', 'R-1'));
    doc.setLineVertices('ab', [anchor('a', 'a-b'), tower('r'), anchor('b', 'b-a')]);
    const layout = new CompositeLayoutEngine().layout(doc);
    const r = towerOf(layout, 'r');
    expect(onPolyline(lineOf(layout, 'ab').points, r.at)).toBe(true);
    expect(r.slots).toHaveLength(1);
    expect(lone.lines.length).toBe(layout.lines.length);
    // One circuit: the bar still shows a tick past the circle.
    const [p, q] = r.bar;
    expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(2 * (TOWER_CIRCLE_RADIUS + TOWER_BAR_MIN_TICK), 6);
  });

  it('draws the glyph: a bar past the outer circuits, the circle in its middle, the name beyond', () => {
    const t1 = towerOf(new CompositeLayoutEngine().layout(corridor()), 't1');
    const reach = LANES / 2 + TOWER_BAR_OVERHANG;
    expect(t1.bar).toEqual([
      { x: 400, y: 40 - reach },
      { x: 400, y: 40 + reach }
    ]);
    expect(t1.circle).toEqual({ at: { x: 400, y: 40 }, r: TOWER_CIRCLE_RADIUS });
    expect(t1.nameLabel?.text).toBe('T-1');
    expect(t1.nameLabel?.y).toBeLessThan(40 - reach);
    const quiet = new CompositeLayoutEngine(undefined, undefined, undefined, { towerNames: false });
    expect(towerOf(quiet.layout(corridor()), 't1').nameLabel).toBeUndefined();
  });

  it('draws a pinned tower with no lines, and hides towers whose lines are all hidden', () => {
    const doc = corridor();
    doc.addTower(new CompositeTower('lone', 'T-9', { x: 0, y: 400 }));
    const layout = new CompositeLayoutEngine().layout(doc);
    expect(towerOf(layout, 'lone').slots).toEqual([]);
    const shown = filterLayout(layout, new Set(['a']));
    expect(shown.towers?.map((t) => t.tower.id)).toEqual(['lone']);
  });

  it('shares unchanged towers between layouts', () => {
    const doc = corridor();
    const engine = new CompositeLayoutEngine();
    const first = engine.layout(doc);
    doc.setTower({ ...doc.getTower('t3')!.toJSON(), name: 'T-3b' });
    const second = engine.layout(doc);
    expect(towerOf(second, 't1')).toBe(towerOf(first, 't1'));
    expect(towerOf(second, 't3')).not.toBe(towerOf(first, 't3'));
    expect(towerOf(second, 't3').nameLabel?.text).toBe('T-3b');
  });

  it('places towers on plain (straight, detail-view) lines too', () => {
    const layout = new CompositeLayoutEngine().layout(corridor({ boxMode: false }));
    expect(layout.boxMode).toBe(false);
    for (const id of ['t1', 't2', 't3']) {
      for (const slot of towerOf(layout, id).slots) {
        expect(onPolyline(lineOf(layout, slot.lineId).points, slot.at)).toBe(true);
      }
    }
  });

  it('keeps line texts clear of tower glyphs and names', () => {
    const doc = corridor({ riding: ['t2', 't4', 't5'] });
    const ab = doc.getLine('ab')!;
    doc.removeLine('ab');
    // Above its line, mid-route: where riding T-5's name sits.
    doc.addLine(
      new CompositeLine('ab', ab.vertices, ab.kind, undefined, undefined, 'Circuit AB-1', {
        along: 'middle',
        side: 'above',
        orientation: 'parallel'
      })
    );
    const layout = new CompositeLayoutEngine().layout(doc);
    const meets = (a: Rect, b: Rect) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const name = lineOf(layout, 'ab').nameLabel!;
    expect(name).toBeDefined();
    for (const t of layout.towers!) {
      if (t.nameLabel) expect(meets(name.box, t.nameLabel.box)).toBe(false);
    }
  });

  it('exports the glyphs Office-safe, and nothing for a composite without towers', () => {
    const doc = corridor();
    const svg = new CompositeSvgExporter().export(doc);
    expect(svg).toContain(`r="${TOWER_CIRCLE_RADIUS}"`);
    expect(svg).toContain('>T-1</text>');
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('class=');

    // Without towers: exactly the export of the same lines drawn port to port.
    const stack = new CommandStack<CompositeDocument>();
    for (const t of doc.allTowers()) stack.execute(removeTowerCommand(doc, t.id)!, doc);
    const bare = new CompositeSvgExporter().export(doc);
    expect(bare).not.toContain(`r="${TOWER_CIRCLE_RADIUS}"`);
    const plain = corridor({ riding: [] });
    for (const id of ['t1', 't3']) stack.execute(removeTowerCommand(plain, id)!, plain);
    expect(new CompositeSvgExporter().export(plain)).toBe(bare);
  });
});

describe('editing towers: the route between two towers belongs to them', () => {
  it('pins a riding tower where it is dropped, in one undoable step', () => {
    const doc = corridor();
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(new MoveTowersCommand([{ id: 't2', before: null, after: { x: 600, y: 200 } }]), doc);
    expect(doc.getTower('t2')?.position).toEqual({ x: 600, y: 200 });
    const layout = new CompositeLayoutEngine().layout(doc);
    for (const id of ['ab', 'ac']) {
      const slot = towerOf(layout, 't2').slots.find((sl) => sl.lineId === id)!;
      expect(onPolyline(lineOf(layout, id).points, slot.at)).toBe(true);
    }
    stack.undo(doc);
    expect(doc.getTower('t2')?.pinned).toBe(false);
    // A riding tower without `before: null` stays put.
    new MoveTowersCommand([{ id: 't2', before: { x: 0, y: 0 }, after: { x: 1, y: 1 } }]).do(doc);
    expect(doc.getTower('t2')?.pinned).toBe(false);
  });

  it('derives the axis the circuits go through a tower along, even at a corner', () => {
    // T-3 dragged below and just right of T-1: from the box, both circuits
    // reach T-1 horizontally, then turn down. Across a vertical axis the lower
    // circuit, arriving below the bar, would have to double back to cross it.
    const doc = corridor();
    doc.setTowerPosition('t3', { x: 460, y: 600 });
    const layout = new CompositeLayoutEngine().layout(doc);
    const t1 = towerOf(layout, 't1');
    expect(t1.axis).toBe('h');
    for (const id of ['ab', 'ac']) {
      const slot = t1.slots.find((sl) => sl.lineId === id)!;
      expect(onPolyline(lineOf(layout, id).points, slot.at)).toBe(true);
    }
  });

  it('marks the segments between two towers in the handles', () => {
    const layout = new CompositeLayoutEngine().layout(corridor());
    // a → T-1 → T-2 → T-3 → b
    expect(lineOf(layout, 'ab').handles?.betweenTowers).toEqual([false, true, true, false]);
    expect(lineOf(layout, 'ab').handles?.segments).toHaveLength(4);
  });

  it('adds a tower on a shared stretch to every circuit there', () => {
    const doc = corridor();
    const layout = new CompositeLayoutEngine().layout(doc);
    const drawn = lineOf(layout, 'ac');
    const click = drawn.handles!.segments[1]; // between T-1 and T-2
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(addTowerOnLineCommand(doc, layout, 'ac', new CompositeTower('t9', 'T-9'), click)!, doc);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1', 't9', 't2', 't3']);
    expect(doc.getLine('ab')!.towerIds()).toEqual(['t1', 't9', 't2', 't3']);
    // Centred across both circuits, not on the clicked one's lane.
    const lanes = [lineOf(layout, 'ab'), drawn].map((l) => nearestPointOf(l.points, click));
    const t9 = doc.getTower('t9')!.position!;
    expect(t9.x).toBeCloseTo((lanes[0].x + lanes[1].x) / 2);
    expect(t9.y).toBeCloseTo((lanes[0].y + lanes[1].y) / 2);
    stack.undo(doc);
    expect(doc.getLine('ab')!.towerIds()).toEqual(['t1', 't2', 't3']);
    expect(doc.getTower('t9')).toBeUndefined();
  });

  it('forces a line attached to a riding tower through it, pinning it where drawn', () => {
    const doc = grid();
    const engine = new CompositeLayoutEngine();
    const layout = engine.layout(doc);
    const drawnAt = towerOf(layout, 't2').at;
    const stack = new CommandStack<CompositeDocument>();
    stack.execute(attachLineToTowerCommand(doc, layout, 'ac', 't2')!, doc);
    expect(doc.getTower('t2')?.position).toEqual(drawnAt);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1', 't2']);
    const after = engine.layout(doc);
    const slot = towerOf(after, 't2').slots.find((sl) => sl.lineId === 'ac')!;
    expect(onPolyline(lineOf(after, 'ac').points, slot.at)).toBe(true);
    stack.undo(doc); // one step
    expect(doc.getTower('t2')?.pinned).toBe(false);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1']);
  });

  it('pins a riding tower where it is drawn, and nothing else', () => {
    const doc = grid();
    const layout = new CompositeLayoutEngine().layout(doc);
    const pin = pinTowerCommand(doc, layout, 't2')!;
    pin.do(doc);
    expect(doc.getTower('t2')?.position).toEqual(towerOf(layout, 't2').at);
    expect(pinTowerCommand(doc, layout, 't1')).toBeNull();
    expect(pinTowerCommand(doc, layout, 'nope')).toBeNull();
  });
});

describe('tower mode: a click on a line', () => {
  it('names the next tower after the highest T-n, ignoring other names', () => {
    const doc = grid(); // T-1, T-2
    expect(nextTowerName(doc)).toBe('T-3');
    doc.addTower(new CompositeTower('t7', 'T-7'));
    doc.addTower(new CompositeTower('x2', 'X-2'));
    doc.addTower(new CompositeTower('ta', 'T-a'));
    doc.addTower(new CompositeTower('tn'));
    expect(nextTowerName(doc)).toBe('T-8');
    expect(nextTowerName(doc, 'X-')).toBe('X-3');
    expect(nextTowerName(doc, 'P.')).toBe('P.1');
  });

  it('adds a pinned, named tower where a line is clicked, in one undoable step', () => {
    const doc = grid();
    const layout = new CompositeLayoutEngine().layout(doc);
    const click = lineOf(layout, 'ac').handles!.segments[0];
    const result = towerClickOnLine(doc, layout, 'ac', click, { newTowerId: 'new' });
    expect(result).toMatchObject({ action: 'add', towerId: 'new' });
    const stack = new CommandStack<CompositeDocument>();
    if (result.action !== 'add') throw new Error('expected add');
    stack.execute(result.command, doc);
    expect(doc.getTower('new')).toMatchObject({ name: 'T-3', pinned: true });
    expect(doc.getLine('ac')!.towerIds()).toEqual(['new', 't1']);
    stack.undo(doc);
    expect(doc.getTower('new')).toBeUndefined();
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1']);
  });

  it('adds on a shared stretch to every circuit there', () => {
    const doc = corridor();
    const layout = new CompositeLayoutEngine().layout(doc);
    const click = lineOf(layout, 'ac').handles!.segments[1]; // between T-1 and T-2
    const result = towerClickOnLine(doc, layout, 'ac', click, { newTowerId: 'mid' });
    if (result.action !== 'add') throw new Error('expected add');
    result.command.do(doc);
    expect(doc.getLine('ab')!.towerIds()).toEqual(['t1', 'mid', 't2', 't3']);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1', 'mid', 't2', 't3']);
  });

  it('attaches the line to a selected riding tower, pinning it where drawn', () => {
    const doc = grid();
    const layout = new CompositeLayoutEngine().layout(doc);
    const drawnAt = towerOf(layout, 't2').at;
    const result = towerClickOnLine(doc, layout, 'ac', lineOf(layout, 'ac').handles!.segments[1], {
      selectedTowerId: 't2'
    });
    expect(result).toMatchObject({ action: 'attach', towerId: 't2' });
    const stack = new CommandStack<CompositeDocument>();
    if (result.action !== 'attach') throw new Error('expected attach');
    stack.execute(result.command, doc);
    expect(doc.getTower('t2')?.position).toEqual(drawnAt);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1', 't2']);
    stack.undo(doc);
    expect(doc.getTower('t2')?.pinned).toBe(false);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t1']);
  });

  it("places a line in a pinned tower's sequence by the tower, not the click", () => {
    const doc = grid();
    // A pinned tower near the start of `ac`, before T-1.
    const layout0 = new CompositeLayoutEngine().layout(doc);
    const near = lineOf(layout0, 'ac').handles!.segments[0];
    doc.addTower(new CompositeTower('t5', 'T-5', { ...near }));
    const layout = new CompositeLayoutEngine().layout(doc);
    // Clicked past T-1, on the far segment.
    const result = towerClickOnLine(doc, layout, 'ac', lineOf(layout, 'ac').handles!.segments[1], {
      selectedTowerId: 't5'
    });
    if (result.action !== 'attach') throw new Error('expected attach');
    result.command.do(doc);
    expect(doc.getLine('ac')!.towerIds()).toEqual(['t5', 't1']);
    expect(doc.getTower('t5')?.position).toEqual(near);
  });

  it('returns a code when there is nothing to do', () => {
    const doc = grid();
    const layout = new CompositeLayoutEngine().layout(doc);
    const at = { x: 0, y: 0 };
    expect(towerClickOnLine(doc, layout, 'nope', at)).toEqual({ action: 'none', reason: 'line-not-drawn' });
    expect(towerClickOnLine(doc, layout, 'ac', at, { selectedTowerId: 'gone' })).toEqual({
      action: 'none',
      reason: 'tower-missing'
    });
    expect(towerClickOnLine(doc, layout, 'ac', at, { selectedTowerId: 't1' })).toEqual({
      action: 'none',
      reason: 'already-passes'
    });
  });
});

describe('offsetOrthogonal', () => {
  it('offsets an orthogonal route to the right of its direction', () => {
    const z = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 100, y: 100 }
    ];
    expect(offsetOrthogonal(z, 10)).toEqual([
      { x: 0, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 110 },
      { x: 100, y: 110 }
    ]);
  });

  it('steps a straight run between lanes at its middle', () => {
    expect(
      offsetOrthogonal(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 }
        ],
        -8,
        8
      )
    ).toEqual([
      { x: 0, y: -8 },
      { x: 50, y: -8 },
      { x: 50, y: 8 },
      { x: 100, y: 8 }
    ]);
  });
});

describe('segmentAt', () => {
  it('finds the stretch between two vertices a point falls on', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 }
    ];
    const vertices = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 }
    ];
    expect(segmentAt(pts, vertices, { x: 40, y: 5 })).toBe(0);
    expect(segmentAt(pts, vertices, { x: 95, y: 60 })).toBe(1);
  });
});
