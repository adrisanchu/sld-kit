import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { EyeOff, Search } from 'lucide-react';
import { matchRange, searchChildren, type ChildLayout, type CompositeLayout, type SearchHit } from '@sld-kit/core';
import { DEFAULT_COMPOSITE_SEARCH_LABELS, type CompositeSearchLabels } from '../labels';
import { slideUpIn, useSldAnimations } from '../styles';

export interface SearchPanelProps {
  /**
   * What to search: the composite's layout. Pass the UNFILTERED one when a
   * filter hides children, so hidden matches still show up (see `hiddenIds`).
   */
  layout: CompositeLayout;
  /**
   * The texts each child is searched by (core `searchChildren`'s `fields`).
   * Default: name, library id, instance id.
   */
  fields?: (child: ChildLayout) => readonly (string | null | undefined)[];
  /** Replace the matching entirely: return your own hits (e.g. element-level ones with their own `bounds`). */
  search?: (query: string, layout: CompositeLayout) => SearchHit[];
  /** At most this many hits (default 50). */
  limit?: number;
  /** Children a filter currently hides: their hits are flagged (still pickable). */
  hiddenIds?: ReadonlySet<string> | null;
  labels?: Partial<CompositeSearchLabels>;
  /** Focus the input on mount (default true). */
  autoFocus?: boolean;
  /** A hit was picked (click or Enter). Fly to `hit.bounds`, select it… the app decides. */
  onPick?: (hit: SearchHit) => void;
  /** Esc in the input. */
  onClose?: () => void;
  className?: string;
}

/**
 * The default search panel: a search input that filters as you type, and the
 * hits below it (↑ / ↓ to move, Enter to pick, Esc to close). The matched text
 * is highlighted; a hit that isn't its name (e.g. an id) shows that text in
 * mono under it. Headless: picking only calls `onPick`.
 *
 * Use it on its own to put search anywhere (a side sheet, a page header);
 * `CompositeSearch` wraps it in a toolbar button and pop-up.
 */
