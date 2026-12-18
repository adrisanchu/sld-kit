import type { LineVertexJson } from '@sld-kit/schema';
import { BatchCommand, type Command } from '../commands/Command';
import type { Point } from '../layout/geometry';
import type { CompositeDocument } from './CompositeDocument';
import type { CompositeLayout } from './CompositeLayoutEngine';
import { CompositeTower } from './CompositeTower';
import { AddTowerCommand, RemoveTowerCommand, UpdateLineCommand } from './commands';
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
 * Attach a line to a tower: insert a `tower` vertex into the line where `at`
 * falls on its drawn route (the segment nearest `at`, between two existing
 * vertices), so the tower takes its place in the line's tower sequence. `at`
 * defaults to the tower's pinned position; pass the clicked point for a riding
 * tower. Reads the line's `handles` from `layout`; without them (some vertex
 * didn't resolve) the tower goes just before the line's last vertex.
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
  const where = at ?? tower?.position;
  if (!tower || !where) return null;
  return insertTowerVertex(doc, layout, lineId, towerId, where);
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
  if (!line || line.towerIds().includes(towerId)) return null;
  const drawn = layout.lines.find((l) => l.line.id === lineId);
  const segment = drawn?.handles ? segmentAt(drawn.points, drawn.handles.vertices, where) : -1;
  const index = segment >= 0 ? segment + 1 : line.vertices.length - 1;
  const before = line.vertices.map((v) => ({ ...v }));
  const vertex: LineVertexJson = { kind: 'tower', towerId };
  const after = [...before.slice(0, index), vertex, ...before.slice(index)];
  return new UpdateLineCommand('Attach line to tower', lineId, before, after);
}

/**
 * Add a tower on a line, as one undoable step: the new tower (its fields from
 * `tower`; only `position` is ignored) is pinned where `at` falls on the line's
 * drawn route — or rides it, with `pinned: false` — and the line is attached
 * to it in sequence. `null` when the line isn't laid out or the tower id is taken.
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
  if (!attach) return null;
  const placed = CompositeTower.fromJSON({ ...tower.toJSON(), x: undefined, y: undefined });
  if (pinned) placed.position = { x: on.x, y: on.y };
  return new BatchCommand('Add tower', [new AddTowerCommand(placed), attach]);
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
