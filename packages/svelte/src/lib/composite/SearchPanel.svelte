<script context="module" lang="ts">
  let seq = 0;
</script>

<script lang="ts">
  import { createEventDispatcher, onMount, tick } from 'svelte';
  import Search from 'lucide-svelte/icons/search';
  import EyeOff from 'lucide-svelte/icons/eye-off';
  import { matchRange, searchChildren, type ChildLayout, type CompositeLayout, type SearchHit } from '@sld-kit/core';
  import { DEFAULT_COMPOSITE_SEARCH_LABELS, type CompositeSearchLabels } from '../labels';

  /**
   * The default search panel: a search input that filters as you type, and the
   * hits below it (↑ / ↓ to move, Enter to pick, Esc to close). The matched
   * text is highlighted; a hit that isn't its name (e.g. an id) shows that text
   * in mono under it. Headless: picking only dispatches `pick`.
   *
   * Use it on its own to put search anywhere (a side sheet, a page header);
   * `CompositeSearch` wraps it in a toolbar button and pop-up.
   */

  /**
   * What to search: the composite's layout. Pass the UNFILTERED one when a
   * filter hides children, so hidden matches still show up (see `hiddenIds`).
   */
  export let layout: CompositeLayout;
  /** The texts each child is searched by (core `searchChildren`'s `fields`). Default: name, library id, instance id. */
  export let fields: ((child: ChildLayout) => readonly (string | null | undefined)[]) | undefined = undefined;
  /** Replace the matching entirely: return your own hits (e.g. element-level ones with their own `bounds`). */
  export let search: ((query: string, layout: CompositeLayout) => SearchHit[]) | undefined = undefined;
  /** At most this many hits (default 50). */
  export let limit: number | undefined = undefined;
  /** Children a filter currently hides: their hits are flagged (still pickable). */
  export let hiddenIds: ReadonlySet<string> | null = null;
  export let labels: Partial<CompositeSearchLabels> = {};
  /** Focus the input on mount (default true). */
  export let autoFocus = true;
  let className = '';
  export { className as class };

  const dispatch = createEventDispatcher<{ pick: SearchHit; close: void }>();
  const listId = `sld-search-${++seq}`;

  $: L = { ...DEFAULT_COMPOSITE_SEARCH_LABELS, ...labels };
  let query = '';
  let active = 0;
  let input: HTMLInputElement;
  let list: HTMLUListElement | undefined;

  $: hits = search ? search(query, layout) : searchChildren(layout, query, { fields, limit });
  $: current = Math.min(active, Math.max(0, hits.length - 1));

  onMount(() => {
    if (autoFocus) input?.focus();
  });

  async function scrollToCurrent() {
    await tick();
    (list?.children[current] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' });
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!hits.length) return;
      active = (current + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      scrollToCurrent();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (hits[current]) dispatch('pick', hits[current]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      dispatch('close');
    }
  }

  /** `text` split around the part that matches the query. */
  function parts(text: string, q: string): [string, string, string] {
    const r = matchRange(text, q);
    return r ? [text.slice(0, r[0]), text.slice(r[0], r[1]), text.slice(r[1])] : [text, '', ''];
  }
</script>

<div
  role="search"
  class="sld-search flex w-72 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border border-border bg-background/95 text-foreground shadow-lg backdrop-blur-sm {className}"
>
  <label class="flex items-center gap-2 border-b border-border px-3">
    <Search class="h-4 w-4 shrink-0 text-muted-foreground" />
    <span class="sr-only">{L.button}</span>
    <input
      bind:this={input}
      type="search"
      bind:value={query}
      placeholder={L.placeholder}
      role="combobox"
      aria-expanded={hits.length > 0}
      aria-controls={listId}
      aria-activedescendant={hits.length ? `${listId}-${current}` : undefined}
      class="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      on:input={() => (active = 0)}
      on:keydown={onKeydown}
    />
  </label>
  {#if !query.trim()}
    <p class="px-3 py-2.5 text-xs text-muted-foreground">{L.hint}</p>
  {:else if hits.length === 0}
    <p class="px-3 py-2.5 text-xs text-muted-foreground">{L.noResults}</p>
  {:else}
    <ul bind:this={list} id={listId} role="listbox" class="max-h-72 overflow-y-auto p-1">
      {#each hits as hit, i (`${hit.instanceId}:${i}`)}
        {@const hidden = !!hiddenIds?.has(hit.instanceId)}
        {@const label = parts(hit.label, query)}
        <!-- svelte-ignore a11y-click-events-have-key-events (the input owns the keyboard) -->
        <li
          id="{listId}-{i}"
          role="option"
          aria-selected={i === current}
          data-hidden={hidden ? 'true' : undefined}
          class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm {i === current
            ? 'bg-accent'
            : ''} {hidden ? 'text-muted-foreground' : ''}"
          on:mousedown|preventDefault
          on:mouseenter={() => (active = i)}
          on:click={() => dispatch('pick', hit)}
        >
          <span class="min-w-0 flex-1">
            <span class="block truncate"
              >{label[0]}{#if label[1]}<mark class="rounded-sm bg-primary/15 px-px text-inherit">{label[1]}</mark
                >{/if}{label[2]}</span
            >
            {#if hit.sublabel}
              {@const sub = parts(hit.sublabel, query)}
              <span class="block truncate font-mono text-[11px] text-muted-foreground"
                >{sub[0]}{#if sub[1]}<mark class="rounded-sm bg-primary/15 px-px text-inherit">{sub[1]}</mark
                  >{/if}{sub[2]}</span
              >
            {/if}
          </span>
          {#if hidden}
            <span title={L.hidden} class="shrink-0"><EyeOff class="h-3.5 w-3.5" aria-label={L.hidden} /></span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <span class="sr-only" aria-live="polite">{query.trim() ? L.results(hits.length) : ''}</span>
</div>
