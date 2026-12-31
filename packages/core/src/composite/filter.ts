import type { ChildLayout, CompositeLayout, CompositeLineLayout, CompositeLink } from './CompositeLayoutEngine';
import { cutTies, unionLayoutBounds } from './CompositeLayoutEngine';

/**
 * Layer filters for a composite: show only the children whose properties match
 * (e.g. every substation of one community, or only those still being built).
 *
 * - A **facet** is one property to filter by. Its `value` accessor is the
 *   app's: core never interprets `meta.data`. {@link dataFacets} only lists
 *   and stringifies whatever properties it holds, for a filter over any data.
 * - A **selection** holds the picked values per facet: values of one facet
 *   combine with OR, facets with AND, and a facet with nothing picked doesn't
 *   filter.
 * - The result is **view state**: which children to show. `filterLayout` hides
 *   the rest in place (nothing moves, nothing is saved, nothing to undo).
 */

/**
 * One property to filter items of type `T` by: children (a {@link CompositeFacet}),
 * or any other item a filter lists (elements, lines, towers: see
 * `discoverFilterScopes`).
 */
export interface Facet<T> {
  /** Stable id, the key in a {@link FilterSelection}. */
  key: string;
  /** What a filter UI calls it (e.g. "Community"). */
  label: string;
  /**
   * The item's value(s) for this property: a string, several (a child in two
   * groups), or `null` / `undefined` / `''` for none (counted as the
   * {@link FACET_NONE} option). Values are matched exactly, as given.
   */
  value: (item: T) => string | readonly string[] | null | undefined;
  /** Order of the options (default: natural order, so "132 kV" < "400 kV"; none last). */
  compare?: (a: string, b: string) => number;
}

/** One property to filter children by. */
export type CompositeFacet = Facet<ChildLayout>;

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

/** An item's values for a facet, deduped; `[FACET_NONE]` when it has none. */
function valuesOf<T>(facet: Facet<T>, item: T): string[] {
  const v = facet.value(item);
  const list = (typeof v === 'string' ? [v] : (v ?? [])).filter((x) => x !== FACET_NONE);
  return list.length ? [...new Set(list)] : [FACET_NONE];
}

