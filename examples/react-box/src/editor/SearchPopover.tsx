import { useMemo, useState } from 'react';
import { searchChildren, type ChildLayout, type CompositeLayout, type SearchHit } from '@sld-kit/core';
import { EyeOff, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut
} from '@/components/ui/command';
import { voltageClass } from '../fixture';

/**
 * This app searches substations by **name or substation** (not ids): the
 * custom `fields` the core `searchChildren` takes, to show the override.
 */
const FIELDS = (c: ChildLayout) => [c.name, c.instance.resolved?.meta.substation];

const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K';

/**
 * react-box's own search, the "replace it all" path: instead of the adapter's
 * `CompositeSearch` pop-up, a shadcn Popover anchored to a toolbar button,
 * holding a `Command` list. Matching is still core's (`searchChildren`, with
 * this app's `fields`); cmdk only draws and drives the keyboard.
 *
 * Hits are grouped by voltage, highest first, each with its voltage colour.
 */
export function SearchPopover({
  layout,
  open,
  onOpenChange,
  hiddenIds = null,
  onPick
}: {
  /** The unfiltered layout, so hidden substations are still found. */
  layout: CompositeLayout;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hiddenIds?: ReadonlySet<string> | null;
  onPick: (hit: SearchHit) => void;
}) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const kvOf = new Map(layout.children.map((c) => [c.instance.id, c.instance.resolved?.meta.voltageKv]));
    const byKv = new Map<number | undefined, SearchHit[]>();
    for (const hit of searchChildren(layout, query, { fields: FIELDS })) {
      const kv = kvOf.get(hit.instanceId);
      byKv.set(kv, [...(byKv.get(kv) ?? []), hit]);
    }
    return [...byKv].sort(([a], [b]) => (b ?? -1) - (a ?? -1));
  }, [layout, query]);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setQuery('');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          title={`Search substations (${MOD_KEY})`}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
            open ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          }`}
        >
          <Search className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={14} className="w-80 overflow-hidden p-0">
        <Command shouldFilter={false} label="Search substations">
          <CommandInput value={query} onValueChange={setQuery} placeholder="Substation name or group…" autoFocus />
          <CommandList>
            {query.trim() ? (
              <CommandEmpty>No substation matches “{query.trim()}”</CommandEmpty>
            ) : (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                Type a name or a substation group, then pick one to fly there.
              </p>
            )}
            {groups.map(([kv, hits]) => (
              <CommandGroup key={kv ?? 'none'} heading={kv != null ? `${kv} kV` : 'Other'}>
                {hits.map((hit) => {
                  const hidden = !!hiddenIds?.has(hit.instanceId);
                  return (
                    <CommandItem
                      key={hit.instanceId}
                      value={hit.instanceId}
                      onSelect={() => {
                        onOpenChange(false);
                        setQuery('');
                        onPick(hit);
                      }}
                      className={hidden ? 'text-muted-foreground' : undefined}
                    >
                      <span
                        className={`${voltageClass(kv)} size-2 shrink-0 rounded-full`}
                        style={{ background: 'var(--sld-pos)' }}
                      />
                      <span className="min-w-0 flex-1 truncate">{hit.label}</span>
                      {hit.sublabel && <CommandShortcut className="tracking-normal">{hit.sublabel}</CommandShortcut>}
                      {hidden && <EyeOff className="size-3.5" aria-label="Hidden by a filter" />}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
