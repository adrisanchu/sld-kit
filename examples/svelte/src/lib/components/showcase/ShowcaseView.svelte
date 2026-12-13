<script lang="ts">
  // Example 1 — the interactive API showcase.
  // A tab per curated example; each shows three live-linked panes:
  // editable builder code → generated JSON → rendered SVG. The CIM tab edits a
  // diagram file instead: JSON → rendered SVG → CGMES EQ export (+ issues).
  import { onDestroy } from 'svelte';
  import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
  import TriangleAlert from 'lucide-svelte/icons/triangle-alert';
  import * as Tabs from '$lib/components/ui/tabs';
  import CodeEditor from './CodeEditor.svelte';
  import CodeBlock from './CodeBlock.svelte';
  import CopyIcon from './CopyIcon.svelte';
  import PaneHeader from './PaneHeader.svelte';
  import SvgPanel from './SvgPanel.svelte';
  import { SHOWCASE_EXAMPLES } from '$lib/showcase/examples';
  import { runCimExample, runExample, type CimRunResult, type RunResult } from '$lib/showcase/runExample';

  let active = SHOWCASE_EXAMPLES[0].id;

  // Per-tab editable code, seeded from the curated snippets.
  const codeById: Record<string, string> = Object.fromEntries(SHOWCASE_EXAMPLES.map((e) => [e.id, e.code]));

  let result: RunResult = { json: null, svg: null, error: null };
  let cim: CimRunResult = { svg: null, xml: null, issues: [], error: null };
  let debounce: ReturnType<typeof setTimeout> | undefined;

  $: current = SHOWCASE_EXAMPLES.find((e) => e.id === active) ?? SHOWCASE_EXAMPLES[0];
  $: isCim = current.kind === 'cim';
  $: error = isCim ? cim.error : result.error;
  // `inline code` in the descriptions.
  $: descriptionParts = current.description.split('`');

  // Re-run whenever the active tab or its code changes (debounced).
  $: schedule(active, codeById[active]);

  function schedule(_id: string, code: string) {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (current.kind === 'cim') cim = runCimExample(code);
      else result = runExample(code);
    }, 250);
  }

  function reset() {
    codeById[active] = current.code;
  }

  onDestroy(() => clearTimeout(debounce));
</script>

<div class="flex flex-col gap-4 lg:h-full">
  <Tabs.Root bind:value={active} class="flex min-h-0 flex-1 flex-col">
    <!-- Wraps onto two rows on narrow screens instead of running off the edge. -->
    <Tabs.List class="h-auto w-full flex-wrap justify-start gap-1 sm:w-fit">
      {#each SHOWCASE_EXAMPLES as ex (ex.id)}
        <Tabs.Trigger value={ex.id}>{ex.label}</Tabs.Trigger>
      {/each}
    </Tabs.List>

    <p class="mt-3 text-sm text-muted-foreground">
      {#each descriptionParts as part, i (i)}{#if i % 2}<code
            class="whitespace-nowrap rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">{part}</code
          >{:else}{part}{/if}{/each}
    </p>

    <!-- One grid of three panes; stacks on narrow viewports. -->
    <div class="mt-3 grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-3">
      <div class="flex min-h-[22rem] flex-col overflow-hidden rounded-md border border-border lg:min-h-0">
        <PaneHeader title={isCim ? 'example-400.json' : 'builder.ts'} note="editable">
          <button
            type="button"
            on:click={reset}
            class="rounded p-1.5 text-muted-foreground transition-colors hover:text-foreground"
            title="Reset to the original"
            aria-label="Reset to the original"
          >
            <RotateCcw class="h-4 w-4" />
          </button>
          <CopyIcon text={codeById[active]} label="Copy the {isCim ? 'diagram file' : 'code'}" />
        </PaneHeader>
        <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
          <CodeEditor bind:value={codeById[active]} framed={false} />
        </div>
      </div>

      {#if error}
        <div class="flex min-h-[22rem] flex-col gap-1.5 lg:col-span-2 lg:min-h-0">
          <div
            class="flex h-full items-start gap-2 overflow-auto rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
          >
            <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0" />
            <span class="whitespace-pre-wrap font-mono">{error}</span>
          </div>
        </div>
      {:else if isCim}
        <div class="flex min-h-[22rem] flex-col lg:min-h-0">
          <SvgPanel svg={cim.svg ?? ''} filename="example-400.svg" note="SvgExporter" />
        </div>

        <div class="flex min-h-[22rem] flex-col gap-2 lg:min-h-0">
          <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
            <CodeBlock lang="xml" text={cim.xml ?? ''} title="example-400.eq.xml" note="toCgmesXml" />
          </div>
          {#if cim.issues.length}
            <ul class="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
              {#each cim.issues as issue, i (i)}
                <li class="flex flex-wrap gap-x-2">
                  <code class="font-mono font-medium text-amber-700 dark:text-amber-400">{issue.code}</code>
                  <span>{issue.title}</span>
                  {#if issue.elementId}<code class="font-mono text-muted-foreground">{issue.elementId}</code>{/if}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {:else}
        <div class="flex min-h-[22rem] flex-col lg:min-h-0">
          <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
            <CodeBlock lang="json" text={result.json ?? ''} title="{current.id}.json" note="Serializer.toJSON" />
          </div>
        </div>

        <div class="flex min-h-[22rem] flex-col lg:min-h-0">
          <SvgPanel svg={result.svg ?? ''} filename="{current.id}.svg" note="SvgExporter" />
        </div>
      {/if}
    </div>
  </Tabs.Root>

  <p class="text-center text-xs text-muted-foreground">
    Runs entirely in your browser — the code is transpiled and executed client-side against the real
    <code class="whitespace-nowrap rounded bg-muted px-1 py-0.5">@sld-kit/core</code> and
    <code class="whitespace-nowrap rounded bg-muted px-1 py-0.5">@sld-kit/cim</code> packages.
  </p>
</div>
