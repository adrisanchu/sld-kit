<script lang="ts">
  // Renders an exported SVG string with copy / download actions.
  // The SVG is office-safe (presentation attributes only), so {@html} is fine.
  import Download from 'lucide-svelte/icons/download';
  import CopyIcon from './CopyIcon.svelte';
  import PaneHeader from './PaneHeader.svelte';

  export let svg = '';
  export let filename = 'diagram.svg';
  /** What produced it, shown after the filename. */
  export let note = '';

  function downloadSvg() {
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
</script>

<div class="flex h-full flex-col overflow-hidden rounded-md border border-border">
  <PaneHeader title={filename} {note}>
    <button
      type="button"
      on:click={downloadSvg}
      disabled={!svg}
      class="rounded p-1.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
      title="Download {filename}"
      aria-label="Download {filename}"
    >
      <Download class="h-4 w-4" />
    </button>
    <CopyIcon text={svg} label="Copy the SVG" />
  </PaneHeader>
  <div class="svg-frame flex flex-1 items-center justify-center overflow-auto p-4">
    {#if svg}
      <div class="max-h-full max-w-full [&>svg]:h-auto [&>svg]:max-h-full [&>svg]:max-w-full">
        {@html svg}
      </div>
    {:else}
      <p class="text-sm text-muted-foreground">No diagram yet.</p>
    {/if}
  </div>
</div>

<style>
  /* Neutral checkered backdrop so white SVGs read clearly in either mode. */
  .svg-frame {
    background-color: hsl(var(--muted) / 0.3);
    background-image:
      linear-gradient(45deg, hsl(var(--muted) / 0.5) 25%, transparent 25%),
      linear-gradient(-45deg, hsl(var(--muted) / 0.5) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, hsl(var(--muted) / 0.5) 75%),
      linear-gradient(-45deg, transparent 75%, hsl(var(--muted) / 0.5) 75%);
    background-size: 16px 16px;
    background-position:
      0 0,
      0 8px,
      8px -8px,
      -8px 0;
  }
</style>
