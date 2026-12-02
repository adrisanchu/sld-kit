import { BatchCommand } from '../commands/Command';
import type { Rect } from '../layout/geometry';
import { RemoveChildCommand, RemoveLineCommand } from './commands';
import type { CompositeDocument } from './CompositeDocument';
import type { ChildLayout, CompositeLayout } from './CompositeLayoutEngine';

/**
 * Pure helpers for acting on several composite children at once: which ones a
 * marquee covers, and one undoable step that removes a whole selection. The
 * selection itself is view state, owned by the app.
 */

export interface ChildrenInRectOptions {
  /**
   * `'intersect'` (default): a child counts when the rect touches any of its
   * boxes. `'contain'`: only when the rect holds its whole frame.
   */
  mode?: 'intersect' | 'contain';
}

/**
 * The children a world rect (e.g. a marquee) covers, by instance id, in
 * z-order (`layout.children` order). The rect may have a negative width or
 * height (a drag up or left); it is normalised first. A box-view child split
 * into section boxes counts by its section boxes, so the gap between them
 * doesn't select it.
 */
export function childrenInRect(layout: CompositeLayout, rect: Rect, options: ChildrenInRectOptions = {}): string[] {
  const r = normalizeRect(rect);
  const contain = options.mode === 'contain';
  return layout.children
    .filter((c) => (contain ? containsRect(r, c.worldBounds) : childRects(c).some((b) => intersects(r, b))))
    .map((c) => c.instance.id);
}

/**
 * Remove several children as ONE undoable step: first every line touching any
 * of them (each line once, even when it joins two of them), then the children
 * themselves. Unknown ids are skipped. Undo restores children, then lines, so
 * each line finds its ends again. Like a single `RemoveChildCommand`, restored
 * children come back on top of the z-order (in their original relative order).
 */
export function removeChildrenCommand(
  doc: CompositeDocument,
  ids: Iterable<string>,
  label = 'Delete diagrams'
): BatchCommand<CompositeDocument> {
  const wanted = new Set(ids);
  const children = doc
    .allChildren()
    .filter((c) => wanted.has(c.id))
    .map((c) => c.id);
  const lineIds = new Set(children.flatMap((id) => doc.linesAt(id).map((ln) => ln.id)));
  return new BatchCommand(label, [
    ...[...lineIds].map((id) => new RemoveLineCommand(id)),
    // Removed top-first, so undo (which runs in reverse) re-adds them bottom-first.
    ...children.reverse().map((id) => new RemoveChildCommand(id))
  ]);
}

/** A child's hit rects in world space: its section boxes when split, else its bounds. */
function childRects(c: ChildLayout): Rect[] {
  return !c.expanded && c.boxes?.length ? c.boxes.map((b) => c.transform.boundsOf(b.frame)) : [c.worldBounds];
}

function normalizeRect(r: Rect): Rect {
  return {
    x: Math.min(r.x, r.x + r.width),
    y: Math.min(r.y, r.y + r.height),
    width: Math.abs(r.width),
    height: Math.abs(r.height)
  };
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

function containsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}
