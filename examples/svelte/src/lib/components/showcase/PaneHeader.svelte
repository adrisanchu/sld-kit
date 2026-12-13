<script lang="ts">
  // The title bar of a showcase pane, like the docs' code blocks: a filename on
  // the left, the pane's actions (copy, reset, download) on the right, always
  // visible (no hover-only buttons, so they work on touch screens too).
  export let title: string;
  /** A short note after the title, e.g. the API call that produced the pane. */
  export let note = '';
</script>

<div class="flex min-h-9 items-center gap-2 border-b border-border px-3 py-1">
  <span class="min-w-0 truncate font-mono text-xs text-muted-foreground">
    {title}{#if note}<span class="hidden text-muted-foreground/60 sm:inline">&nbsp;· {note}</span>{/if}
  </span>
  <div class="ml-auto flex shrink-0 items-center gap-0.5">
    <slot />
  </div>
</div>
