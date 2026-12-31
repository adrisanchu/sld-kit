import type { ElementId } from '@sld-kit/schema';
import { DEFAULT_LINE_KIND } from '@sld-kit/schema';
import type { BusBar } from '../elements/BusBar';
import type { Connection } from '../elements/Connection';
import { externalBranch } from '../elements/branch';
import { effectiveState, type Position } from '../elements/Position';
import { filterDiagramLayout } from '../layout/LayoutEngine';
import type { SldDocument } from '../SldDocument';
import type { ChildLayout, CompositeLayout, CompositeLineLayout } from './CompositeLayoutEngine';
import { unionLayoutBounds } from './CompositeLayoutEngine';
import type { TowerLayout } from './towerLayout';
import {
  DEFAULT_COMPOSITE_FACETS,
  dataFacets,
  facetOptions,
  hideChildren,
  isFilterActive,
  passesFacets,
  type CompositeFacet,
  type Facet,
  type FacetOptions,
  type FilterSelection
} from './filter';

/**
 * A layer filter over **every** entity of a composite, not only its children:
 * the elements inside each child's drawing (bus bars, positions, connections),
 * the composite's lines and its towers. Each kind of entity is a **scope** with
 * its own facets, so a position's properties ("type = demand") filter
 * positions and a line's filter lines.
 *
 * - One flat {@link FilterSelection} holds every scope: diagram facets keep
 *   their keys (`voltage`, `data.region`), the others are namespaced by scope
 *   (`position:type`, `line:data.owner`).
 * - A diagram facet hides children; any other scope hides its entities **in
 *   place** (nothing moves, the child stays), and the hiding goes down, never
 *   up: a hidden bus bar or position takes the connections touching it, a
 *   hidden connection the lines, auto-links, hanging tie and snap tip on it,
 *   and a tower goes with its last line.
 * - Core lists and stringifies properties, it never interprets them (same rule
 *   as {@link dataFacets}).
 */

/** The kinds of entity a filter can pick, in the order a UI lists them. */
export type FilterScopeId = 'diagram' | 'busbar' | 'position' | 'connection' | 'line' | 'tower';

/** Every scope, in the order a UI lists them. */
export const FILTER_SCOPES: readonly FilterScopeId[] = ['diagram', 'busbar', 'position', 'connection', 'line', 'tower'];

/** An element of a child's drawing, with the child it's in (one per instance and element). */
export interface ElementItem<E> {
  child: ChildLayout;
  element: E;
}

/** The facets of each scope. An empty list: nothing to filter that kind of entity by. */
export interface FilterScopes {
  diagram: readonly CompositeFacet[];
  busbar: readonly Facet<ElementItem<BusBar>>[];
  position: readonly Facet<ElementItem<Position>>[];
  connection: readonly Facet<ElementItem<Connection>>[];
  line: readonly Facet<CompositeLineLayout>[];
  tower: readonly Facet<TowerLayout>[];
}

/**
 * Facets for the fields core defines on a position: its `type` and its switch
 * `state` (`open` / `closed`, through `effectiveState`).
 */
export const DEFAULT_POSITION_FACETS: readonly Facet<ElementItem<Position>>[] = [
  { key: 'position:type', label: 'Type', value: (i) => i.element.type },
  { key: 'position:state', label: 'State', value: (i) => effectiveState(i.element) }
];

/** Facets for the fields core defines on a composite line: its `kind`. */
export const DEFAULT_LINE_FACETS: readonly Facet<CompositeLineLayout>[] = [
  { key: 'line:kind', label: 'Kind', value: (l) => l.line.kind ?? DEFAULT_LINE_KIND }
];

/** Options for {@link discoverFilterScopes}. */
export interface DiscoverFilterScopesOptions {
  /**
   * The facets on fields core defines, put before the data ones, per scope.
   * Default: `DEFAULT_COMPOSITE_FACETS` (voltage, substation),
   * {@link DEFAULT_POSITION_FACETS} and {@link DEFAULT_LINE_FACETS}. Give `[]`
   * to leave a scope's out.
   */
  builtIns?: Partial<FilterScopes>;
  /** Scopes to leave out entirely (no facets at all). */
  exclude?: readonly FilterScopeId[];
  /** Passed to {@link dataFacets}: how deep nested objects are followed (default 3). */
  maxDepth?: number;
  /** Passed to {@link dataFacets}: leave out id-like properties past this many values (default 20). */
  hideUniqueAbove?: number;
}

