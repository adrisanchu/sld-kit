import type { CompositeLayout, Point, Rect } from '@sld-kit/core';
import type { ViewBox } from '../panzoom';

/**
 * Viewport culling for `CompositeCanvas`, the way map tiles work: draw only
 * what meets the view plus a buffer around it (the "region"), and change the
 * drawn set only when the view leaves the region (a pan past the buffer, a
 * zoom out) or the region is mostly wasted (a zoom far in). Panning inside the
 * buffer costs no render at all. Pure, so the rules are testable on their own.
 */

/** Each drawn item's world bounds, by its index in the layout's lists. */
export interface CullBounds {
  children: Rect[];
  lines: Rect[];
  links: Rect[];
  hangers: Rect[];
  towers: Rect[];
}

/** Which items of each list meet the region (indices into the layout's lists). */
export interface CullSet {
  children: number[];
  lines: number[];
  links: number[];
  hangers: number[];
  towers: number[];
}

/** Slack around texts and leaders measured from a point (world units). */
const TEXT_SLACK = 60;

function boundsOf(points: Point[], rects: (Rect | undefined)[] = [], slack = 0): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const p of points) add(p.x, p.y);
  for (const r of rects) {
    if (!r) continue;
    add(r.x, r.y);
    add(r.x + r.width, r.y + r.height);
  }
  if (minX > maxX) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX - slack, y: minY - slack, width: maxX - minX + 2 * slack, height: maxY - minY + 2 * slack };
}

/**
 * Every item's bounds, once per layout: a child's shown frame; a line's route
 * with its rating box, name box and leaders; a link's route; a hanging tie's
 * lead with its label; a tower's glyph with its name. Texts that zoom-aware sizing grows still sit inside the
 * region's buffer.
 */
export function cullBounds(layout: CompositeLayout): CullBounds {
  return {
    children: layout.children.map((c) => c.worldBounds),
    lines: layout.lines.map((ln) =>
      boundsOf(
        [...ln.points, ...(ln.label?.leader?.points ?? []), ...(ln.nameLabel?.leader?.points ?? [])],
        [ln.label?.box, ln.nameLabel?.box],
        TEXT_SLACK
      )
    ),
    links: layout.links.map((link) => boundsOf(link.points)),
    hangers: layout.hangers.map((h) =>
      boundsOf([...h.points, ...(h.arrow ? [h.arrow.at] : []), ...(h.label ? [h.label.at] : [])], [], TEXT_SLACK)
    ),
    towers: (layout.towers ?? []).map((t) => boundsOf([...t.bar, t.circle.at], [t.nameLabel?.box], t.circle.r))
  };
}

const meets = (a: Rect, b: Rect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

function indicesIn(rects: Rect[], region: Rect): number[] {
  const out: number[] = [];
  rects.forEach((r, i) => {
    if (meets(r, region)) out.push(i);
  });
  return out;
}

/** The items of each list that meet `region`. */
export function cullSet(bounds: CullBounds, region: Rect): CullSet {
  return {
    children: indicesIn(bounds.children, region),
    lines: indicesIn(bounds.lines, region),
    links: indicesIn(bounds.links, region),
    hangers: indicesIn(bounds.hangers, region),
    towers: indicesIn(bounds.towers, region)
  };
}

/** The view grown by `margin` (a fraction of its own size) on every side. */
export function cullRegion(view: ViewBox, margin: number): Rect {
  return {
    x: view.x - view.w * margin,
    y: view.y - view.h * margin,
    width: view.w * (1 + 2 * margin),
    height: view.h * (1 + 2 * margin)
  };
}

/**
 * Whether the drawn region still serves `view`: it holds the whole view, and
 * isn't much larger than a fresh region would be (after a zoom far in, a stale
 * region would keep thousands of items drawn off screen).
 */
export function regionServes(region: Rect, view: ViewBox, margin: number): boolean {
  const holds =
    view.x >= region.x &&
    view.y >= region.y &&
    view.x + view.w <= region.x + region.width &&
    view.y + view.h <= region.y + region.height;
  return holds && region.width <= 2 * view.w * (1 + 2 * margin);
}
