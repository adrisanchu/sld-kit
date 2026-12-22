import type { LineVertexJson } from '@sld-kit/schema';
import { BatchCommand, type Command } from '../commands/Command';
import type { Point } from '../layout/geometry';
import type { CompositeDocument } from './CompositeDocument';
import type { CompositeLayout } from './CompositeLayoutEngine';
import { CompositeTower } from './CompositeTower';
import { AddTowerCommand, RemoveTowerCommand, UpdateLineCommand, UpdateTowerCommand } from './commands';
import { nearestPointOn, segmentAt } from './polyline';

/**
 * Delete a tower together with every line's `tower` vertex naming it, as one
 * undoable step: the lines stay, now routed without it. `null` when the tower
 * doesn't exist.
 */
export function removeTowerCommand(doc: CompositeDocument, towerId: string): Command<CompositeDocument> | null {
  if (!doc.getTower(towerId)) return null;
  const detach = doc.linesThrough(towerId).map(
    (line) =>
      new UpdateLineCommand(
        'Detach line from tower',
        line.id,
        line.vertices.map((v) => ({ ...v })),
        line.vertices.filter((v) => !(v.kind === 'tower' && v.towerId === towerId))
      )
  );
  return new BatchCommand('Delete tower', [...detach, new RemoveTowerCommand(towerId)]);
}

/**
 * Pin a riding tower where the layout draws it, so the lines through it pass
 * there from now on. `null` when the tower is already pinned, missing, or not
 * drawn. Editors batch it with a new line drawn through the tower, so the line
 * is forced through it like an attached one.
 */
export function pinTowerCommand(
  doc: CompositeDocument,
  layout: CompositeLayout,
  towerId: string
): Command<CompositeDocument> | null {
  const tower = doc.getTower(towerId);
  const drawn = (layout.towers ?? []).find((t) => t.tower.id === towerId);
  if (!tower || tower.pinned || !drawn) return null;
  const before = tower.toJSON();
  return new UpdateTowerCommand('Pin tower', before, { ...before, x: drawn.at.x, y: drawn.at.y });
}

/**
 * Attach a line to a tower: insert a `tower` vertex into the line where `at`
 * falls on its drawn route (the segment nearest `at`, between two existing
 * vertices), so the tower takes its place in the line's tower sequence. `at`
 * defaults to the tower's position (where the layout draws a riding one).
 * Reads the line's `handles` from `layout`; without them (some vertex didn't
 * resolve) the tower goes just before the line's last vertex.
 *
 * The line is then forced through the tower: a riding tower is pinned where
 * it's drawn ({@link pinTowerCommand}), in the same undoable step.
 *
 * `null` when the line or tower is missing, the line already passes the tower,
 * or there's no point to place it by.
 */
export function attachLineToTowerCommand(
  doc: CompositeDocument,
  layout: CompositeLayout,
  lineId: string,
  towerId: string,
  at?: Point
): Command<CompositeDocument> | null {
  const tower = doc.getTower(towerId);
  const where = at ?? tower?.position ?? (layout.towers ?? []).find((t) => t.tower.id === towerId)?.at;
  if (!tower || !where) return null;
  const attach = insertTowerVertex(doc, layout, lineId, towerId, where);
  const pin = pinTowerCommand(doc, layout, towerId);
  return attach && pin ? new BatchCommand('Attach line to tower', [pin, attach]) : attach;
}

/** The `tower` vertex insert for `attachLineToTowerCommand` (the tower need not exist yet). */
function insertTowerVertex(
  doc: CompositeDocument,
  layout: CompositeLayout,
  lineId: string,
  towerId: string,
  where: Point
): Command<CompositeDocument> | null {
  const line = doc.getLine(lineId);
  if (!line) return null;
  const drawn = layout.lines.find((l) => l.line.id === lineId);
  const segment = drawn?.handles ? segmentAt(drawn.points, drawn.handles.vertices, where) : -1;
  return insertTowerAt(doc, lineId, towerId, segment >= 0 ? segment + 1 : line.vertices.length - 1);
}

