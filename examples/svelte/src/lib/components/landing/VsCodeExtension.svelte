<script lang="ts">
  // "In your editor" section: the VS Code extension, drawn as the editor it
  // lives in. On the left, a diagram file with a rule-coded error and its hover,
  // and the live preview beside it; the preview draws in, bus first, and the
  // squiggle runs under the duplicate id when the section scrolls into view.
  // On the right, what it does and the download (the latest GitHub Release).
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import ArrowRight from 'lucide-svelte/icons/arrow-right';
  import ArrowUpRight from 'lucide-svelte/icons/arrow-up-right';
  import Download from 'lucide-svelte/icons/download';
  import Braces from 'lucide-svelte/icons/braces';
  import Columns2 from 'lucide-svelte/icons/columns-2';
  import CircleX from 'lucide-svelte/icons/circle-x';
  import TriangleAlert from 'lucide-svelte/icons/triangle-alert';
  import CopyButton from './CopyButton.svelte';
  import { GITHUB_URL, VSCODE_VSIX_URL } from '$lib/components/layout/navItems';
  // The version the release job ships, read from the extension's manifest.
  import { version } from '../../../../../../extensions/vscode/package.json';

  const install = 'code --install-extension sld-kit-vscode.vsix';

  const facts = [
    { k: 'Every rule as you type', v: 'underlined where it is, linked to its rule' },
    { k: 'Autocomplete', v: 'every field, from the JSON Schema' },
    { k: 'Live preview', v: 'beside the editor, exactly as the SVG export draws it' },
    { k: 'Composites', v: 'find their diagrams in the bundle or the workspace' }
  ];

  // The file, one token list per line: p = punctuation, k = key, s = string,
  // n = number, f = folded region, e = the string the error sits on.
  type Tok = [cls: 'p' | 'k' | 's' | 'n' | 'f' | 'e', text: string];
  const el = (id: Tok, kind: string): Tok[] => [
    ['p', '    { '],
    ['k', '"id"'],
    ['p', ': '],
    id,
    ['p', ', '],
    ['k', '"kind"'],
    ['p', ': '],
    ['s', `"${kind}"`],
    ['p', ' '],
    ['f', '⋯'],
    ['p', ' },']
  ];
  const lines: Tok[][] = [
    [['p', '{']],
    [
      ['p', '  '],
      ['k', '"$schema"'],
      ['p', ': '],
      ['s', '"…/diagram/v2.json"'],
      ['p', ',']
    ],
    [
      ['p', '  '],
      ['k', '"version"'],
      ['p', ': '],
      ['n', '2'],
      ['p', ',']
    ],
    [
      ['p', '  '],
      ['k', '"meta"'],
      ['p', ': { '],
      ['k', '"id"'],
      ['p', ': '],
      ['s', '"example-220"'],
      ['p', ' },']
    ],
    [
      ['p', '  '],
      ['k', '"grid"'],
      ['p', ': { '],
      ['k', '"rows"'],
      ['p', ': '],
      ['n', '3'],
      ['p', ', '],
      ['k', '"cols"'],
      ['p', ': '],
      ['n', '3'],
      ['p', ' },']
    ],
    [
      ['p', '  '],
      ['k', '"elements"'],
      ['p', ': [']
    ],
    el(['s', '"B1"'], 'busbar'),
    el(['s', '"Q1"'], 'position'),
    el(['e', '"Q1"'], 'position'),
    el(['s', '"Q3"'], 'position'),
    [['p', '  ]']],
    [['p', '}']]
  ];

  // The preview: one bus, three bays (wire, breaker, wire, feeder arrow).
  const bays = [64, 116, 168];

  let root: HTMLElement;
  let live = false;

  onMount(() => {
    if (!('IntersectionObserver' in window)) {
      live = true;
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          live = true;
          io.disconnect();
        }
      },
      { threshold: 0.3 }
    );
    io.observe(root);
    return () => io.disconnect();
  });
</script>

<div
  bind:this={root}
  class="vsc grid grid-cols-[minmax(0,1fr)] items-center gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
  class:live
