<script lang="ts">
  // Docs home: what sld-kit is in one sentence, a small single-line diagram
  // that draws itself, and the ways in (the format, the engine, CIM interchange, PSS/E cases).
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import ArrowRight from 'lucide-svelte/icons/arrow-right';

  $: canonical = `${$page.url.origin}${$page.url.pathname}`;
  const title = 'SLD-KIT docs · single-line diagrams as JSON';
  const description =
    'Documentation for sld-kit: the SLD JSON format (@sld-kit/schema), the TypeScript engine (@sld-kit/core), CIM / CGMES export and import (@sld-kit/cim) and PSS/E cases as diagrams (@sld-kit/psse).';
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={canonical} />
</svelte:head>

<main class="relative overflow-hidden">
  <div class="docs-gutter absolute inset-y-0 left-0 hidden w-6 border-l-0 md:block" aria-hidden="true"></div>
  <div class="docs-gutter absolute inset-y-0 right-0 hidden w-6 border-r-0 md:block" aria-hidden="true"></div>

  <section
    class="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-16 pt-16 md:grid-cols-[1.1fr_1fr] md:px-12 md:pt-24"
  >
    <div>
      <p class="docs-eyebrow docs-rise">Documentation</p>
      <h1 class="docs-title docs-rise docs-rise-1 mt-4 text-[clamp(2.6rem,6vw,4.1rem)]">
        Single-line diagrams,<br /><em class="font-normal italic">as plain JSON.</em>
      </h1>
      <p class="docs-lead docs-rise docs-rise-2 mt-6">
        sld-kit stores an electrical single-line diagram as a small, versioned JSON file: bus bars, bays and the
        connections between them, with no pixel coordinates. The format is open to any language; the engine draws, edits
        and exports it.
      </p>
    </div>

    <!-- A bus bar, two bays and a feeder leaving the drawing: the shape every page here is about. -->
    <svg
      class="landing-sld docs-rise docs-rise-2 w-full max-w-md justify-self-center"
      viewBox="0 0 320 220"
      role="img"
      aria-label="A single-line diagram: one bus bar feeding two bays, one of which leaves the drawing as a feeder."
    >
      <g class="draw" fill="none" stroke-linecap="square">
        <line class="bar" x1="24" y1="44" x2="296" y2="44" />
        <line class="stem s1" x1="104" y1="44" x2="104" y2="86" />
        <line class="stem s2" x1="216" y1="44" x2="216" y2="86" />
        <rect class="bay b1" x="76" y="86" width="56" height="40" rx="4" />
        <rect class="bay b2" x="188" y="86" width="56" height="40" rx="4" />
        <line class="stem s3" x1="104" y1="126" x2="104" y2="176" />
        <line class="stem s4" x1="216" y1="126" x2="216" y2="150" />
        <circle class="xfmr x1" cx="216" cy="160" r="10" />
        <circle class="xfmr x2" cx="216" cy="174" r="10" />
      </g>
      <path class="arrow" d="M 97 176 L 111 176 L 104 190 Z" />
      <circle class="junction" cx="104" cy="44" r="3.5" />
      <circle class="junction" cx="216" cy="44" r="3.5" />
      <g class="labels" font-family="var(--font-mono)" font-size="9" letter-spacing="1.5">
        <text x="24" y="34">BB1 · 400 KV</text>
        <text x="104" y="110" text-anchor="middle">L1</text>
        <text x="216" y="110" text-anchor="middle">T1</text>
        <text x="104" y="206" text-anchor="middle">FEEDER A</text>
      </g>
    </svg>
  </section>

  <section class="mx-auto grid max-w-6xl gap-5 px-6 pb-24 md:grid-cols-2 md:px-12">
    <a href="{base}/docs/schema/" class="landing-card docs-rise docs-rise-3 group">
      <p class="docs-eyebrow">@sld-kit/schema · any language</p>
      <h2 class="mt-3 [font-family:var(--font-display)] text-[1.75rem] font-medium leading-tight">The file format</h2>
      <p class="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">
        What a diagram file holds, the validation rules with their stable codes, JSON Schema files for Python and other
        tools, and the conformance suite that proves an implementation right.
      </p>
      <span class="landing-go mt-6">Read the format <ArrowRight class="h-4 w-4" /></span>
    </a>
    <a href="{base}/docs/core/" class="landing-card docs-rise docs-rise-3 group">
      <p class="docs-eyebrow">@sld-kit/core · TypeScript</p>
      <h2 class="mt-3 [font-family:var(--font-display)] text-[1.75rem] font-medium leading-tight">The engine</h2>
      <p class="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">
        Build and edit diagrams with undoable commands, lay them out on the grid, compose many into one canvas, and
        export SVG that pastes straight into PowerPoint.
      </p>
      <span class="landing-go mt-6">Start building <ArrowRight class="h-4 w-4" /></span>
    </a>
    <a href="{base}/docs/cim/" class="landing-card docs-rise docs-rise-3 group">
      <p class="docs-eyebrow">@sld-kit/cim · CGMES</p>
      <h2 class="mt-3 [font-family:var(--font-display)] text-[1.75rem] font-medium leading-tight">CIM interchange</h2>
      <p class="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">
        Exchange diagrams with grid-model tools as CGMES files, out and back in: every bay expanded into its devices,
        with identities that stay the same on every round trip.
      </p>
      <span class="landing-go mt-6">CIM in and out <ArrowRight class="h-4 w-4" /></span>
    </a>
    <a href="{base}/docs/psse/" class="landing-card docs-rise docs-rise-3 group">
      <p class="docs-eyebrow">@sld-kit/psse · .raw, .rawx</p>
      <h2 class="mt-3 [font-family:var(--font-display)] text-[1.75rem] font-medium leading-tight">PSS/E cases</h2>
      <p class="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">
        Open a planning case as a drawing: one diagram per voltage level, and the whole grid as boxes joined by its
        lines and transformers, placed without needing coordinates.
      </p>
      <span class="landing-go mt-6">Open a case <ArrowRight class="h-4 w-4" /></span>
    </a>
  </section>

  <section class="mx-auto max-w-6xl px-6 pb-24 md:px-12">
    <div class="landing-agents docs-rise docs-rise-3">
      <p class="docs-eyebrow">For AI agents</p>
      <p class="mt-2 text-[0.95rem] leading-relaxed text-muted-foreground">
        The same docs as plain markdown, following <a href="https://llmstxt.org/" rel="noopener noreferrer">llms.txt</a
        >: every page has a <code>.md</code> copy, and the short bundle fits in a system prompt.
      </p>
      <ul class="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <li><a href="{base}/llms.txt" data-sveltekit-reload>llms.txt</a> <span>index</span></li>
        <li>
          <a href="{base}/llms-small.txt" data-sveltekit-reload>llms-small.txt</a> <span>format + authoring</span>
        </li>
        <li><a href="{base}/llms-full.txt" data-sveltekit-reload>llms-full.txt</a> <span>everything</span></li>
      </ul>
    </div>
  </section>
