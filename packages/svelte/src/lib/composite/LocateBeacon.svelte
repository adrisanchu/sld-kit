<script lang="ts">
  import { createEventDispatcher, onMount } from 'svelte';
  import type { Rect } from '@sld-kit/core';

  /**
   * "Here it is": after a fly-to (e.g. a search pick), a ring pulses out twice
   * from the target while a steady frame holds, then fades. Put it inside the
   * canvas (its default slot), in world coordinates; wrap it in a `{#key}` to
   * replay. Dispatches `done` once it has played: unmount it then.
   *
   * Screen-constant strokes; marked `data-sld-chrome`, so an export never
   * contains it. Under `prefers-reduced-motion` it is a still frame for the same
   * time. Style it through `.sld-beacon`, `.sld-beacon-ring`, `.sld-beacon-frame`.
   */

  /** The world rect to mark, e.g. a search hit's `bounds` or a child's `worldBounds`. */
  export let bounds: Rect;
  /** World units between the rect and the beacon (default 8). */
  export let padding = 8;
  /** How long it plays, in ms (default 1600). */
  export let durationMs = 1600;
  /** Extra classes on the root `<g>`; colour follows `currentColor` (default `text-primary`). */
  let className = 'text-primary';
  export { className as class };

  const dispatch = createEventDispatcher<{ done: void }>();
  onMount(() => {
    const t = setTimeout(() => dispatch('done'), durationMs);
    return () => clearTimeout(t);
  });

  $: x = bounds.x - padding;
  $: y = bounds.y - padding;
  $: width = bounds.width + 2 * padding;
  $: height = bounds.height + 2 * padding;
  $: rx = Math.min(10, width / 4, height / 4);
</script>

<g class="sld-beacon pointer-events-none {className}" data-sld-chrome>
  <rect
    {x}
    {y}
    {width}
    {height}
    {rx}
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    vector-effect="non-scaling-stroke"
    class="sld-beacon-frame"
  />
  <rect
    {x}
    {y}
    {width}
    {height}
    {rx}
    fill="none"
    stroke="currentColor"
    stroke-width="3"
    vector-effect="non-scaling-stroke"
    class="sld-beacon-ring"
  />
</g>

<style>
  .sld-beacon-ring {
    transform-box: fill-box;
    transform-origin: center;
    animation: sld-beacon-ring 700ms ease-out 2 both;
  }
  .sld-beacon-frame {
    animation: sld-beacon-frame 1600ms ease-out both;
  }
  @keyframes sld-beacon-ring {
    from {
      transform: scale(1);
      opacity: 0.9;
    }
    to {
      transform: scale(var(--sld-beacon-grow, 1.35));
      opacity: 0;
    }
  }
  @keyframes sld-beacon-frame {
    0%,
    70% {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .sld-beacon-ring {
      display: none;
    }
    .sld-beacon-frame {
      animation: none;
    }
  }
</style>
