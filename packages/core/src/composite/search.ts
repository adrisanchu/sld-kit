import type { Rect } from '../layout/geometry';
import type { ChildLayout, CompositeLayout } from './CompositeLayoutEngine';

/**
 * Find children of a composite by typing: a pure query over a layout, so the
 * result carries where each hit sits (`bounds`, ready for a canvas `flyTo`).
 * What to match is the caller's choice (`fields`); the UI is the adapters'.
 */

/** One search result. */
export interface SearchHit {
  /** The child's instance id (what selection and `flyTo` key on). */
  instanceId: string;
  /** What to show: the child's name (`ChildLayout.name`). */
  label: string;
  /** The field that matched, when it isn't the label (e.g. the id typed). */
  sublabel?: string;
  /** Where the child sits: its world bounds. */
  bounds: Rect;
  /** The field text that matched (the label or the sublabel). */
  matched: string;
}

export interface SearchChildrenOptions {
  /**
   * The texts each child is searched by, in order of preference (an earlier
   * field wins a tie). Default: the name, the library id and the instance id.
   * `null` / `undefined` / empty entries are skipped. E.g. search a property
   * of your own data: `(c) => [c.name, getMyData(c)?.community]`.
   */
  fields?: (child: ChildLayout) => readonly (string | null | undefined)[];
  /** At most this many hits (default 50). */
  limit?: number;
}

/** The default `fields`: name, library id, instance id. */
export function defaultSearchFields(child: ChildLayout): string[] {
  return [child.name, child.instance.libraryId, child.instance.id];
}

/**
 * Lower-case, accents stripped, outer spaces trimmed: the form both sides of a
 * search are compared in, so "Peñalara" matches "penalara".
 */
export function normalizeSearchText(text: string): string {
  return stripAccents(text).toLowerCase().trim();
}

/**
 * Children whose fields contain `query` (case- and accent-insensitive
 * substring, i.e. SQL `LIKE '%q%'`), best first: an exact match, then one at
 * the start of a field, then at the start of a word, then anywhere; ties keep
 * the field order, then z-order. An empty query finds nothing.
 */
export function searchChildren(
  layout: CompositeLayout,
  query: string,
  options: SearchChildrenOptions = {}
): SearchHit[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const fields = options.fields ?? defaultSearchFields;
  const limit = options.limit ?? 50;
  const scored: { hit: SearchHit; rank: number; field: number; order: number }[] = [];
  layout.children.forEach((child, order) => {
    let best: { rank: number; field: number; text: string } | null = null;
    fields(child).forEach((raw, field) => {
      if (!raw) return;
      const rank = matchRank(normalizeSearchText(raw), q);
      if (rank < 0) return;
      if (!best || rank < best.rank) best = { rank, field, text: raw };
    });
    if (!best) return;
    const { rank, field, text } = best;
    scored.push({
      hit: {
        instanceId: child.instance.id,
        label: child.name,
        ...(text !== child.name ? { sublabel: text } : {}),
        bounds: child.worldBounds,
        matched: text
      },
      rank,
      field,
      order
    });
  });
  scored.sort((a, b) => a.rank - b.rank || a.field - b.field || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.hit);
}

/**
 * Where `query` sits in `text` under the same rules as {@link searchChildren}
 * (case- and accent-insensitive), as `[start, end)` indices into the ORIGINAL
 * text — for highlighting. `null` when it isn't there.
 */
export function matchRange(text: string, query: string): [number, number] | null {
  const q = normalizeSearchText(query);
  if (!q) return null;
  // Normalise char by char, remembering where each normalised char came from.
  let norm = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const n = stripAccents(text[i]).toLowerCase();
    for (let k = 0; k < n.length; k++) from.push(i);
    norm += n;
  }
  const at = norm.indexOf(q);
  if (at < 0) return null;
  return [from[at], from[at + q.length - 1] + 1];
}

/** 0 exact, 1 field prefix, 2 word prefix, 3 anywhere; -1 no match. */
function matchRank(text: string, q: string): number {
  if (text === q) return 0;
  const at = text.indexOf(q);
  if (at < 0) return -1;
  if (at === 0) return 1;
  // A later occurrence may start a word even when the first doesn't.
  for (let i = at; i >= 0; i = text.indexOf(q, i + 1)) {
    if (!/[\p{L}\p{N}]/u.test(text[i - 1])) return 2;
  }
  return 3;
}

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '');
}
