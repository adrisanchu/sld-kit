import { useMemo } from 'react';
import {
  FACET_NONE,
  activeFilterCount,
  clearFacets,
  facetOptions,
  toggleFacetValue,
  type CompositeLayout,
  type FilterSelection
} from '@sld-kit/core';
import { ListFilter } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { FACETS } from '../tags';

/**
 * react-box's own layer filter, the "replace it all" path: instead of the
 * adapter's `CompositeFilter` pop-up, a shadcn Popover right above a toolbar
 * button, with shadcn Checkboxes and Badges. The logic is still core's
 * (`facetOptions`, `toggleFacetValue`, `clearFacets`); this only draws it.
 *
 * It stays open while you tick, so the canvas hides and shows substations live.
 */
export function FilterPopover({
  layout,
  value,
  onChange,
  shown,
  open,
  onOpenChange
}: {
  /** The UNFILTERED layout: options and counts cover every substation. */
  layout: CompositeLayout;
  value: FilterSelection;
  onChange: (selection: FilterSelection) => void;
  /** How many substations the selection shows. */
  shown: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const groups = useMemo(() => facetOptions(layout.children, FACETS, value), [layout, value]);
  const count = activeFilterCount(value);
  const total = layout.children.length;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Filter substations"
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
        <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1">
          {groups.map((g) => {
            const any = g.options.some((o) => o.selected);
            return (
              <section key={g.key} className="py-1">
                <div className="flex h-6 items-center justify-between px-2">
                  <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{g.label}</h3>
                  {any && (
                    <button
                      type="button"
                      className="text-[11px] text-muted-foreground hover:text-foreground"
                      onClick={() => onChange(clearFacets(value, [g.key]))}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {g.options.map((o) => {
                  const id = `filter-${g.key}-${o.value || 'none'}`;
                  return (
                    <label
                      key={o.value}
                      htmlFor={id}
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent ${
                        o.count === 0 && !o.selected ? 'text-muted-foreground' : ''
                      }`}
                    >
                      <Checkbox
                        id={id}
                        checked={o.selected}
                        onCheckedChange={() => onChange(toggleFacetValue(value, g.key, o.value))}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {o.value === FACET_NONE ? (g.key === 'community' ? 'No community' : '(none)') : o.value}
                      </span>
                      <Badge variant="secondary" className="tabular-nums">
                        {o.count}
                      </Badge>
                    </label>
                  );
                })}
              </section>
            );
          })}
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
