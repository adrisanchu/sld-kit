<script lang="ts">
  // The coded issues of a CIM export or import, below the pane they belong to.
  import type { CimRunIssue } from '$lib/showcase/runExample';

  export let issues: CimRunIssue[] = [];
</script>

{#if issues.length}
  <ul class="max-h-40 space-y-1 overflow-auto rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
    {#each issues as issue, i (i)}
      <li class="flex flex-wrap gap-x-2">
        <code class="font-mono font-medium text-amber-700 dark:text-amber-400">{issue.code}</code>
        <span>{issue.title}</span>
        {#if issue.elementId}<code class="font-mono text-muted-foreground">{issue.elementId}</code>{/if}
      </li>
    {/each}
  </ul>
{/if}
