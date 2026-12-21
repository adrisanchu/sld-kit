import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ListFilter } from 'lucide-react';
import {
  DEFAULT_COMPOSITE_FACETS,
  FACET_NONE,
  activeFilterCount,
  clearFacets,
  facetOptions,
  isFilterActive,
  keepKnownFacets,
  normalizeSearchText,
  pickFacetValues,
  scopeFacetList,
  scopedFacetOptions,
  toggleFacetValue,
  visibleChildIds,
  type CompositeFacet,
  type CompositeLayout,
  type FacetOptions,
  type FilterScopeId,
  type FilterScopes,
  type FilterSelection
} from '@sld-kit/core';
import { filterLabels, type CompositeFilterLabelOverrides } from '../labels';
import { slideUpIn, useSldAnimations } from '../styles';

/** More values than this: the facet gets a search box. */
const SEARCHABLE = 5;

export interface FilterPanelProps {
  /** The composite's UNFILTERED layout: options and counts cover every child. */
  layout: CompositeLayout;
  /** What to filter by (default `DEFAULT_COMPOSITE_FACETS`: voltage, substation). Ignored when `scopes` is given. */
  facets?: readonly CompositeFacet[];
  /**
   * Filter every kind of entity, not only the children: the facets of each scope
   * (core `discoverFilterScopes`). The panel shows one group per scope with
   * something to pick; the app hides what's picked with core
   * `filterVisibility` + `applyFilter`.
   */
  scopes?: FilterScopes;
  /** The current selection (controlled). */
  value: FilterSelection;
  /** Every change, as it happens: hide the children right away (core `filterLayout`). */
  onChange?: (selection: FilterSelection) => void;
  /** How to show a value (default: the value itself), e.g. `disconnected` → "Disconnected". */
  valueLabel?: (facetKey: string, value: string) => string;
  labels?: CompositeFilterLabelOverrides;
  /** Esc inside the panel. */
  onClose?: () => void;
  /**
   * Draw it as a card of its own (default `true`): width, border, shadow. Off
   * to embed it in a host that already frames it (a side sheet, a sidebar).
   */
  framed?: boolean;
  className?: string;
}

/**
 * The default filter panel: one section per facet, a checkbox per value with
 * how many children it would show (given the other facets), a per-facet
 * "Clear", "Select all / Deselect all" (and a search box when a facet has more
 * than a handful of values: while searching they become "Select matching /
 * Deselect matching" and act only on what it matches), and a
 * "Showing N of M · Clear all" summary. Values of one facet
 * combine with OR, facets with AND (core `facetOptions` / `visibleChildIds`).
 * A facet with fewer than two values is left out unless something is picked in
 * it. Headless: every change only calls `onChange`.
 *
 * Use it on its own to put the filters anywhere (a side sheet, a sidebar);
 * `CompositeFilter` wraps it in a toolbar button and pop-up.
 */
