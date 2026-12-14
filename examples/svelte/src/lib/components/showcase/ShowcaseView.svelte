<script lang="ts">
  // Example 1 — the interactive API showcase.
  // A tab per curated example; each shows three live-linked panes:
  // editable builder code → generated JSON → rendered SVG. The CIM export tab
  // edits a diagram file instead: JSON → rendered SVG → CGMES files (EQ, SSH,
  // DL) + issues. The CIM import tab goes back: CGMES EQ → JSON → SVG + issues.
  import { onDestroy } from 'svelte';
  import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
  import TriangleAlert from 'lucide-svelte/icons/triangle-alert';
  import * as Tabs from '$lib/components/ui/tabs';
  import CodeEditor from './CodeEditor.svelte';
  import CodeBlock from './CodeBlock.svelte';
  import CopyIcon from './CopyIcon.svelte';
  import IssueList from './IssueList.svelte';
  import PaneHeader from './PaneHeader.svelte';
  import SvgPanel from './SvgPanel.svelte';
  import { CIM_SEED_CREATED, SHOWCASE_EXAMPLES } from '$lib/showcase/examples';
  import {
    runCimExample,
    runCimImport,
    runExample,
    type CimImportResult,
    type CimRunResult,
    type RunResult
  } from '$lib/showcase/runExample';

  let active = SHOWCASE_EXAMPLES[0].id;

  // Per-tab editable code, seeded from the curated snippets.
  const codeById: Record<string, string> = Object.fromEntries(SHOWCASE_EXAMPLES.map((e) => [e.id, e.code]));

  let result: RunResult = { json: null, svg: null, error: null };
  let cim: CimRunResult = { svg: null, files: {}, issues: [], error: null };
  let imported: CimImportResult = { json: null, svg: null, issues: [], error: null };
  let debounce: ReturnType<typeof setTimeout> | undefined;

  // The CIM export's files, one shown at a time.
  const PROFILES = [
    { id: 'EQ', file: 'example-400.eq.xml', note: 'equipment' },
    { id: 'SSH', file: 'example-400.ssh.xml', note: 'switching state' },
    { id: 'DL', file: 'example-400.dl.xml', note: 'diagram layout' }
  ] as const;
  let profile: (typeof PROFILES)[number] = PROFILES[0];

  $: current = SHOWCASE_EXAMPLES.find((e) => e.id === active) ?? SHOWCASE_EXAMPLES[0];
  $: kind = current.kind ?? 'code';
  $: error = kind === 'cim' ? cim.error : kind === 'cim-import' ? imported.error : result.error;
  // `inline code` in the descriptions.
  $: descriptionParts = current.description.split('`');

  // Re-run whenever the active tab or its code changes (debounced).
  $: schedule(active, codeById[active]);

  function schedule(_id: string, code: string) {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (current.kind === 'cim') cim = runCimExample(code);
      else if (current.kind === 'cim-import') imported = runCimImport(code, CIM_SEED_CREATED);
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
        <PaneHeader title={current.file} note="editable">
          <button
            type="button"
            on:click={reset}
            class="rounded p-1.5 text-muted-foreground transition-colors hover:text-foreground"
            title="Reset to the original"
            aria-label="Reset to the original"
          >
            <RotateCcw class="h-4 w-4" />
          </button>
          <CopyIcon text={codeById[active]} label="Copy {current.file}" />
        </PaneHeader>
        <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
          <CodeEditor bind:value={codeById[active]} framed={false} language={kind === 'cim-import' ? 'xml' : 'ts'} />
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
      {:else if kind === 'cim'}
        <div class="flex min-h-[22rem] flex-col lg:min-h-0">
          <SvgPanel svg={cim.svg ?? ''} filename="example-400.svg" note="SvgExporter" />
        </div>

        <div class="flex min-h-[22rem] flex-col gap-2 lg:min-h-0">
          <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
            <CodeBlock lang="xml" text={cim.files[profile.id] ?? ''} title={profile.file} note="toCgmesFiles">
              <div
                slot="actions"
                class="mr-1 flex rounded-md border border-border p-0.5 font-mono text-[11px]"
                role="group"
                aria-label="CIM profile"
              >
                {#each PROFILES as p (p.id)}
                  <button
                    type="button"
                    class="rounded px-1.5 py-0.5 transition-colors {p.id === profile.id
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:text-foreground'}"
                    aria-pressed={p.id === profile.id}
                    title={p.note}
                    on:click={() => (profile = p)}>{p.id}</button
                  >
                {/each}
              </div>
            </CodeBlock>
          </div>
          <IssueList issues={cim.issues} />
        </div>
      {:else if kind === 'cim-import'}
        <div class="flex min-h-[22rem] flex-col lg:min-h-0">
          <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
            <CodeBlock lang="json" text={imported.json ?? ''} title="example-400.json" note="fromCim" />
          </div>
        </div>

        <div class="flex min-h-[22rem] flex-col gap-2 lg:min-h-0">
          <div class="min-h-0 max-lg:h-[85vh] lg:flex-1">
            <SvgPanel svg={imported.svg ?? ''} filename="example-400.svg" note="SvgExporter" />
          </div>
          <IssueList issues={imported.issues} />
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
