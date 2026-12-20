import { useId, useMemo, useState } from 'react';
import {
  FACET_NONE,
  activeFilterCount,
  clearFacets,
  normalizeSearchText,
  pickFacetValues,
  scopedFacetOptions,
  toggleFacetValue,
  type CompositeLayout,
  type FacetOptions,
  type FilterScopeId,
  type FilterScopes,
  type FilterSelection
} from '@sld-kit/core';
import { ChevronRight, ListFilter } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';

/** More values than this: the section starts folded. */
const BIG = 12;
/** More values than this: the section gets a search box. */
const SEARCHABLE = 5;
/** At most this many checkboxes per section; the search narrows the rest. */
const MAX_ROWS = 200;

const BULK = 'text-[11px] text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

const optionText = (value: string) => (value === FACET_NONE ? '(none)' : value);

/** What this app calls each kind of entity. */
const SCOPE_LABELS: Record<FilterScopeId, string> = {
  diagram: 'Substations',
  busbar: 'Bus bars',
  position: 'Positions',
  connection: 'Feeders',
  line: 'Lines',
  tower: 'Towers'
};

/**
 * react-box's own layer filter, the "replace it all" path: instead of the
 * adapter's `CompositeFilter` pop-up, a shadcn Popover right above a toolbar
 * button, with shadcn Checkboxes and Badges. The logic is still core's
 * (`scopedFacetOptions`, `toggleFacetValue`, `clearFacets`); this only draws it.
 *
 * The facets come from the data, per kind of entity (`scopesFor` in
 * `tags.ts`): one group per kind with something to pick (substations,
 * positions, lines, towers…), each saying how many of its kind show. There can be
 * many, some with hundreds of values: each section folds, a big one starts
 * folded, any with more than a handful gets a search box, each can select or
 * deselect all (or all it matches), and a section never draws more than
 * `MAX_ROWS` checkboxes. A facet with a single value filters nothing and is left out
 * (unless something in it is picked). Options are worked out only while open.
 *
 * It stays open while you tick, so the canvas hides and shows substations live.
 */