const NO_FACETS: readonly never[] = [];

/** The entities of each scope in a layout. */
interface ScopeItems {
  diagram: readonly ChildLayout[];
  busbar: ElementItem<BusBar>[];
  position: ElementItem<Position>[];
  connection: ElementItem<Connection>[];
  line: readonly CompositeLineLayout[];
  tower: readonly TowerLayout[];
}

/** The elements of the given children's drawings, per kind. */
function elementItems(children: readonly ChildLayout[]): Pick<ScopeItems, 'busbar' | 'position' | 'connection'> {
  const busbar: ElementItem<BusBar>[] = [];
  const position: ElementItem<Position>[] = [];
  const connection: ElementItem<Connection>[] = [];
  for (const child of children) {
    const doc = child.instance.resolved;
    if (!doc) continue;
    for (const element of doc.busBars()) busbar.push({ child, element });
    for (const element of doc.positions()) position.push({ child, element });
    for (const element of doc.connections()) connection.push({ child, element });
  }
  return { busbar, position, connection };
}

/** Whether the line has an anchor on a child that isn't shown. */
const lineOffChildren = (l: CompositeLineLayout, shown: ReadonlySet<string> | null) =>
  !!shown && l.line.vertices.some((v) => v.kind === 'anchor' && !shown.has(v.instanceId));

/**
 * The scopes' facets for a layout (pass the UNFILTERED one): each scope's
 * built-ins, then one facet per property found in its entities' `data` (see
 * {@link dataFacets}). A scope whose entities have no data and no built-ins
 * comes back empty, so a UI shows only what there is to filter by. Data objects
 * are read once and remembered, so calling it again after an edit only reads
 * the changed ones.
 */
export function discoverFilterScopes(layout: CompositeLayout, options: DiscoverFilterScopesOptions = {}): FilterScopes {
  const { builtIns = {}, exclude = [], maxDepth, hideUniqueAbove } = options;
  const items = elementItems(layout.children);
  const off = (s: FilterScopeId) => exclude.includes(s);
  const opts = { maxDepth, hideUniqueAbove };
  const elementData = <E extends { data?: unknown }>(scope: FilterScopeId, list: ElementItem<E>[]) =>
    off(scope) ? [] : dataFacets(list, { ...opts, data: (i) => i.element.data, keyPrefix: `${scope}:data.` });
  return {
    diagram: off('diagram')
      ? NO_FACETS
      : [...(builtIns.diagram ?? DEFAULT_COMPOSITE_FACETS), ...dataFacets(layout.children, opts)],
    busbar: off('busbar') ? NO_FACETS : [...(builtIns.busbar ?? []), ...elementData('busbar', items.busbar)],
    position: off('position')
      ? NO_FACETS
      : [...(builtIns.position ?? DEFAULT_POSITION_FACETS), ...elementData('position', items.position)],
    connection: off('connection')
      ? NO_FACETS
      : [...(builtIns.connection ?? []), ...elementData('connection', items.connection)],
    line: off('line')
      ? NO_FACETS
      : [
          ...(builtIns.line ?? DEFAULT_LINE_FACETS),
          ...dataFacets(layout.lines, { ...opts, data: (l) => l.line.data, keyPrefix: 'line:data.' })
        ],
    tower: off('tower')
      ? NO_FACETS
      : [
          ...(builtIns.tower ?? []),
          ...dataFacets(layout.towers ?? [], { ...opts, data: (t) => t.tower.data, keyPrefix: 'tower:data.' })
        ]
  };
}

/** Every scope's facets in one list (e.g. for `keepKnownFacets` or `activeFilterCount`). */
export function scopeFacetList(scopes: FilterScopes): { key: string; label: string }[] {
  return FILTER_SCOPES.flatMap((s) => scopes[s] as readonly Facet<unknown>[]);
}

/** One scope's facets with their options, as {@link scopedFacetOptions} returns them. */
export interface ScopeFacetOptions {
  scope: FilterScopeId;
  /**
   * How many entities of this kind there are on the children the diagram facets
   * show (lines: whose anchors are all on shown children). What the counts cover.
   */
  total: number;
  /** How many of those this scope's own picks let through. */
  shown: number;
  facets: FacetOptions[];
}

/**
 * Every scope's options, for a filter UI (scopes with no facets are left out).
 * Counts are contextual within a scope (see {@link facetOptions}) and cover only
 * the entities on children the diagram facets show, so they match what can be on
 * screen. Other scopes' picks don't narrow them (a hidden position's connections
 * still count among connections).
 */
