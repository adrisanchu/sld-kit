<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { slide } from 'svelte/transition';
  import ListFilter from 'lucide-svelte/icons/list-filter';
  import {
    DEFAULT_COMPOSITE_FACETS,
    activeFilterCount,
    keepKnownFacets,
    scopeFacetList,
    type CompositeFacet,
    type FilterScopes,
    type CompositeLayout,
    type FilterSelection
  } from '@sld-kit/core';
  import FilterPanel from './FilterPanel.svelte';
  import { filterLabels, type CompositeFilterLabelOverrides } from '../labels';

  /**
   * A filter button with the default pop-up: `FilterPanel`, opened right above
   * the button (or below, `placement="bottom"`), closed by Esc or a click
   * outside; it stays open while you tick, so the canvas updates live. A badge
   * counts the values picked. Drop it in any toolbar; `CompositeToolbar` takes
   * it as `filter`.
   *
   * Overridable step by step: what's filtered by (`facets`, `valueLabel`),
   * what the pop-up shows (the `panel` slot, given `close`), or the whole UI
   * (`external`: the button only dispatches `open`).
   */

  /** The composite's UNFILTERED layout. */
  export let layout: CompositeLayout;
  export let facets: readonly CompositeFacet[] = DEFAULT_COMPOSITE_FACETS;
  /** Filter every kind of entity (core `discoverFilterScopes`): see `FilterPanel`. */
  export let scopes: FilterScopes | undefined = undefined;
  /** The current selection (controlled: update it from `change`). */
  export let value: FilterSelection = {};
  export let valueLabel: ((facetKey: string, value: string) => string) | undefined = undefined;
  export let labels: CompositeFilterLabelOverrides = {};
  /** Take over completely: the button only dispatches `open` (no pop-up). The badge still counts `value`. */
  export let external = false;
  /** Highlight the button, e.g. while the app's own filter UI is open. */
  export let active = false;
  /** Which side of the button the pop-up opens on (default `'top'`, for bottom toolbars). */
  export let placement: 'top' | 'bottom' = 'top';
  /** Classes for the button (default: the toolbars' round icon button). */
  export let buttonClass: string | undefined = undefined;

  const dispatch = createEventDispatcher<{ change: FilterSelection; open: void }>();
  $: L = filterLabels(labels);
  $: count = activeFilterCount(keepKnownFacets(value, scopes ? scopeFacetList(scopes) : facets));

  let open = false;
  let root: HTMLDivElement;
  const close = () => (open = false);
  function trigger() {
    if (external) dispatch('open');
    else open = !open;
  }
  // A press outside closes it.
  function onWindowPointerdown(e: PointerEvent) {
    if (open && !root?.contains(e.target as Node)) open = false;
  }

  $: lit = open || active;
  $: btnClass =
    buttonClass ??
    `relative flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
      lit ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
    }`;
</script>

<svelte:window on:pointerdown|capture={onWindowPointerdown} />

<div bind:this={root} class="relative inline-flex">
  <button
    type="button"
    title={L.button}
    aria-expanded={external ? undefined : open}
    class={btnClass}
    on:click={trigger}
  >
    <span class="sr-only">{count ? `${L.button} · ${L.active(count)}` : L.button}</span>
    <ListFilter class="h-4 w-4" />
    {#if count > 0}
      <span
        aria-hidden="true"
        class="sld-filter-badge pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums {lit
          ? 'bg-background text-foreground ring-1 ring-border'
          : 'bg-primary text-primary-foreground'}"
      >
        {count}
      </span>
    {/if}
  </button>
  {#if open && !external}
    <!-- Outer box positions, inner box animates. -->
    <div class="absolute left-1/2 z-20 -translate-x-1/2 {placement === 'top' ? 'bottom-full mb-3' : 'top-full mt-3'}">
      <div transition:slide={{ axis: 'y', duration: 200 }}>
        {#if $$slots.panel}
          <slot name="panel" {close} />
        {:else}
          <FilterPanel
            {layout}
            {facets}
            {scopes}
            {value}
            {valueLabel}
            {labels}
            on:close={close}
            on:change={(e) => dispatch('change', e.detail)}
          />
        {/if}
      </div>
    </div>
  {/if}
</div>
