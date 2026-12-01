import type { ChildLayout, Point, Rect } from '@sld-kit/core';
import type { ChildDecor } from '@sld-kit/react';

/**
 * Box view, while a drag would drop boxes on top of others (#74): what the
 * drop will do, drawn through the canvas's `childDecor` hook (screen only).
 *
 * - The boxes that clash — dragged or standing — get an amber outline.
 * - Each dragged box shows where it will land once nudged clear: a dashed
 *   outline at the spot core `resolveDrop` found.
 *
 * Amber is the editor's "this won't stay like this" colour (`--sld-bolt-warn`,
 * shared with the locked-overlap warning); see `app.css`.
 */
export interface DropPreview {
  /** The nudge the drop gets on release (never zero here: no clash, no preview). */
  offset: Point;
  /** The boxes being dragged. */
  moving: ReadonlySet<string>;
  /** The boxes that overlap right now, dragged or not. */
  clashing: ReadonlySet<string>;
}

/** World padding around a box's frame, so the outline doesn't sit on its stroke. */
const PAD = 5;

export function dropDecor(child: ChildLayout, preview: DropPreview | null): ChildDecor | null {
  if (!preview || child.expanded) return null;
  const id = child.instance.id;
  const moving = preview.moving.has(id);
  const clashing = preview.clashing.has(id);
  if (!moving && !clashing) return null;
  const frames: Rect[] = child.boxes?.map((b) => b.frame) ?? [child.frame];
  const outline = (className: string) =>
    frames.map((f, i) => (
      <rect
        key={i}
        x={f.x - PAD}
        y={f.y - PAD}
        width={f.width + 2 * PAD}
        height={f.height + 2 * PAD}
        rx={8}
        className={className}
      />
    ));
  const transform = child.transform.toSvgTransform();
  const { x, y } = preview.offset;
  return {
    over: (
      <>
        {clashing && <g transform={transform}>{outline('sld-drop-clash')}</g>}
        {moving && (
          <g transform={`translate(${x} ${y})`}>
            <g transform={transform}>{outline('sld-drop-landing')}</g>
          </g>
        )}
      </>
    )
  };
}

/** Two `childDecor` results drawn together (e.g. the lock bolt and the drop preview). */
export function mergeDecor(a: ChildDecor | null, b: ChildDecor | null): ChildDecor | null {
  if (!a || !b) return a ?? b;
  return {
    under: (
      <>
        {a.under}
        {b.under}
      </>
    ),
    over: (
      <>
        {a.over}
        {b.over}
      </>
    )
  };
}