>
  <!-- The editor window -->
  <div class="window min-w-0 overflow-hidden rounded-xl border bg-card/70 shadow-sm backdrop-blur-sm">
    <!-- Title bar -->
    <div class="relative flex items-center border-b px-3 py-2">
      <div class="flex gap-1.5" aria-hidden="true">
        <span class="h-2.5 w-2.5 rounded-full bg-muted-foreground/25"></span>
        <span class="h-2.5 w-2.5 rounded-full bg-muted-foreground/25"></span>
        <span class="h-2.5 w-2.5 rounded-full bg-muted-foreground/25"></span>
      </div>
      <span
        class="absolute inset-x-16 truncate text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground"
      >
        example-220.sld.json — workspace
      </span>
    </div>

    <div class="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
      <!-- Code pane -->
      <div class="min-w-0 border-b md:border-b-0 md:border-r">
        <div class="flex border-b bg-muted/30 text-[11px]">
          <span class="tab active inline-flex items-center gap-1.5 border-r bg-card px-3 py-1.5 font-mono">
            <Braces class="h-3 w-3 text-[hsl(var(--sld-pos-transformer))]" /> example-220.sld.json
          </span>
        </div>
        <div class="overflow-x-auto">
          <div
            class="code min-w-max py-3 pb-14 font-mono text-[11px] leading-[1.7]"
            role="img"
            aria-label="A diagram file in the editor: the second element with id Q1 is underlined, and its hover reads: Duplicate id: Q1, sld-kit D041."
          >
            {#each lines as line, i (i)}
              <div class="row" class:current={i === 8} aria-hidden="true">
                <span class="ln">{i + 1}</span>{#each line as [cls, text], j (j)}{#if cls === 'e'}<span class="err"
                      >{text}<svg class="squiggle" viewBox="0 0 24 4" preserveAspectRatio="none"
                        ><path
                          d="M0 3 L2 1 L4 3 L6 1 L8 3 L10 1 L12 3 L14 1 L16 3 L18 1 L20 3 L22 1 L24 3"
                          pathLength="1"
                        /></svg
                      ><span class="hover"
                        ><span class="block text-foreground">Duplicate id: Q1</span><span
                          class="mt-0.5 block text-muted-foreground"
                          >sld-kit(<span class="underline decoration-dotted underline-offset-2">D041</span>)</span
                        ><span class="mt-1.5 block border-t pt-1.5 text-[10px] text-muted-foreground"
                          >View Problem · Quick Fix…</span
                        ></span
                      ></span
                    ><span class="caret"></span>{:else}<span class={cls}>{text}</span>{/if}{/each}
              </div>
            {/each}
          </div>
        </div>
      </div>

      <!-- Preview pane -->
      <div class="flex min-w-0 flex-col">
        <div class="flex border-b bg-muted/30 text-[11px]">
          <span class="inline-flex items-center gap-1.5 border-r bg-card px-3 py-1.5 font-mono">
            <Columns2 class="h-3 w-3 text-muted-foreground" /> Preview example-220
          </span>
        </div>
        <div class="flex flex-1 items-center justify-center bg-background/60 px-4 py-4">
          <svg
            viewBox="22 14 188 156"
            class="w-full max-w-[14rem] md:max-w-[18rem]"
            role="img"
            aria-label="The live preview: a bus bar with three bays, each a breaker and a feeder."
          >
            <g class="dev" style="--i:0">
              <line x1="36" y1="40" x2="196" y2="40" class="bar" />
              <text x="36" y="28" class="tag">BB1 · 220 kV</text>
            </g>
            {#each bays as x, i (x)}
              <g class="dev" style="--i:{i + 1}">
                <line x1={x} y1="40" x2={x} y2="70" class="wire" style="animation-delay:{i * 0.3}s" />
                <rect x={x - 8} y="70" width="16" height="16" rx="2" class="breaker" />
                <line x1={x} y1="86" x2={x} y2="126" class="wire" style="animation-delay:{i * 0.3 + 0.2}s" />
                <path d="M {x} 140 L {x - 6.5} 126 L {x + 6.5} 126 Z" class="arrow" />
                <text {x} y="160" text-anchor="middle" class="tag">L{i + 1}</text>
              </g>
            {/each}
          </svg>
        </div>
        <div class="flex items-center gap-1.5 border-t px-3 py-1.5" aria-hidden="true">
          {#each ['Fit', '1:1', 'SVG ↓'] as chip (chip)}
            <span class="rounded border px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground">{chip}</span>
          {/each}
        </div>
      </div>
    </div>

    <!-- Problems panel -->
    <div class="border-t px-3 pb-2.5 pt-2 font-mono text-[10.5px]">
      <div class="flex gap-4 text-[9.5px] uppercase tracking-widest text-muted-foreground" aria-hidden="true">
        <span class="border-b border-foreground pb-0.5 text-foreground"
          >Problems <span class="ml-1 rounded-full bg-muted px-1.5 py-px">1</span></span
        >
        <span>Output</span>
        <span class="hidden sm:inline">Terminal</span>
      </div>
      <p class="mt-2 flex min-w-0 items-center gap-2">
        <CircleX class="error-icon h-3 w-3 shrink-0" />
        <span class="shrink-0">Duplicate id: Q1</span>
        <span class="truncate text-muted-foreground">sld-kit(D041) [Ln 9, Col 13]</span>
      </p>
    </div>

    <!-- Status bar -->
    <div
      class="flex items-center justify-between gap-3 bg-primary px-3 py-1 font-mono text-[10px] text-primary-foreground"
    >
      <span class="inline-flex items-center gap-2.5">
        <span class="inline-flex items-center gap-1"><CircleX class="h-3 w-3" /> 1</span>
        <span class="inline-flex items-center gap-1"><TriangleAlert class="h-3 w-3" /> 0</span>
      </span>
      <span class="inline-flex items-center gap-3">
        <span class="hidden sm:inline">Ln 9, Col 17</span>
        <span>{'{}'} JSON</span>
        <span>sld-kit</span>
      </span>
    </div>
  </div>

  <!-- What it is, and the download -->
  <div class="flex flex-col justify-center">
    <div class="flex flex-wrap items-center gap-2">
      <p class="font-mono text-xs text-primary">sld-kit-vscode</p>
      <span class="rounded border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">v{version}</span>
      <span class="rounded border border-dashed px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">.vsix</span>
    </div>
    <h3 class="mt-3 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
      Write the JSON, watch the diagram.
    </h3>
    <p class="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
      An extension for VS Code, Cursor and VSCodium that reads your diagram and composite files: it checks them while
      you type, completes them as you go, and draws them in a tab beside the editor.
    </p>

    <ul class="mt-5 space-y-2 text-sm">
      {#each facts as f (f.k)}
        <li class="flex gap-2 text-muted-foreground">
          <span class="mt-[7px] h-1.5 w-1.5 shrink-0 rotate-45 bg-primary"></span>
          <span><span class="font-medium text-foreground">{f.k}</span> — {f.v}</span>
        </li>
      {/each}
    </ul>

    <div class="mt-6 grid gap-3 sm:flex sm:flex-wrap sm:items-center">
      <a
        href={VSCODE_VSIX_URL}
        class="group inline-flex items-center justify-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-transform hover:-translate-y-0.5"
      >
        <Download class="h-4 w-4 transition-transform group-hover:translate-y-0.5" /> Download .vsix
        <span class="font-mono text-xs opacity-60">v{version}</span>
      </a>
      <a
        href="{base}/docs/schema/getting-started/vs-code-extension/"
        class="group inline-flex items-center justify-center gap-1 px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        Read the docs <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </a>
    </div>

    <p class="mt-5 text-xs text-muted-foreground">Not on the Marketplace yet: install the file you downloaded.</p>
    <div class="mt-2 flex items-center gap-2 rounded-md border border-border bg-muted/40 py-1.5 pl-3 pr-1.5">
      <span aria-hidden="true" class="select-none font-mono text-xs text-primary">&gt;</span>
      <code class="scrollbar-thin min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs leading-relaxed"
        >{install}</code
      >
      <CopyButton text={install} label="Copy the install command" />
    </div>
    <p class="mt-2 text-xs text-muted-foreground">
      or <span class="text-foreground">Extensions → ⋯ → Install from VSIX…</span> ·
      <a
        href="{GITHUB_URL}/releases"
        target="_blank"
        rel="noopener noreferrer"
        class="group inline-flex items-center gap-0.5 font-medium transition-colors hover:text-foreground"
      >
        All releases <ArrowUpRight class="h-3 w-3 transition-transform group-hover:-translate-y-0.5" />
      </a>
    </p>
  </div>
</div>

<style>
  /* The code, coloured with the theme's tokens. */
  /* Rows don't wrap; only the tokens keep their spaces, so the markup's own
     indentation never shows. */
  .code .row {
    padding-right: 1rem;
    white-space: nowrap;
  }
  .code .row > span {
    white-space: pre;
  }
  .code .row.current {
    background: hsl(var(--muted) / 0.6);
  }
  .code .ln {
    display: inline-block;
    width: 2.25rem;
    padding-right: 0.75rem;
    text-align: right;
    user-select: none;
    color: hsl(var(--muted-foreground) / 0.55);
  }
  .code .row.current .ln {
    color: hsl(var(--foreground) / 0.8);
  }
  .code .p {
    color: hsl(var(--foreground) / 0.7);
  }
  .code .k {
    color: hsl(var(--sld-pos-line));
  }
  .code .s,
  .code .err {
    color: hsl(var(--sld-pos-machine));
  }
  .code .n {
    color: hsl(var(--sld-pos-renewable));
  }
  .code .f {
    padding: 0 0.2em;
    border-radius: 3px;
    background: hsl(var(--muted));
    color: hsl(var(--muted-foreground));
  }

  /* The error: a squiggle drawn under the id, then its hover. */
  .err {
    position: relative;
  }
  .squiggle {
    position: absolute;
    left: 0;
    bottom: -2px;
    width: 100%;
    height: 4px;
    overflow: visible;
  }
  .squiggle path {
    fill: none;
    stroke: hsl(var(--sld-pos-demand));
    stroke-width: 1.2;
    stroke-dasharray: 1;
    stroke-dashoffset: 0;
    vector-effect: non-scaling-stroke;
    transition: stroke-dashoffset 0.7s ease 0.9s;
  }
  .vsc:not(.live) .squiggle path {
    stroke-dashoffset: 1;
  }
  .hover {
    position: absolute;
    top: calc(100% + 6px);
    left: -0.5rem;
    z-index: 1;
    width: max-content;
    max-width: 15rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid hsl(var(--border));
    border-radius: 6px;
    background: hsl(var(--popover));
    box-shadow: 0 8px 24px -12px hsl(var(--foreground) / 0.35);
    line-height: 1.45;
    white-space: normal;
    font-size: 10.5px;
    transition:
      opacity 0.35s ease 1.6s,
      transform 0.45s cubic-bezier(0.22, 1, 0.36, 1) 1.6s;
  }
  .vsc:not(.live) .hover {
    opacity: 0;
    transform: translateY(-4px);
  }
  :global(.vsc .error-icon) {
    color: hsl(var(--sld-pos-demand));
  }
  .caret {
    display: inline-block;
    width: 1.5px;
    height: 1.15em;
    margin-left: 1px;
    vertical-align: -0.2em;
    background: hsl(var(--foreground));
    animation: blink 1.1s steps(1) infinite;
  }

  /* The preview, in the page's SLD vocabulary. */
  .bar {
    stroke: hsl(var(--foreground));
    stroke-width: 3;
    stroke-linecap: round;
  }
  .wire {
    stroke: hsl(var(--primary));
    stroke-width: 1.5;
    stroke-dasharray: 5 5;
    animation: flow 1.6s linear infinite;
  }
  .breaker {
    fill: hsl(var(--primary));
    stroke: hsl(var(--background));
    stroke-width: 1.5;
  }
  .arrow {
    fill: hsl(var(--primary));
  }
  .tag {
    font-family: ui-monospace, monospace;
    font-size: 9px;
    letter-spacing: 0.08em;
    fill: hsl(var(--muted-foreground));
  }

  /* Draws in, bus first, when the section scrolls into view. */
  .vsc .dev {
    transition:
      opacity 0.45s ease,
      transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
    transition-delay: calc(0.15s + var(--i) * 0.14s);
  }
  .vsc:not(.live) .dev {
    opacity: 0;
    transform: translateY(-8px);
  }

  @keyframes flow {
    to {
      stroke-dashoffset: -20;
    }
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .wire,
    :global(.vsc .error-icon) {
      color: hsl(var(--sld-pos-demand));
    }
    .caret {
      animation: none;
    }
    .vsc .dev,
    .squiggle path,
    .hover {
      transition: none;
    }
    .vsc:not(.live) .dev,
    .vsc:not(.live) .hover {
      opacity: 1;
      transform: none;
    }
    .vsc:not(.live) .squiggle path {
      stroke-dashoffset: 0;
    }
  }
</style>