export function FilterPanel({
  layout,
  facets = DEFAULT_COMPOSITE_FACETS,
  scopes,
  value,
  onChange,
  valueLabel,
  labels,
  onClose,
  framed = true,
  className = ''
}: FilterPanelProps) {
  const L = useMemo(() => filterLabels(labels), [labels]);
  // Picks in a facet that isn't offered (any more) are ignored and dropped on the next change.
  const childFacets = scopes ? scopes.diagram : facets;
  const picks = useMemo(
    () => keepKnownFacets(value, scopes ? scopeFacetList(scopes) : facets),
    [value, scopes, facets]
  );
  const sections = useMemo((): {
    scope: FilterScopeId | null;
    shown: number;
    total: number;
    facets: FacetOptions[];
  }[] => {
    if (!scopes)
      return [{ scope: null, shown: 0, total: 0, facets: facetOptions(layout.children, facets, picks).filter(useful) }];
    return scopedFacetOptions(layout, scopes, picks)
      .map((s) => ({ ...s, facets: s.facets.filter(useful) }))
      .filter((s) => s.facets.length);
  }, [layout, facets, scopes, picks]);
  const total = layout.children.length;
  const shown = useMemo(
    () => visibleChildIds(layout.children, childFacets, picks)?.size ?? total,
    [layout, childFacets, picks, total]
  );
  const active = isFilterActive(picks);
  // Scope headings only when there's more than one kind of entity to filter.
  const headed =
    sections.length > 1 || (sections.length === 1 && sections[0].scope !== null && sections[0].scope !== 'diagram');

  // Each facet's search text, by facet key.
  const [queries, setQueries] = useState<Record<string, string>>({});
  const optionText = (key: string, v: string) => (v === FACET_NONE ? L.none : (valueLabel?.(key, v) ?? v));
  const bulk =
    'text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

  const renderFacet = (g: FacetOptions) => {
    const query = queries[g.key] ?? '';
    const q = normalizeSearchText(query);
    // The options the search matches (all of them with no search): what the bulk buttons act on.
    const rows = q ? g.options.filter((o) => normalizeSearchText(optionText(g.key, o.value)).includes(q)) : g.options;
    const pick = (on: boolean) =>
      onChange?.(
        pickFacetValues(
          picks,
          g.key,
          rows.map((o) => o.value),
          on
        )
      );
    return (
      <section key={g.key} className="py-1" aria-label={g.label}>
        <div className="flex h-6 items-center justify-between px-2">
          <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.label}</h3>
          {g.options.some((o) => o.selected) && (
            <button
              type="button"
              className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => onChange?.(clearFacets(picks, [g.key]))}
            >
              {L.clearFacet}
            </button>
          )}
        </div>
        {g.options.length > SEARCHABLE && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQueries((qs) => ({ ...qs, [g.key]: e.target.value }))}
            placeholder={L.search(g.options.length)}
            aria-label={L.searchFacet(g.label)}
            className="mx-2 my-1 h-7 w-[calc(100%-1rem)] rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
        <div className="flex gap-3 px-2 pb-0.5">
          <button type="button" className={bulk} disabled={rows.every((o) => o.selected)} onClick={() => pick(true)}>
            {query ? L.selectMatching : L.selectAll}
          </button>
          <button type="button" className={bulk} disabled={!rows.some((o) => o.selected)} onClick={() => pick(false)}>
            {query ? L.deselectMatching : L.deselectAll}
          </button>
        </div>
        {query && rows.length === 0 && <p className="px-2 py-1 text-[11px] text-muted-foreground">{L.noMatch}</p>}
        <ul>
          {rows.map((o) => (
            <li key={o.value}>
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors hover:bg-accent ${
                  o.count === 0 && !o.selected ? 'text-muted-foreground' : ''
                }`}
              >
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={o.selected}
                  onChange={() => onChange?.(toggleFacetValue(picks, g.key, o.value))}
                />
                <span
                  aria-hidden
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-input transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
                >
                  {o.selected && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1 truncate">{optionText(g.key, o.value)}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{o.count}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  return (
    <div
      role="group"
      aria-label={L.heading}
      className={`sld-filter flex flex-col overflow-hidden text-foreground ${
        framed
          ? 'max-h-[min(28rem,calc(100vh-8rem))] w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-background/95 shadow-lg backdrop-blur-sm'
          : 'h-full w-full'
      } ${className}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose?.();
        }
      }}
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-border px-3 py-2">
        <span className="text-sm font-medium">{L.heading}</span>
        <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
          {L.showing(shown, total)}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-1">
        {sections.every((s) => !s.facets.length) && (
          <p className="px-2 py-2 text-xs text-muted-foreground">{L.empty}</p>
        )}
        {sections.map((sec) =>
          headed && sec.scope ? (
            <div key={sec.scope} className="sld-filter-scope py-1" role="group" aria-label={L.scopes[sec.scope]}>
              {/* sticky flush to the scroller's top (it has no top padding) so nothing shows above it */}
              <div className="sticky top-0 z-10 -mx-1 flex items-baseline justify-between gap-2 bg-background px-3 pb-0.5 pt-2">
                <h2 className="text-xs font-semibold">{L.scopes[sec.scope]}</h2>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {L.showing(sec.shown, sec.total)}
                </span>
              </div>
              {sec.facets.map(renderFacet)}
            </div>
          ) : (
            sec.facets.map(renderFacet)
          )
        )}
      </div>
      <div className="flex justify-end border-t border-border px-2 py-1.5">
        <button
          type="button"
          disabled={!active}
          className="rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
          onClick={() => onChange?.(clearFacets(picks))}
        >
          {L.clearAll}
        </button>
      </div>
    </div>
  );
}