export function SearchPanel({
  layout,
  fields,
  search,
  limit,
  hiddenIds = null,
  labels,
  autoFocus = true,
  onPick,
  onClose,
  className = ''
}: SearchPanelProps) {
  const L = useMemo(() => ({ ...DEFAULT_COMPOSITE_SEARCH_LABELS, ...labels }), [labels]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const hits = useMemo(
    () => (search ? search(query, layout) : searchChildren(layout, query, { fields, limit })),
    [search, query, layout, fields, limit]
  );
  const current = Math.min(active, Math.max(0, hits.length - 1));

  // Keep the highlighted hit in view while moving with the keyboard.
  useEffect(() => {
    const el = listRef.current?.children[current] as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!hits.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (hits[current]) onPick?.(hits[current]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose?.();
    }
  };

  return (
    <div
      role="search"
      className={`sld-search flex w-72 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border border-border bg-background/95 text-foreground shadow-lg backdrop-blur-sm ${className}`}
    >
      <label className="flex items-center gap-2 border-b border-border px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="sr-only">{L.button}</span>
        <input
          type="search"
          value={query}
          autoFocus={autoFocus}
          placeholder={L.placeholder}
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={listId}
          aria-activedescendant={hits.length ? `${listId}-${current}` : undefined}
          className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      {!query.trim() ? (
        <p className="px-3 py-2.5 text-xs text-muted-foreground">{L.hint}</p>
      ) : hits.length === 0 ? (
        <p className="px-3 py-2.5 text-xs text-muted-foreground">{L.noResults}</p>
      ) : (
        <ul ref={listRef} id={listId} role="listbox" className="max-h-72 overflow-y-auto p-1">
          {hits.map((hit, i) => {
            const hidden = !!hiddenIds?.has(hit.instanceId);
            return (
              <li
                key={`${hit.instanceId}:${i}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                data-hidden={hidden ? 'true' : undefined}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                  i === current ? 'bg-accent' : ''
                } ${hidden ? 'text-muted-foreground' : ''}`}
                // Keep focus in the input, so the keyboard keeps working.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => onPick?.(hit)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    <Highlight text={hit.label} query={query} />
                  </span>
                  {hit.sublabel && (
                    <span className="block truncate font-mono text-[11px] text-muted-foreground">
                      <Highlight text={hit.sublabel} query={query} />
                    </span>
                  )}
                </span>
                {hidden && (
                  <span title={L.hidden} className="shrink-0">
                    <EyeOff className="h-3.5 w-3.5" aria-label={L.hidden} />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <span className="sr-only" aria-live="polite">
        {query.trim() ? L.results(hits.length) : ''}
      </span>
    </div>
  );
}

/** `text` with the part that matches `query` marked. */
function Highlight({ text, query }: { text: string; query: string }) {
  const r = matchRange(text, query);
  if (!r) return <>{text}</>;
  return (
    <>
      {text.slice(0, r[0])}
      <mark className="rounded-sm bg-primary/15 px-px text-inherit">{text.slice(r[0], r[1])}</mark>
      {text.slice(r[1])}
    </>
  );
}

export interface CompositeSearchProps extends Omit<SearchPanelProps, 'onClose' | 'autoFocus' | 'className'> {
  /**
   * Take over completely: the button only calls this (no pop-up), and the app
   * opens its own UI (a side sheet, a command palette, another page).
   */
  onOpen?: () => void;
  /** Highlight the button, e.g. while the app's own search UI is open. */
  active?: boolean;
  /**
   * Replace what the pop-up shows (the default is `SearchPanel`). `close`
   * closes the pop-up.
   */
  renderPanel?: (ctx: { close: () => void }) => ReactNode;
  /** Open with "/" when no input has focus (default true). */
  shortcut?: boolean;
  /** Which side of the button the pop-up opens on (default `'top'`, for bottom toolbars). */
  placement?: 'top' | 'bottom';
  /** Classes for the button (default: the toolbars' round icon button). */
  buttonClassName?: string;
}

const BTN = 'flex h-8 w-8 items-center justify-center rounded-full transition-colors';
const BTN_ACTIVE = 'bg-primary text-primary-foreground';
const BTN_IDLE = 'text-muted-foreground hover:bg-accent hover:text-foreground';

/**
 * A search button with the default pop-up: `SearchPanel`, opened right above
 * the button (or below, `placement="bottom"`), closed by Esc, a click outside
 * or a pick. Drop it in any toolbar; `CompositeToolbar` takes it as `search`.
 *
 * Overridable step by step: what's matched (`fields`, `search`), what the
 * pop-up shows (`renderPanel`), or the whole UI (`onOpen`: the button only
 * reports the press).
 */
export function CompositeSearch({
  onOpen,
  active = false,
  renderPanel,
  shortcut = true,
  placement = 'top',
  buttonClassName,
  labels,
  onPick,
  ...panel
}: CompositeSearchProps) {
  useSldAnimations();
  const L = useMemo(() => ({ ...DEFAULT_COMPOSITE_SEARCH_LABELS, ...labels }), [labels]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  const trigger = () => (onOpen ? onOpen() : setOpen((o) => !o));

  // "/" opens it, like most search boxes; never while typing elsewhere.
  const latest = useRef(trigger);
  latest.current = trigger;
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))
        return;
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        latest.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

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
        className={buttonClassName ?? `${BTN} ${open || active ? BTN_ACTIVE : BTN_IDLE}`}
        onClick={trigger}
      >
        <span className="sr-only">{L.button}</span>
        <Search className="h-4 w-4" />
      </button>
      {open && !onOpen && (
        // Outer box positions, inner box animates (the animation's transform
        // would fight a positioning translate).
        <div
          className={`absolute left-1/2 z-20 -translate-x-1/2 ${placement === 'top' ? 'bottom-full mb-3' : 'top-full mt-3'}`}
        >
          <div data-sld-anim style={slideUpIn}>
            {renderPanel ? (
              renderPanel({ close })
            ) : (
              <SearchPanel
                {...panel}
                labels={labels}
                onClose={close}
                onPick={(hit) => {
                  close();
                  onPick?.(hit);
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
