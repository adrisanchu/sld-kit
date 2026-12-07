import type { Rect } from '../layout/geometry';
import type { CompositeLayout } from './CompositeLayoutEngine';

/**
 * Decluttering a composite view the way a map does: the fewer children a view
 * holds, the more of their texts it can show. The rule is about how crowded
 * the view is, not how big a text is on screen, so a small composite keeps
 * every label at any zoom. Texts rank by how much they say about the picture:
 *
 * - always: each child's own name (a box's name and sub-label, a drawing's
 *   title) — what tells the children apart;
 * - `lineTexts`: line ratings and names, and the labels of box view's
 *   hanging ties — shown while at most this many children are in view;
 * - `elementLabels`: the labels inside a drawing (its positions, bars and
 *   feeders) — shown while at most this many children are in view.
 *
 * Pure: a view applies it (and leaves texts the user turned off, off).
 */
export interface DeclutterThresholds {
  /** Most children in view that still show line ratings / names and hanging-tie labels (default 150). */
  lineTexts?: number;
  /** Most children in view that still show the labels inside drawings (default 30). */
  elementLabels?: number;
}

export const DEFAULT_DECLUTTER: Required<DeclutterThresholds> = { lineTexts: 150, elementLabels: 30 };

/** Which ranks of text a view shows (see {@link DeclutterThresholds}). */
export interface DeclutteredTexts {
  lineTexts: boolean;
  elementLabels: boolean;
}

/** How many children of `layout` meet `view` (their shown frames, in world units). */
export function childrenInView(layout: CompositeLayout, view: Rect): number {
  let n = 0;
  for (const c of layout.children) {
    const b = c.worldBounds;
    if (
      b.x <= view.x + view.width &&
      view.x <= b.x + b.width &&
      b.y <= view.y + view.height &&
      view.y <= b.y + b.height
    )
      n++;
  }
  return n;
}

/** The texts a view holding `inView` children shows. */
export function declutterTexts(inView: number, thresholds: DeclutterThresholds = {}): DeclutteredTexts {
  const t = { ...DEFAULT_DECLUTTER, ...thresholds };
  return { lineTexts: inView <= t.lineTexts, elementLabels: inView <= t.elementLabels };
}

/**
 * Progressive detail: a box view opens the children in view into their
 * drawings as it zooms in, like places appearing on a map — once at most
 * `open` children are in view, and kept open (as the view moves) until more
 * than `close` are, so they don't flicker at the threshold.
 */
export interface ProgressiveDetailOptions {
  /** Open the children in view once at most this many are (default 25). */
  open?: number;
  /** Close them again once more than this many are (default 30). */
  close?: number;
}

export const DEFAULT_PROGRESSIVE_DETAIL: Required<ProgressiveDetailOptions> = { open: 25, close: 30 };

/**
 * The children to open (ids, in layout order) for a view, given those open
 * now. Count on the plain box layout (nothing opened): an opened drawing is
 * bigger than its box, so counting on it would change the answer. Feed the
 * result to the engine as `expanded` (with `spreadExpanded`, so the drawings
 * make room).
 */
export function progressiveDetail(
  boxLayout: CompositeLayout,
  view: Rect,
  opened: readonly string[],
  options: ProgressiveDetailOptions = {}
): string[] {
  const { open, close } = { ...DEFAULT_PROGRESSIVE_DETAIL, ...options };
  const inView = boxLayout.children
    .filter((c) => {
      const b = c.worldBounds;
      return (
        b.x <= view.x + view.width && view.x <= b.x + b.width && b.y <= view.y + view.height && view.y <= b.y + b.height
      );
    })
    .map((c) => c.instance.id);
  return inView.length <= (opened.length ? close : open) ? inView : [];
}
