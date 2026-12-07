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
