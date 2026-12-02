import type { ChildLayout, CompositeLayout } from './CompositeLayoutEngine';
import { unionLayoutBounds } from './CompositeLayoutEngine';

/**
 * Layer filters for a composite: show only the children whose properties match
 * (e.g. every substation of one community, or only those still being built).
 *
 * - A **facet** is one property to filter by. Its `value` accessor is the
 *   app's: core never reads `meta.data` itself, the accessor does.
 * - A **selection** holds the picked values per facet: values of one facet
 *   combine with OR, facets with AND, and a facet with nothing picked doesn't
 *   filter.
 * - The result is **view state**: which children to show. `filterLayout` hides
 *   the rest in place (nothing moves, nothing is saved, nothing to undo).
 */

/** One property to filter children by. */
export interface CompositeFacet {
  /** Stable id, the key in a {@link FilterSelection}. */
  key: string;
  /** What a filter UI calls it (e.g. "Community"). */
  label: string;
  /**
   * The child's value(s) for this property: a string, several (a child in two
   * groups), or `null` / `undefined` / `''` for none (counted as the
   * {@link FACET_NONE} option). Values are matched exactly, as given.
   */
  value: (child: ChildLayout) => string | readonly string[] | null | undefined;
  /** Order of the options (default: natural order, so "132 kV" < "400 kV"; none last). */
  compare?: (a: string, b: string) => number;
}

/**
 * The option for children with no value for a facet ("(none)" in a UI). It is a
 * value like any other: put it in a selection to keep those children.
 */
export const FACET_NONE = '';

/** The picked values per facet key. A missing or empty entry doesn't filter. */
export type FilterSelection = Readonly<Record<string, readonly string[]>>;

/** One value of a facet and how many children it would show. */
export interface FacetOption {
  /** The value ({@link FACET_NONE} for children without one). */
  value: string;
  /**
   * How many children have it among those the OTHER facets let through, i.e.
   * how many would show if it were the only value picked here. Can be 0.
   */
  count: number;
  /** Whether it's picked in the selection. */
  selected: boolean;
}

/** A facet with its options, as {@link facetOptions} returns it. */
export interface FacetOptions {
  key: string;
  label: string;
  options: FacetOption[];
}

/**
 * Two facets every composite has, from fields core defines on a diagram's
 * `meta`: its voltage (`voltageKv`, as "400 kV") and its `substation`. Add your
 * own for anything in `meta.data`.
 */
export const DEFAULT_COMPOSITE_FACETS: readonly CompositeFacet[] = [
  {
    key: 'voltage',
    label: 'Voltage',
    value: (c) => {
      const kv = c.instance.resolved?.meta.voltageKv;
      return kv != null ? `${kv} kV` : null;
    }
  },
  { key: 'substation', label: 'Substation', value: (c) => c.instance.resolved?.meta.substation }
];

const NATURAL = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** A child's values for a facet, deduped; `[FACET_NONE]` when it has none. */
function valuesOf(facet: CompositeFacet, child: ChildLayout): string[] {
  const v = facet.value(child);
  const list = (typeof v === 'string' ? [v] : (v ?? [])).filter((x) => x !== FACET_NONE);
  return list.length ? [...new Set(list)] : [FACET_NONE];
}

/** Whether the child passes every facet with something picked (except `skip`). */
function passes(
  child: ChildLayout,
  facets: readonly CompositeFacet[],
  selection: FilterSelection,
  skip?: string
): boolean {
  return facets.every((f) => {
    const picked = selection[f.key];
    if (f.key === skip || !picked?.length) return true;
    return valuesOf(f, child).some((v) => picked.includes(v));
  });
}

/** True when the selection filters anything (some facet has a value picked). */
export function isFilterActive(selection: FilterSelection): boolean {
  return Object.values(selection).some((v) => v?.length);
}

/** How many values are picked across all facets (e.g. a filter button's badge). */
export function activeFilterCount(selection: FilterSelection): number {
  return Object.values(selection).reduce((n, v) => n + (v?.length ?? 0), 0);
}

/**
 * The selection with `value` picked or unpicked in facet `key` (a checkbox
 * click). An emptied facet is dropped, so it stops filtering.
 */