export function scopedFacetOptions(
  layout: CompositeLayout,
  scopes: FilterScopes,
  selection: FilterSelection = {}
): ScopeFacetOptions[] {
  const shownIds =
    isFilterActive(selection) && scopes.diagram.length ? passing(layout.children, scopes.diagram, selection) : null;
  const shownChildren = shownIds ? layout.children.filter((c) => shownIds.has(c.instance.id)) : layout.children;
  const items = elementItems(shownChildren);
  const lines = shownIds ? layout.lines.filter((l) => !lineOffChildren(l, shownIds)) : layout.lines;
  const lineIds = new Set(lines.map((l) => l.line.id));
  const towers = (layout.towers ?? []).filter((t) => !t.slots.length || t.slots.some((s) => lineIds.has(s.lineId)));
  const all: { [S in FilterScopeId]: readonly unknown[] } = {
    diagram: layout.children,
    busbar: items.busbar,
    position: items.position,
    connection: items.connection,
    line: lines,
    tower: towers
  };
  const out: ScopeFacetOptions[] = [];
  for (const scope of FILTER_SCOPES) {
    const facets = scopes[scope] as readonly Facet<unknown>[];
    if (!facets.length) continue;
    const list = all[scope];
    out.push({
      scope,
      total: list.length,
      shown: list.reduce<number>((n, it) => n + (passesFacets(it, facets, selection) ? 1 : 0), 0),
      facets: facetOptions(list, facets, selection)
    });
  }
  return out;
}

/** The ids of the children passing the facets. */
function passing(children: readonly ChildLayout[], facets: readonly CompositeFacet[], selection: FilterSelection) {
  return new Set(children.filter((c) => passesFacets(c, facets, selection)).map((c) => c.instance.id));
}

/** What a selection hides, as {@link filterVisibility} works it out. `null`: nothing of that kind. */
export interface FilterVisibility {
  /** The children shown, by instance id (`visibleChildIds`); `null`: all of them. */
  children: Set<string> | null;
  /** The elements hidden in each child's drawing (instance id → element ids). */
  elements: Map<string, ReadonlySet<ElementId>> | null;
  /** The composite lines hidden, by id (their own facets or a hidden connection under an anchor). */
  lines: ReadonlySet<string> | null;
  /** The towers hidden by their own facets, by id. */
  towers: ReadonlySet<string> | null;
}

/** Whether the visibility hides anything at all. */
export function isFilterHiding(vis: FilterVisibility): boolean {
  return !!(vis.children || vis.elements || vis.lines || vis.towers);
}

/**
 * The elements of a document the element scopes hide, with the downward cascade
 * to connections. A hidden three-winding feeder lists its branch id too: lines,
 * hanging ties and snap tips refer to that end by it.
 */
function hiddenElements(doc: SldDocument, child: ChildLayout, scopes: FilterScopes, selection: FilterSelection) {
  const hidden = new Set<ElementId>();
  const active = (facets: readonly Facet<never>[]) => facets.some((f) => selection[f.key]?.length);
  if (active(scopes.busbar))
    for (const element of doc.busBars())
      if (!passesFacets({ child, element }, scopes.busbar, selection)) hidden.add(element.id);
  if (active(scopes.position))
    for (const element of doc.positions())
      if (!passesFacets({ child, element }, scopes.position, selection)) hidden.add(element.id);
  const connActive = active(scopes.connection);
  if (connActive || hidden.size)
    for (const element of doc.connections())
      if (
        element.elementIds().some((id) => hidden.has(id)) ||
        (connActive && !passesFacets({ child, element }, scopes.connection, selection))
      ) {
        hidden.add(element.id);
        const branch = externalBranch(element);
        if (branch) hidden.add(branch.id);
      }
  return hidden;
}

/**
 * What the selection hides, scope by scope (pass the UNFILTERED layout):
 *
 * - children that fail a diagram facet;
 * - in each shown child, the bus bars and positions that fail their facets,
 *   then the connections that fail theirs or touch a hidden bus bar or position;
 * - lines that fail their facets or have an anchor on a hidden connection;
 * - towers that fail their facets.
 *
 * Nothing goes up: a child with every position hidden still shows. Pure.
 */