/** Insert a `tower` vertex at vertex index `index` of a line; `null` when it already passes the tower. */
function insertTowerAt(
  doc: CompositeDocument,
  lineId: string,
  towerId: string,
  index: number
): Command<CompositeDocument> | null {
  const line = doc.getLine(lineId);
  if (!line || line.towerIds().includes(towerId)) return null;
  const before = line.vertices.map((v) => ({ ...v }));
  const vertex: LineVertexJson = { kind: 'tower', towerId };
  const after = [...before.slice(0, index), vertex, ...before.slice(index)];
  return new UpdateLineCommand('Attach line to tower', lineId, before, after);
}

/**
 * The other lines sharing the stretch of `lineId` between its vertices `segment`
 * and `segment + 1`, when both are towers: every line with the same two towers
 * next to each other, and where a tower between them goes (vertex index).
 */
function sharedStretch(doc: CompositeDocument, lineId: string, segment: number): { lineId: string; index: number }[] {
  const vs = doc.getLine(lineId)?.vertices ?? [];
  const [a, b] = [vs[segment], vs[segment + 1]];
  if (a?.kind !== 'tower' || b?.kind !== 'tower') return [];
  const out: { lineId: string; index: number }[] = [];
  for (const other of doc.allLines()) {
    if (other.id === lineId) continue;
    const ids = other.vertices.map((v) => (v.kind === 'tower' ? v.towerId : null));
    const i = ids.indexOf(a.towerId);
    const j = ids.indexOf(b.towerId);
    if (i >= 0 && j >= 0 && Math.abs(i - j) === 1) out.push({ lineId: other.id, index: Math.max(i, j) });
  }
  return out;
}

/**
 * Add a tower on a line, as one undoable step: the new tower (its fields from
 * `tower`; only `position` is ignored) is pinned where `at` falls on the line's
 * drawn route — or rides it, with `pinned: false` — and the line is attached
 * to it in sequence. On a stretch between two towers that other lines share
 * (a double circuit), every one of them is attached too, so the tower carries
 * every circuit there, pinned centred across them. `null` when the line isn't laid out or the tower id is
 * taken.
 */
export function addTowerOnLineCommand(
  doc: CompositeDocument,
  layout: CompositeLayout,
  lineId: string,
  tower: CompositeTower,
  at: Point,
  pinned = true
): Command<CompositeDocument> | null {
  const drawn = layout.lines.find((l) => l.line.id === lineId);
  const on = drawn ? nearestPointOn(drawn.points, at) : null;
  if (!on || doc.getTower(tower.id)) return null;
  const attach = insertTowerVertex(doc, layout, lineId, tower.id, on);
  if (!attach || !drawn) return null;
  const segment = drawn.handles ? segmentAt(drawn.points, drawn.handles.vertices, on) : -1;
  const others = segment >= 0 ? sharedStretch(doc, lineId, segment) : [];
  const placed = CompositeTower.fromJSON({ ...tower.toJSON(), x: undefined, y: undefined });
  // On a shared stretch the tower sits across every circuit, centred on them
  // (each circuit runs a lane off the centre), not on the clicked one's lane.
  const across = [
    on,
    ...others.flatMap((o) => {
      const points = layout.lines.find((l) => l.line.id === o.lineId)?.points;
      return (points && nearestPointOn(points, on)) ?? [];
    })
  ];
  const centre = {
    x: across.reduce((sum, p) => sum + p.x, 0) / across.length,
    y: across.reduce((sum, p) => sum + p.y, 0) / across.length
  };
  if (pinned) placed.position = centre;
  return new BatchCommand('Add tower', [
    new AddTowerCommand(placed),
    attach,
    ...others.flatMap((o) => insertTowerAt(doc, o.lineId, tower.id, o.index) ?? [])
  ]);
}

/**
 * Detach a line from a tower (drop its `tower` vertex); the tower stays. `null`
 * when the line doesn't pass the tower.
 */
export function detachLineFromTowerCommand(
  doc: CompositeDocument,
  lineId: string,
  towerId: string
): Command<CompositeDocument> | null {
  const line = doc.getLine(lineId);
  if (!line?.towerIds().includes(towerId)) return null;
  return new UpdateLineCommand(
    'Detach line from tower',
    lineId,
    line.vertices.map((v) => ({ ...v })),
    line.vertices.filter((v) => !(v.kind === 'tower' && v.towerId === towerId))
  );
}
