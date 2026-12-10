<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { slide } from 'svelte/transition';
  import Search from 'lucide-svelte/icons/search';
  import type { ChildLayout, CompositeLayout, SearchHit } from '@sld-kit/core';
  import SearchPanel from './SearchPanel.svelte';
  import { DEFAULT_COMPOSITE_SEARCH_LABELS, type CompositeSearchLabels } from '../labels';

  /**
   * A search button with the default pop-up: `SearchPanel`, opened right above
   * the button (or below, `placement="bottom"`), closed by Esc, a click outside
   * or a pick. Drop it in any toolbar; `CompositeToolbar` takes it as `search`.
   *
   * Overridable step by step: what's matched (`fields`, `search`), what the
   * pop-up shows (the `panel` slot, given `close`), or the whole UI
   * (`external`: the button only dispatches `open`).
   */

  /** What to search; pass the unfiltered layout when a filter hides children (see `hiddenIds`). */
  export let layout: CompositeLayout;
  export let fields: ((child: ChildLayout) => readonly (string | null | undefined)[]) | undefined = undefined;
  export let search: ((query: string, layout: CompositeLayout) => SearchHit[]) | undefined = undefined;
  export let limit: number | undefined = undefined;
  export let hiddenIds: ReadonlySet<string> | null = null;
  export let labels: Partial<CompositeSearchLabels> = {};
  /** Take over completely: the button only dispatches `open` (no pop-up); the app opens its own UI. */
  export let external = false;
  /** Highlight the button, e.g. while the app's own search UI is open. */
  export let active = false;
  /** Open with "/" when no input has focus (default true). */
  export let shortcut = true;
  /** Which side of the button the pop-up opens on (default `'top'`, for bottom toolbars). */
  export let placement: 'top' | 'bottom' = 'top';
  /** Classes for the button (default: the toolbars' round icon button). */
  export let buttonClass: string | undefined = undefined;

  const dispatch = createEventDispatcher<{ pick: SearchHit; open: void }>();
  $: L = { ...DEFAULT_COMPOSITE_SEARCH_LABELS, ...labels };

  let open = false;
  let root: HTMLDivElement;
  const close = () => (open = false);
  function trigger() {
    if (external) dispatch('open');
    else open = !open;
  }

  function onWindowKeydown(e: KeyboardEvent) {
    if (!shortcut) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))
      return;
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      trigger();
    }
  }
  // A press outside closes it.
  function onWindowPointerdown(e: PointerEvent) {
    if (open && !root?.contains(e.target as Node)) open = false;
  }

  const btn = 'flex h-8 w-8 items-center justify-center rounded-full transition-colors';
  $: btnClass =
    buttonClass ??
    `${btn} ${open || active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`;
</script>

<svelte:window on:keydown={onWindowKeydown} on:pointerdown|capture={onWindowPointerdown} />

<div bind:this={root} class="relative inline-flex">
  <button
    type="button"
    title={L.button}
    aria-expanded={external ? undefined : open}
    class={btnClass}
    on:click={trigger}
  >
    <span class="sr-only">{L.button}</span>
    <Search class="h-4 w-4" />
  </button>
  {#if open && !external}
    <!-- Outer box positions, inner box animates. -->
    <div class="absolute left-1/2 z-20 -translate-x-1/2 {placement === 'top' ? 'bottom-full mb-3' : 'top-full mt-3'}">
      <div transition:slide={{ axis: 'y', duration: 200 }}>
        {#if $$slots.panel}
          <slot name="panel" {close} />
        {:else}
          <SearchPanel
            {layout}
            {fields}
            {search}
            {limit}
            {hiddenIds}
            {labels}
            on:close={close}
            on:pick={(e) => {
              close();
              dispatch('pick', e.detail);
            }}
          />
        {/if}
      </div>
    </div>
  {/if}
</div>