/** Whether the item passes every facet with something picked. */
export function passesFacets<T>(item: T, facets: readonly Facet<T>[], selection: FilterSelection): boolean {
  return facets.every((f) => {
    const picked = selection[f.key];
    if (!picked?.length) return true;
    return valuesOf(f, item).some((v) => picked.includes(v));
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

/**
 * The selection with every one of `values` picked (`pick`) or unpicked in facet
 * `key`: a list's "select all" / "deselect all", or, given only the values a
 * search matches, "select matching" / "deselect matching". Other picks in the
 * facet stay; an emptied facet is dropped, so it stops filtering.
 */
export function pickFacetValues(
  selection: FilterSelection,
  key: string,
  values: readonly string[],
  pick: boolean
): FilterSelection {
  const picked = selection[key] ?? [];
  const next = pick
    ? [...picked, ...values.filter((v, i) => !picked.includes(v) && values.indexOf(v) === i)]
    : picked.filter((v) => !values.includes(v));
  if (next.length === picked.length && next.every((v, i) => v === picked[i])) return selection;
  return { ...clearFacets(selection, [key]), ...(next.length ? { [key]: next } : {}) };
}

/** The selection without the picks of these facets (default: all of them). */
export function clearFacets(selection: FilterSelection, keys?: readonly string[]): FilterSelection {
  if (!keys) return {};
  return Object.fromEntries(Object.entries(selection).filter(([k]) => !keys.includes(k)));
}

/**
 * The selection without picks in facets that aren't in `facets` (e.g. a data
 * property no child has any more, or the facets of another composite), so a
 * stale pick neither filters, counts nor keeps a filter looking active. Returns
 * `selection` itself when every pick is known, so it's safe to derive on each
 * render.
 */
export function keepKnownFacets(selection: FilterSelection, facets: readonly { key: string }[]): FilterSelection {
  const known = new Set(facets.map((f) => f.key));
  const gone = Object.keys(selection).filter((k) => !known.has(k));
  return gone.length ? clearFacets(selection, gone) : selection;
}

/**
 * Every facet's options, for a filter UI: each value any child has, with how
 * many children it would show given the other facets' picks ("contextual"
 * counts, so a UI can say what a click will do), and whether it's picked. A
 * picked value stays listed even when nothing has it any more.
 *
 * One pass over the children, reading each facet once per child: a child that
 * fails no picked facet counts in every facet, one that fails exactly one
 * counts only in that one (its own pick doesn't narrow its own counts), one
 * that fails two counts nowhere. So it stays quick with many facets.
 */
export function facetOptions<T>(
  children: readonly T[],
  facets: readonly Facet<T>[],
  selection: FilterSelection = {}
): FacetOptions[] {
  const picks = facets.map((f) => (selection[f.key]?.length ? new Set(selection[f.key]) : null));
  const counts = facets.map(() => new Map<string, number>());
  const values: string[][] = new Array(facets.length);
  for (const child of children) {
    let fails = 0;
    let failed = -1;
    for (let i = 0; i < facets.length; i++) {
      const vs = (values[i] = valuesOf(facets[i], child));
      const picked = picks[i];
      if (picked && !vs.some((v) => picked.has(v))) {
        fails++;
        failed = i;
      }
    }
    for (let i = 0; i < facets.length; i++) {
      const add = fails === 0 || (fails === 1 && failed === i) ? 1 : 0;
      for (const v of values[i]) counts[i].set(v, (counts[i].get(v) ?? 0) + add);
    }
  }
  return facets.map((f, i) => {
    const picked = selection[f.key] ?? [];
    for (const v of picked) if (!counts[i].has(v)) counts[i].set(v, 0);
    const compare = f.compare ?? NATURAL.compare;
    const options = [...counts[i]]
      .map(([value, count]) => ({ value, count, selected: picked.includes(value) }))
      .sort((a, b) => (a.value === FACET_NONE ? 1 : b.value === FACET_NONE ? -1 : compare(a.value, b.value)));
    return { key: f.key, label: f.label, options };
  });
}

// ── Facets from the children's own data ─────────────────────────────────────

/** Options for {@link dataFacets}. */
export interface DataFacetsOptions<T = ChildLayout> {
  /** The object to scan on each item (default, for children: its document's `meta.data`). */
  data?: (item: T) => unknown;
  /** How deep nested objects are followed: `owner.name` is depth 2 (default 3). */
  maxDepth?: number;
  /** Put before each path to make the facet key (default `'data.'`), so it never clashes with another facet's. */
  keyPrefix?: string;
  /** What a filter UI calls a facet (default: its path, e.g. `owner.name`). */
  label?: (path: string) => string;
  /**
   * Leave out a property where every value is different (an id, a name) once
   * it has more than this many values (default 20): one checkbox per child
   * filters nothing. `Infinity` keeps them all.
   */
  hideUniqueAbove?: number;
}

/** A data object's properties as `path → values`, cached per object and depth. */
type FlatData = ReadonlyMap<string, readonly string[]>;
const FLAT = new WeakMap<object, Map<number, FlatData>>();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A primitive as text; `undefined` for anything that isn't one. `null` → none. */
function primitiveText(v: unknown): string | undefined {
  if (v === null) return FACET_NONE;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  return undefined;
}

/**
 * Every property of `data` with its values as text: nested objects become
 * dotted paths (up to `maxDepth`), an array of primitives several values.
 * Arrays holding anything else, and objects past the depth, are left out.
 */
function flatten(data: object, maxDepth: number): FlatData {
  let byDepth = FLAT.get(data);
  const hit = byDepth?.get(maxDepth);
  if (hit) return hit;
  const out = new Map<string, string[]>();
  const walk = (obj: Record<string, unknown>, prefix: string, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix + k;
      if (isRecord(v)) {
        if (depth < maxDepth) walk(v, `${path}.`, depth + 1);
        continue;
      }
      if (Array.isArray(v)) {
        const texts = v.map(primitiveText);
        if (texts.every((t) => t !== undefined))
          out.set(
            path,
            (texts as string[]).filter((t) => t !== FACET_NONE)
          );
        continue;
      }
      const text = primitiveText(v);
      if (text !== undefined) out.set(path, text === FACET_NONE ? [] : [text]);
    }
  };
  if (isRecord(data)) walk(data, '', 1);
  if (!byDepth) FLAT.set(data, (byDepth = new Map()));
  byDepth.set(maxDepth, out);
  return out;
}

const defaultData = (c: ChildLayout): unknown => c.instance.resolved?.meta.data;

/**
 * Facets for whatever the children's data holds: every property found in any
 * child's `meta.data` (or what `options.data` returns) becomes a facet, its
 * values matched as text. Generic on purpose: core lists and stringifies the
 * properties, it never interprets them. Scans every child, so a property only
 * a few have is still found; each data object is read once and remembered, so
 * calling it again on an updated layout only reads the changed documents.
 *
 * - Nested objects become dotted paths (`owner.name`), up to `maxDepth`.
 * - An array of strings / numbers / booleans gives the child several values.
 * - Numbers and booleans are matched as their text (`"132"`, `"true"`).
 * - `null`, `''`, `[]` and a missing property are {@link FACET_NONE}.
 * - A property where every value differs (ids) is left out past `hideUniqueAbove`.
 *
 * Facets come in the order their properties are first met.
 */
export function dataFacets(
  children: readonly ChildLayout[],
  options?: DataFacetsOptions<ChildLayout>
): CompositeFacet[];
/** Facets for whatever any items' data holds: give `options.data` to say where it is. */
export function dataFacets<T>(
  items: readonly T[],
  options: DataFacetsOptions<T> & { data: (item: T) => unknown }
): Facet<T>[];
export function dataFacets<T>(children: readonly T[], options: DataFacetsOptions<T> = {}): Facet<T>[] {
  const {
    data = defaultData as unknown as (item: T) => unknown,
    maxDepth = 3,
    keyPrefix = 'data.',
    label = (p: string) => p
  } = options;
  const hideUniqueAbove = options.hideUniqueAbove ?? 20;
  const flatOf = (c: T): FlatData | undefined => {
    const d = data(c);
    return isRecord(d) ? flatten(d, maxDepth) : undefined;
  };
  const stats = new Map<string, { distinct: Set<string>; uses: number }>();
  for (const child of children) {
    const flat = flatOf(child);
    if (!flat) continue;
    for (const [path, vs] of flat) {
      let s = stats.get(path);
      if (!s) stats.set(path, (s = { distinct: new Set(), uses: 0 }));
      for (const v of vs) s.distinct.add(v);
      s.uses += vs.length;
    }
  }
  const facets: Facet<T>[] = [];
  for (const [path, s] of stats) {
    if (s.distinct.size > hideUniqueAbove && s.distinct.size === s.uses) continue;
    facets.push({ key: keyPrefix + path, label: label(path), value: (c) => flatOf(c)?.get(path) });
  }
  return facets;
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
  return passingItems(children, facets, selection, (c) => c.instance.id);
}

/**
 * The ids of the items the selection shows (the generic {@link visibleChildIds});
 * `null` when it filters nothing.
 */
export function passingItems<T>(
  items: readonly T[],
  facets: readonly Facet<T>[],
  selection: FilterSelection,
  id: (item: T) => string
): Set<string> | null {
  if (!isFilterActive(selection)) return null;
  const out = new Set<string>();
  for (const item of items) if (passesFacets(item, facets, selection)) out.add(id(item));
  return out;
}

/**
 * The facets that hide this child: those with a pick it doesn't match. Clear
 * them (e.g. when a search lands on a hidden child) and it shows again.
 */
export function facetsHiding<T>(item: T, facets: readonly Facet<T>[], selection: FilterSelection): string[] {
  return facets.filter((f) => !passesFacets(item, [f], selection)).map((f) => f.key);
}

/**
 * The layout with only the `visible` children: hide the rest **in place**.
 * Visible children keep their exact spots and line routes (no re-layout); a
 * hidden child takes with it its hanging ties and snap tips, and the routes of
 * the lines and auto-links to it. Those aren't hidden themselves, so in box
 * view each leaves a hanging tie on the box still shown: an arrow with the
 * line's name. (In detail view the drawing shows its own feeders.) Lines with no
 * anchor at all stay. `bounds` is recomputed, so a fit frames what's left.
 *
 * Returns `layout` itself when `visible` is `null` or hides nothing, and keeps
 * every remaining `ChildLayout` / line object as is, so memoised views don't
 * re-render. Pure: the document isn't touched.
 */
export function filterLayout(layout: CompositeLayout, visible: ReadonlySet<string> | null): CompositeLayout {
  return hideChildren(layout, visible);
}

/** What else is hidden, so it leaves no tie behind when its other end's box goes. */
export interface AlsoHidden {
  line: (id: string) => boolean;
  feeder: (instanceId: string, connectionId: string) => boolean;
}

/** {@link filterLayout}, told what the other scopes hide. Internal (not exported from the package). */
export function hideChildren(
  layout: CompositeLayout,
  visible: ReadonlySet<string> | null,
  hidden?: AlsoHidden
): CompositeLayout {
  if (!visible) return layout;
  const shown = (id: string) => visible.has(id);
  if (layout.children.every((c) => shown(c.instance.id))) return layout;
  const children = layout.children.filter((c) => shown(c.instance.id));
  const lineShown = (ln: CompositeLineLayout) =>
    ln.line.vertices.every((v) => v.kind !== 'anchor' || shown(v.instanceId));
  const linkShown = (l: CompositeLink) => shown(l.a.instanceId) && shown(l.b.instanceId);
  const lines = layout.lines.filter(lineShown);
  const links = layout.links.filter(linkShown);
  // A tower stays while any of its lines does (or it has none).
  const kept = new Set(lines.map((ln) => ln.line.id));
  const towers = layout.towers?.filter((t) => !t.slots.length || t.slots.some((sl) => kept.has(sl.lineId)));
  const rest = layout.hangers.filter((h) => shown(h.instanceId));
  const cut = cutTies(
    layout,
    { children, lines, links, hangers: rest, towers },
    {
      lines: layout.lines.filter((ln) => !lineShown(ln) && !hidden?.line(ln.line.id)),
      links: layout.links.filter(
        (l) => !linkShown(l) && ![l.a, l.b].some((end) => hidden?.feeder(end.instanceId, l.connectionId))
      )
    }
  );
  const hangers = [...rest, ...cut];
  return {
    ...layout,
    children,
    lines,
    links,
    hangers,
    ...(towers ? { towers } : {}),
    snapTips: layout.snapTips.filter((t) => shown(t.instanceId)),
    bounds: unionLayoutBounds(children, links, lines, hangers, towers)
  };
}