export function FilterPopover({
  layout,
  scopes,
  value,
  onChange,
  shown,
  open,
  onOpenChange
}: {
  /** The UNFILTERED layout: options and counts cover every substation. */
  layout: CompositeLayout;
  /** What to filter by, per kind of entity. */
  scopes: FilterScopes;
  value: FilterSelection;
  onChange: (selection: FilterSelection) => void;
  /** How many substations the selection shows. */
  shown: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const groups = useMemo(
    () =>
      open
        ? scopedFacetOptions(layout, scopes, value)
            .map((s) => ({
              ...s,
              facets: s.facets.filter((g) => g.options.length > 1 || g.options.some((o) => o.selected))
            }))
            .filter((s) => s.facets.length)
        : [],
    [open, layout, scopes, value]
  );
  const count = activeFilterCount(value);
  const total = layout.children.length;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Filter substations, positions, lines…"
          className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
            open || count
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          }`}
        >
          <ListFilter className="h-4 w-4" />
          {count > 0 && (
            <Badge className="pointer-events-none absolute -right-1.5 -top-1.5 h-4 min-w-4 rounded-full border-background bg-amber-500 px-1 text-[10px] tabular-nums text-white">
              {count}
            </Badge>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={14} className="flex max-h-[min(30rem,calc(100vh-8rem))] w-72 flex-col p-0">
        <div className="flex items-baseline justify-between border-b px-3 py-2">
          <span className="text-sm font-medium">Show only</span>
          <span className="text-xs tabular-nums text-muted-foreground">
            {shown === total ? `All ${total} substations` : `${shown} of ${total} substations`}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-1">
          {groups.length === 0 && (
            <p className="px-2 py-3 text-xs text-muted-foreground">Nothing to filter by: no property differs.</p>
          )}
          {groups.map((s) => (
            <div key={s.scope} role="group" aria-label={SCOPE_LABELS[s.scope]} className="pb-1">
              <div className="sticky top-0 z-10 -mx-1 flex items-baseline justify-between bg-popover px-3 pb-0.5 pt-2">
                <h2 className="text-xs font-semibold">{SCOPE_LABELS[s.scope]}</h2>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {s.shown === s.total ? `all ${s.total}` : `${s.shown} of ${s.total}`}
                </span>
              </div>
              {s.facets.map((g) => (
                <FacetSection
                  key={g.key}
                  group={g}
                  onToggle={(v) => onChange(toggleFacetValue(value, g.key, v))}
                  onPick={(values, pick) => onChange(pickFacetValues(value, g.key, values, pick))}
                  onClear={() => onChange(clearFacets(value, [g.key]))}
                />
              ))}
            </div>
          ))}
        </div>
        <div className="flex justify-end border-t px-2 py-1.5">
          <button
            type="button"
            disabled={!count}
            className="rounded-md px-2 py-1 text-xs hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
            onClick={() => onChange({})}
          >
            Clear all
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * One facet: a folding header (picks, Clear while folded), then a search box
 * when it has more than a handful of values, "Select all / Deselect all" (while
 * searching: "Select matching / Deselect matching", acting only on what the
 * search matches) and its checkboxes.
 */
function FacetSection({
  group,
  onToggle,
  onPick,
  onClear
}: {
  group: FacetOptions;
  onToggle: (value: string) => void;
  onPick: (values: string[], pick: boolean) => void;
  onClear: () => void;
}) {
  const big = group.options.length > BIG;
  const searchable = group.options.length > SEARCHABLE;
  const picked = group.options.filter((o) => o.selected).length;
  // Folded to start with when big, unless something in it is already picked.
  const [unfolded, setUnfolded] = useState(() => !big || picked > 0);
  const [query, setQuery] = useState('');
  const baseId = useId();

  const matching = useMemo(() => {
    const q = normalizeSearchText(query);
    return q ? group.options.filter((o) => normalizeSearchText(optionText(o.value)).includes(q)) : group.options;
  }, [group.options, query]);
  const rows = matching.slice(0, MAX_ROWS);

  return (
    <section className="py-1">
      <div className="flex h-6 items-center justify-between gap-2 px-1">
        <button
          type="button"
          aria-expanded={unfolded}
          onClick={() => setUnfolded((u) => !u)}
          className="flex min-w-0 flex-1 items-center gap-1 rounded text-left text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${unfolded ? 'rotate-90' : ''}`} />
          <h3 className="truncate text-[11px] font-medium tracking-wide uppercase" title={group.label}>
            {group.label}
          </h3>
          <span className="shrink-0 text-[11px] tabular-nums opacity-70">
            {picked ? `${picked} of ${group.options.length}` : group.options.length}
          </span>
        </button>
        {picked > 0 && !unfolded && (
          <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground" onClick={onClear}>
            Clear
          </button>
        )}
      </div>
      {unfolded && (
        <>
          {searchable && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${group.options.length} values…`}
              aria-label={`Search ${group.label}`}
              className="mx-2 my-1 h-7 w-[calc(100%-1rem)] rounded-md border bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          )}
          <div className="flex gap-3 px-2 pb-0.5">
            <button
              type="button"
              className={BULK}
              disabled={matching.every((o) => o.selected)}
              onClick={() =>
                onPick(
                  matching.map((o) => o.value),
                  true
                )
              }
            >
              {query ? 'Select matching' : 'Select all'}
            </button>
            <button
              type="button"
              className={BULK}
              disabled={!matching.some((o) => o.selected)}
              onClick={() =>
                onPick(
                  matching.map((o) => o.value),
                  false
                )
              }
            >
              {query ? 'Deselect matching' : 'Deselect all'}
            </button>
          </div>
          {rows.map((o, i) => {
            const id = `${baseId}-${i}`;
            return (
              <label
                key={o.value}
                htmlFor={id}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent ${
                  o.count === 0 && !o.selected ? 'text-muted-foreground' : ''
                }`}
              >
                <Checkbox id={id} checked={o.selected} onCheckedChange={() => onToggle(o.value)} />
                <span className="min-w-0 flex-1 truncate" title={optionText(o.value)}>
                  {optionText(o.value)}
                </span>
                <Badge variant="secondary" className="tabular-nums">
                  {o.count}
                </Badge>
              </label>
            );
          })}
          {matching.length > rows.length && (
            <p className="px-2 py-1 text-[11px] text-muted-foreground">
              {matching.length - rows.length} more: refine the search
            </p>
          )}
          {query && matching.length === 0 && (
            <p className="px-2 py-1 text-[11px] text-muted-foreground">No value matches</p>
          )}
        </>
      )}
    </section>
  );
}