</main>

<style>
  .landing-agents {
    border-top: 1px solid hsl(var(--docs-rule));
    padding-top: 1.5rem;
  }
  .landing-agents li a,
  .landing-agents code {
    font-family: var(--font-mono);
    font-size: 0.875rem;
  }
  .landing-agents a {
    color: hsl(var(--docs-accent));
  }
  .landing-agents a:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .landing-agents li span {
    margin-left: 0.4rem;
    font-size: 0.8rem;
    color: hsl(var(--docs-muted));
  }
  .landing-sld .draw {
    stroke: hsl(var(--docs-ink));
    stroke-width: 1.5;
  }
  .landing-sld .bar {
    stroke: hsl(var(--docs-accent));
    stroke-width: 5;
  }
  .landing-sld .bay {
    fill: hsl(var(--background));
  }
  .landing-sld .arrow,
  .landing-sld .junction {
    fill: hsl(var(--docs-ink));
  }
  .landing-sld .labels {
    fill: hsl(var(--docs-muted));
  }

  @media (prefers-reduced-motion: no-preference) {
    .landing-sld .draw > * {
      stroke-dasharray: 320;
      stroke-dashoffset: 320;
      animation: draw 0.9s cubic-bezier(0.6, 0, 0.2, 1) forwards;
    }
    .landing-sld .bar {
      animation-delay: 0.15s !important;
    }
    .landing-sld .s1,
    .landing-sld .s2 {
      animation-delay: 0.55s !important;
    }
    .landing-sld .b1,
    .landing-sld .b2 {
      animation-delay: 0.75s !important;
    }
    .landing-sld .s3,
    .landing-sld .s4,
    .landing-sld .x1,
    .landing-sld .x2 {
      animation-delay: 1.05s !important;
    }
    .landing-sld .arrow,
    .landing-sld .junction,
    .landing-sld .labels {
      opacity: 0;
      animation: appear 0.5s ease-out 1.45s forwards;
    }
  }
  @keyframes draw {
    to {
      stroke-dashoffset: 0;
    }
  }
  @keyframes appear {
    to {
      opacity: 1;
    }
  }

  .landing-card {
    position: relative;
    display: block;
    padding: 1.75rem 1.75rem 1.5rem;
    border: 1px solid hsl(var(--docs-rule));
    border-radius: 0.85rem;
    background: hsl(var(--background));
    transition:
      border-color 0.2s,
      transform 0.2s;
  }
  /* The card's top edge is a bus bar too. */
  .landing-card::before {
    content: '';
    position: absolute;
    top: -2px;
    left: 1.75rem;
    width: 3rem;
    height: 3px;
    background: hsl(var(--docs-ink));
    transition:
      width 0.25s,
      background 0.25s;
  }
  .landing-card:hover {
    border-color: hsl(var(--docs-accent) / 0.55);
    transform: translateY(-2px);
  }
  .landing-card:hover::before {
    width: 5.5rem;
    background: hsl(var(--docs-accent));
  }
  .landing-go {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: hsl(var(--docs-accent-strong));
  }
</style>