export function filterVisibility(
  layout: CompositeLayout,
  scopes: FilterScopes,
  selection: FilterSelection
): FilterVisibility {
  if (!isFilterActive(selection)) return { children: null, elements: null, lines: null, towers: null };
  const active = (facets: readonly { key: string }[]) => facets.some((f) => selection[f.key]?.length);
  const children = active(scopes.diagram) ? passing(layout.children, scopes.diagram, selection) : null;

  let elements: Map<string, ReadonlySet<ElementId>> | null = null;
  if (active(scopes.busbar) || active(scopes.position) || active(scopes.connection)) {
    elements = new Map();
    for (const child of layout.children) {
      const doc = child.instance.resolved;
      if (!doc || (children && !children.has(child.instance.id))) continue;
      const hidden = hiddenElements(doc, child, scopes, selection);
      if (hidden.size) elements.set(child.instance.id, hidden);
    }
    if (!elements.size) elements = null;
  }

  let lines: Set<string> | null = null;
  const lineActive = active(scopes.line);
  if (lineActive || elements) {
    lines = new Set();
    for (const l of layout.lines)
      if (
        (lineActive && !passesFacets(l, scopes.line, selection)) ||
        l.line.vertices.some((v) => v.kind === 'anchor' && elements?.get(v.instanceId)?.has(v.connectionId))
      )
        lines.add(l.line.id);
    if (!lines.size) lines = null;
  }

  let towers: Set<string> | null = null;
  if (active(scopes.tower)) {
    towers = new Set(
      (layout.towers ?? []).filter((t) => !passesFacets(t, scopes.tower, selection)).map((t) => t.tower.id)
    );
    if (!towers.size) towers = null;
  }
  return { children, elements, lines, towers };
}

/**
 * The layout with what `vis` hides taken out **in place**: `filterLayout`
 * for the children, then each child's hidden elements (their geometry goes, so
 * nothing draws them; everything else keeps its spot), the hidden lines, the
 * auto-links, hanging ties and snap tips on a hidden connection, the hidden
 * towers and those left with no line. A line these hide leaves no tie behind
 * when the box at its other end is hidden too. `bounds` is recomputed.
 *
 * Works on any layout of the composite (box, detail, expanded). Returns
 * `layout` itself when it hides nothing and keeps every unchanged object as is,
 * so memoised views don't re-render. Pure.
 */
export function applyFilter(layout: CompositeLayout, vis: FilterVisibility): CompositeLayout {
  const { elements, lines: hiddenLines, towers: hiddenTowers } = vis;
  const connHidden = (instanceId: string, connectionId: string) => !!elements?.get(instanceId)?.has(connectionId);
  const base = hideChildren(layout, vis.children, { line: (id) => !!hiddenLines?.has(id), feeder: connHidden });
  if (!elements && !hiddenLines && !hiddenTowers) return base;

  let changed = false;
  const children = elements
    ? base.children.map((c) => {
        const hidden = elements.get(c.instance.id);
        if (!hidden || !c.layout) return c;
        const filtered = filterDiagramLayout(c.layout, hidden);
        if (filtered === c.layout) return c;
        changed = true;
        return { ...c, layout: filtered };
      })
    : base.children;
  const lines = hiddenLines ? base.lines.filter((l) => !hiddenLines.has(l.line.id)) : base.lines;
  const links = elements
    ? base.links.filter(
        (l) => !connHidden(l.a.instanceId, l.connectionId) && !connHidden(l.b.instanceId, l.connectionId)
      )
    : base.links;
  const hangers = elements ? base.hangers.filter((h) => !connHidden(h.instanceId, h.connectionId)) : base.hangers;
  const snapTips = elements ? base.snapTips.filter((t) => !connHidden(t.instanceId, t.connectionId)) : base.snapTips;
  const kept = new Set(lines.map((l) => l.line.id));
  const towers = base.towers?.filter(
    (t) => !hiddenTowers?.has(t.tower.id) && (!t.slots.length || t.slots.some((s) => kept.has(s.lineId)))
  );
  if (
    !changed &&
    lines.length === base.lines.length &&
    links.length === base.links.length &&
    hangers.length === base.hangers.length &&
    snapTips.length === base.snapTips.length &&
    (towers?.length ?? 0) === (base.towers?.length ?? 0)
  )
    return base;
  return {
    ...base,
    children,
    lines,
    links,
    hangers,
    snapTips,
    ...(towers ? { towers } : {}),
    bounds: unionLayoutBounds(children, links, lines, hangers, towers)
  };
}
