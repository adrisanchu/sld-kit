<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import Check from 'lucide-svelte/icons/check';
  import {
    DEFAULT_COMPOSITE_FACETS,
    FACET_NONE,
    clearFacets,
    facetOptions,
    isFilterActive,
    keepKnownFacets,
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

  /**
   * The default filter panel: one section per facet, a checkbox per value with
   * how many children it would show (given the other facets), a per-facet
   * "Clear", and a "Showing N of M · Clear all" summary. Values of one facet
   * combine with OR, facets with AND (core `facetOptions` / `visibleChildIds`).
   * A facet with fewer than two values is left out unless something is picked
   * in it. Headless: every change only dispatches `change`.
   *
   * Use it on its own to put the filters anywhere (a side sheet, a sidebar);
   * `CompositeFilter` wraps it in a toolbar button and pop-up.
   */

  /** The composite's UNFILTERED layout: options and counts cover every child. */
  export let layout: CompositeLayout;
  /** What to filter by (default `DEFAULT_COMPOSITE_FACETS`: voltage, substation). Ignored when `scopes` is given. */
  export let facets: readonly CompositeFacet[] = DEFAULT_COMPOSITE_FACETS;
  /**
   * Filter every kind of entity, not only the children: the facets of each
   * scope (core `discoverFilterScopes`). The panel shows one group per scope
   * with something to pick; the app hides what's picked with core
   * `filterVisibility` + `applyFilter`.
   */
  export let scopes: FilterScopes | undefined = undefined;
  /** The current selection (controlled: update it from `change`). */
  export let value: FilterSelection = {};
  /** How to show a value (default: the value itself), e.g. `disconnected` → "Disconnected". */
  export let valueLabel: ((facetKey: string, value: string) => string) | undefined = undefined;
  export let labels: CompositeFilterLabelOverrides = {};
  /**
   * Draw it as a card of its own (default `true`): width, border, shadow. Off
   * to embed it in a host that already frames it (a side sheet, a sidebar).
   */
  export let framed = true;
  let className = '';
  export { className as class };

  const dispatch = createEventDispatcher<{ change: FilterSelection; close: void }>();

  $: L = filterLabels(labels);
  // Picks in a facet that isn't offered (any more) are ignored and dropped on the next change.
  $: picks = keepKnownFacets(value, scopes ? scopeFacetList(scopes) : facets);
  // A facet with fewer than two values is left out unless something is picked in it.
  const useful = (g: FacetOptions) => g.options.length > 1 || g.options.some((o) => o.selected);
  let sections: { scope: FilterScopeId | null; shown: number; total: number; facets: FacetOptions[] }[];
  $: sections = scopes
    ? scopedFacetOptions(layout, scopes, picks)
        .map((s) => ({ ...s, facets: s.facets.filter(useful) }))
        .filter((s) => s.facets.length)
    : [{ scope: null, shown: 0, total: 0, facets: facetOptions(layout.children, facets, picks).filter(useful) }];
  // Scope headings only when there's more than one kind of entity to filter.
  $: headed = sections.length > 1 || (sections.length === 1 && !!sections[0].scope && sections[0].scope !== 'diagram');
  $: total = layout.children.length;
  $: shown = visibleChildIds(layout.children, scopes ? scopes.diagram : facets, picks)?.size ?? total;
  $: active = isFilterActive(picks);

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      dispatch('close');
    }
  }
</script>

<!-- svelte-ignore a11y-no-noninteractive-element-interactions (Esc closes the group's pop-up) -->
<div
  role="group"
  aria-label={L.heading}
  class="sld-filter flex flex-col overflow-hidden text-foreground {framed
    ? 'max-h-[min(28rem,calc(100vh-8rem))] w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-background/95 shadow-lg backdrop-blur-sm'
    : 'h-full w-full'} {className}"
  on:keydown={onKeydown}
>
  <div class="flex items-baseline justify-between gap-2 border-b border-border px-3 py-2">
    <span class="text-sm font-medium">{L.heading}</span>
    <span class="text-xs tabular-nums text-muted-foreground" aria-live="polite">{L.showing(shown, total)}</span>
  </div>
  <div class="min-h-0 flex-1 overflow-y-auto p-1">
    {#if sections.every((sec) => !sec.facets.length)}
      <p class="px-2 py-2 text-xs text-muted-foreground">{L.empty}</p>
    {/if}
    {#each sections as sec (sec.scope)}
      <div
        class={headed && sec.scope ? 'sld-filter-scope py-1' : 'contents'}
        role={headed && sec.scope ? 'group' : undefined}
        aria-label={headed && sec.scope ? L.scopes[sec.scope] : undefined}
      >
        {#if headed && sec.scope}
          <div class="flex items-baseline justify-between gap-2 px-2 pb-0.5 pt-1">
            <h2 class="text-xs font-semibold">{L.scopes[sec.scope]}</h2>
            <span class="text-[11px] tabular-nums text-muted-foreground">{L.showing(sec.shown, sec.total)}</span>
          </div>
        {/if}
        {#each sec.facets as g (g.key)}
          <section class="py-1" aria-label={g.label}>
            <div class="flex h-6 items-center justify-between px-2">
              <h3 class="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.label}</h3>
              {#if g.options.some((o) => o.selected)}
                <button
                  type="button"
                  class="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                  on:click={() => dispatch('change', clearFacets(picks, [g.key]))}
                >
                  {L.clearFacet}
                </button>
              {/if}
            </div>
            <ul>
              {#each g.options as o (o.value)}
                <li>
                  <label
                    class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors hover:bg-accent {o.count ===
                      0 && !o.selected
                      ? 'text-muted-foreground'
                      : ''}"
                  >
                    <input
                      type="checkbox"
                      class="peer sr-only"
                      checked={o.selected}
                      on:change={() => dispatch('change', toggleFacetValue(picks, g.key, o.value))}
                    />
                    <span
                      aria-hidden="true"
                      class="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-input transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
                    >
                      {#if o.selected}<Check class="h-3 w-3" stroke-width={3} />{/if}
                    </span>
                    <span class="min-w-0 flex-1 truncate">
                      {o.value === FACET_NONE ? L.none : (valueLabel?.(g.key, o.value) ?? o.value)}
                    </span>
                    <span class="text-xs tabular-nums text-muted-foreground">{o.count}</span>
                  </label>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
    {/each}
  </div>
  <div class="flex justify-end border-t border-border px-2 py-1.5">
    <button
      type="button"
      disabled={!active}
      class="rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
      on:click={() => dispatch('change', clearFacets(picks))}
    >
      {L.clearAll}
    </button>
  </div>
</div>
