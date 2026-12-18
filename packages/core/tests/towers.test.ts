import { describe, it, expect } from 'vitest';
import type { ExternalDirection, LineVertexJson } from '@sld-kit/schema';
import {
  AddTowerCommand,
  CommandStack,
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSerializer,
  CompositeTower,
  DiagramInstance,
  DuplicateIdError,
  MapResolver,
  MoveTowersCommand,
  RemoveTowerCommand,
  Serializer,
  UpdateTowerCommand,
  attachLineToTowerCommand,
  buildDocument,
  detachLineFromTowerCommand,
  removeTowerCommand,
  segmentAt,
  type BaySpec,
  type Point
} from '../src';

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

  it('detaches a line from a tower, keeping the tower', () => {
    const doc = grid();
    const cmd = detachLineFromTowerCommand(doc, 'ac', 't1')!;
    cmd.do(doc);
    expect(doc.getLine('ac')!.towerIds()).toEqual([]);
    expect(doc.getTower('t1')).toBeDefined();
    expect(detachLineFromTowerCommand(doc, 'ac', 't1')).toBeNull();
  });
});

describe('towers in the layout (before shared spans)', () => {
  it('routes a line through its pinned tower, with a handle on it', () => {
    const doc = grid();
    const ac = new CompositeLayoutEngine().layout(doc).lines.find((l) => l.line.id === 'ac')!;
    expect(onPolyline(ac.points, { x: 500, y: -200 })).toBe(true);
    expect(ac.handles?.vertices[1]).toEqual({ x: 500, y: -200 });
  });

  it('a moved tower takes its lines along', () => {
    const doc = grid();
    const engine = new CompositeLayoutEngine();
    doc.setTowerPosition('t1', { x: 600, y: 900 });
    const ac = engine.layout(doc).lines.find((l) => l.line.id === 'ac')!;
    expect(onPolyline(ac.points, { x: 600, y: 900 })).toBe(true);
  });

  it('still draws a line attached to a riding tower', () => {
    const ab = new CompositeLayoutEngine().layout(grid()).lines.find((l) => l.line.id === 'ab')!;
    expect(ab.points.length).toBeGreaterThan(1);
    expect(onPolyline(ab.points, { x: 500, y: -200 })).toBe(true);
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