export interface CompositeFilterProps extends Omit<FilterPanelProps, 'onClose' | 'className' | 'framed'> {
  /**
   * Take over completely: the button only calls this (no pop-up), and the app
   * opens its own UI (a side sheet, another page). The badge still counts `value`.
   */
  onOpen?: () => void;
  /** Highlight the button, e.g. while the app's own filter UI is open. */
  active?: boolean;
  /** Replace what the pop-up shows (the default is `FilterPanel`). `close` closes the pop-up. */
  renderPanel?: (ctx: { close: () => void }) => ReactNode;
  /** Which side of the button the pop-up opens on (default `'top'`, for bottom toolbars). */
  placement?: 'top' | 'bottom';
  /** Classes for the button (default: the toolbars' round icon button). */
  buttonClassName?: string;
}

/** A facet with fewer than two values is left out unless something is picked in it. */
const useful = (g: FacetOptions) => g.options.length > 1 || g.options.some((o) => o.selected);

const BTN = 'relative flex h-8 w-8 items-center justify-center rounded-full transition-colors';
const BTN_ACTIVE = 'bg-primary text-primary-foreground';
const BTN_IDLE = 'text-muted-foreground hover:bg-accent hover:text-foreground';

/**
 * A filter button with the default pop-up: `FilterPanel`, opened right above
 * the button (or below, `placement="bottom"`), closed by Esc or a click
 * outside; it stays open while you tick, so the canvas updates live. A badge
 * counts the values picked. Drop it in any toolbar; `CompositeToolbar` takes
 * it as `filter`.
 *
 * Overridable step by step: what's filtered by (`facets`, `valueLabel`), what
 * the pop-up shows (`renderPanel`), or the whole UI (`onOpen`: the button only
 * reports the press).
 */
export function CompositeFilter({
  onOpen,
  active = false,
  renderPanel,
  placement = 'top',
  buttonClassName,
  labels,
  ...panel
}: CompositeFilterProps) {
  useSldAnimations();
  const L = useMemo(() => filterLabels(labels), [labels]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  const count = activeFilterCount(
    keepKnownFacets(
      panel.value,
      panel.scopes ? scopeFacetList(panel.scopes) : (panel.facets ?? DEFAULT_COMPOSITE_FACETS)
    )
  );
  const lit = open || active;

  // A press outside closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        title={L.button}
        aria-expanded={onOpen ? undefined : open}
        className={buttonClassName ?? `${BTN} ${lit ? BTN_ACTIVE : BTN_IDLE}`}
        onClick={() => (onOpen ? onOpen() : setOpen((o) => !o))}
      >
        <span className="sr-only">{count ? `${L.button} · ${L.active(count)}` : L.button}</span>
        <ListFilter className="h-4 w-4" />
        {count > 0 && (
          <span
            aria-hidden
            className={`sld-filter-badge pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums ${
              lit ? 'bg-background text-foreground ring-1 ring-border' : 'bg-primary text-primary-foreground'
            }`}
          >
            {count}
          </span>
        )}
      </button>
      {open && !onOpen && (
        // Outer box positions, inner box animates.
        <div
          className={`absolute left-1/2 z-20 -translate-x-1/2 ${placement === 'top' ? 'bottom-full mb-3' : 'top-full mt-3'}`}
        >
          <div data-sld-anim style={slideUpIn}>
            {renderPanel ? renderPanel({ close }) : <FilterPanel {...panel} labels={labels} onClose={close} />}
          </div>
        </div>
      )}
    </div>
  );
}