export function toggleFacetValue(selection: FilterSelection, key: string, value: string): FilterSelection {
  const picked = selection[key] ?? [];
  const next = picked.includes(value) ? picked.filter((v) => v !== value) : [...picked, value];
  return { ...clearFacets(selection, [key]), ...(next.length ? { [key]: next } : {}) };
}

/** The selection without the picks of these facets (default: all of them). */
export function clearFacets(selection: FilterSelection, keys?: readonly string[]): FilterSelection {
  if (!keys) return {};
  return Object.fromEntries(Object.entries(selection).filter(([k]) => !keys.includes(k)));
}

/**
 * Every facet's options, for a filter UI: each value any child has, with how
 * many children it would show given the other facets' picks ("contextual"
 * counts, so a UI can say what a click will do), and whether it's picked. A
 * picked value stays listed even when nothing has it any more.
 */
export function facetOptions(
  children: readonly ChildLayout[],
  facets: readonly CompositeFacet[],
  selection: FilterSelection = {}
): FacetOptions[] {
  return facets.map((f) => {
    const counts = new Map<string, number>();
    for (const child of children) {
      const values = valuesOf(f, child);
      const through = passes(child, facets, selection, f.key);
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + (through ? 1 : 0));
    }
    const picked = selection[f.key] ?? [];
    for (const v of picked) if (!counts.has(v)) counts.set(v, 0);
    const compare = f.compare ?? NATURAL.compare;
    const options = [...counts]
      .map(([value, count]) => ({ value, count, selected: picked.includes(value) }))
      .sort((a, b) => (a.value === FACET_NONE ? 1 : b.value === FACET_NONE ? -1 : compare(a.value, b.value)));
    return { key: f.key, label: f.label, options };
  });
}

/**
 * The children the selection shows, by instance id; `null` when it filters
 * nothing (everything shows), which {@link filterLayout} takes as "keep the
 * layout as it is".
 */
export function visibleChildIds(
  children: readonly ChildLayout[],
  facets: readonly CompositeFacet[],
  selection: FilterSelection
): Set<string> | null {
  if (!isFilterActive(selection)) return null;
  return new Set(children.filter((c) => passes(c, facets, selection)).map((c) => c.instance.id));
}

/**
 * The facets that hide this child: those with a pick it doesn't match. Clear
 * them (e.g. when a search lands on a hidden child) and it shows again.
 */
export function facetsHiding(
  child: ChildLayout,
  facets: readonly CompositeFacet[],
  selection: FilterSelection
): string[] {
  return facets.filter((f) => !passes(child, [f], selection)).map((f) => f.key);
}

/**
 * The layout with only the `visible` children: hide the rest **in place**.
 * Visible children keep their exact spots and line routes (no re-layout); a
 * hidden child takes with it every line anchored to it, every auto-link and
 * hanging tie touching it, and its snap tips. Lines with no anchor at all
 * stay. `bounds` is recomputed, so a fit frames what's left.
 *
 * Returns `layout` itself when `visible` is `null` or hides nothing, and keeps
 * every remaining `ChildLayout` / line object as is, so memoised views don't
 * re-render. Pure: the document isn't touched.
 */
export function filterLayout(layout: CompositeLayout, visible: ReadonlySet<string> | null): CompositeLayout {
  if (!visible) return layout;
  const shown = (id: string) => visible.has(id);
  if (layout.children.every((c) => shown(c.instance.id))) return layout;
  const children = layout.children.filter((c) => shown(c.instance.id));
  const lines = layout.lines.filter((ln) => ln.line.vertices.every((v) => v.kind !== 'anchor' || shown(v.instanceId)));
  const links = layout.links.filter((l) => shown(l.a.instanceId) && shown(l.b.instanceId));
  const hangers = layout.hangers.filter((h) => shown(h.instanceId));
  return {
    ...layout,
    children,
    lines,
    links,
    hangers,
    snapTips: layout.snapTips.filter((t) => shown(t.instanceId)),
    bounds: unionLayoutBounds(children, links, lines, hangers)
  };
}
