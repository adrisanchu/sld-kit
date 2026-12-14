<script lang="ts">
  // "Interchange" section: @sld-kit/cim drawn in the page's SLD vocabulary. On
  // the left, one bay as sld-kit draws it; on the right, the same bay as the CIM
  // export sees it, exploded into its devices (the default line template), each
  // tagged with its CIM class. The devices draw in, bus to feeder, when the
  // section scrolls into view. Below, the real EQ output for that breaker.
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import ArrowRight from 'lucide-svelte/icons/arrow-right';
  import ArrowUpRight from 'lucide-svelte/icons/arrow-up-right';
  import CopyButton from './CopyButton.svelte';
  import { GITHUB_URL } from '$lib/components/layout/navItems';

  const install = 'npm i @sld-kit/core @sld-kit/cim';

  const facts = [
    { k: 'Stable mRIDs', v: 'export twice, get the same file' },
    { k: 'Round trip', v: 'import a file, export it again: the same file' },
    { k: 'Bay templates', v: 'generic defaults, or your own rules per bay type' },
    { k: 'Coded issues', v: 'what it cannot map is reported, never guessed' }
  ];

  // The exploded bay, bus side first. `y` is the device's centre on the chain.
  const labels = [
    { y: 40, cls: 'BusbarSection' },
    { y: 64, cls: 'Disconnector' },
    { y: 102, cls: 'Breaker' },
    { y: 126, cls: 'CurrentTransformer' },
    { y: 160, cls: 'Disconnector' },
    { y: 238, cls: 'ACLineSegment' }
  ];

  // The L1 breaker of the docs' CIM quickstart, as `toCgmesXml` writes it.
  const mrid = '67aeda41-3afe-5aa8-8ca5-8ce17474c468';
  const bay = '958186a4-2838-56d0-b20a-1609d69aabc1';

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
      { threshold: 0.25 }
    );
    io.observe(root);
    return () => io.disconnect();
  });
</script>

<div bind:this={root} class="cim grid items-stretch gap-6 lg:grid-cols-[1.05fr_1fr]" class:live>
  <!-- The bay, drawn and exported -->
  <div class="rounded-xl border bg-card/60 p-5 shadow-sm backdrop-blur-sm sm:p-6">
    <div
      class="mb-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-muted-foreground"
    >
      <span>drawn · 1 bay</span><span>exported · cgmes eq</span>
    </div>
    <svg
      viewBox="0 0 360 268"
      class="w-full"
      role="img"
      aria-label="One line bay as drawn in sld-kit, and the same bay exported to CIM: a disconnector, a breaker, a current transformer, a line disconnector, an earthing switch and the line, joined by connectivity nodes."
    >
      <!-- Left: the bay as sld-kit draws it. -->
      <line x1="16" y1="40" x2="112" y2="40" class="bar" />
      <line x1="64" y1="40" x2="64" y2="110" class="wire" />
      <rect x="40" y="110" width="48" height="40" rx="4" class="box" />
      <text x="64" y="134" text-anchor="middle" class="box-label">L1</text>
      <line x1="64" y1="150" x2="64" y2="226" class="wire" style="animation-delay:.4s" />
      <path d="M 64 242 L 57.5 228 L 70.5 228 Z" class="arrow" />
      <text x="16" y="30" class="tag">B1 · 400 kV</text>

      <!-- Middle: the template expands the box. -->
      <g class="expand">
        <path d="M 96 108 C 120 108, 124 52, 150 52" class="bracket" />
        <path d="M 96 152 C 120 152, 124 246, 150 246" class="bracket" />
        <text x="122" y="133" text-anchor="middle" class="tag">template</text>
      </g>

      <!-- Right: the same bay, device by device. -->
      <g class="dev" style="--i:0">
        <line x1="168" y1="40" x2="208" y2="40" class="bar" />
        <circle cx="196" cy="40" r="2.6" class="cn" />
      </g>
      <g class="dev" style="--i:1">
        <line x1="196" y1="40" x2="196" y2="54" class="wire-solid" />
        <line x1="190" y1="54" x2="202" y2="54" class="sym" />
        <line x1="196" y1="54" x2="196" y2="76" class="sym" />
        <line x1="196" y1="76" x2="196" y2="88" class="wire-solid" />
        <circle cx="196" cy="88" r="2.6" class="cn" />
      </g>
      <g class="dev" style="--i:2">
        <line x1="196" y1="88" x2="196" y2="94" class="wire-solid" />
        <rect x="188" y="94" width="16" height="16" rx="2" class="breaker" />
        <line x1="196" y1="110" x2="196" y2="120" class="wire-solid" />
      </g>
      <g class="dev" style="--i:3">
        <circle cx="196" cy="126" r="6" class="sym ct" />
        <line x1="196" y1="132" x2="196" y2="144" class="wire-solid" />
        <circle cx="196" cy="144" r="2.6" class="cn" />
      </g>
      <g class="dev" style="--i:4">
        <line x1="196" y1="144" x2="196" y2="150" class="wire-solid" />
        <line x1="190" y1="150" x2="202" y2="150" class="sym" />
        <line x1="196" y1="150" x2="196" y2="172" class="sym" />
        <line x1="196" y1="172" x2="196" y2="186" class="wire-solid" />
        <circle cx="196" cy="186" r="2.6" class="cn" />
      </g>
      <!-- Earthing switch on the outgoing node: open, to ground. -->
      <g class="dev" style="--i:5">
        <line x1="196" y1="186" x2="220" y2="186" class="wire-solid" />
        <line x1="220" y1="186" x2="220" y2="192" class="sym" />
        <line x1="220" y1="206" x2="229" y2="193" class="sym" />
        <line x1="220" y1="206" x2="220" y2="210" class="sym" />
        <line x1="212" y1="210" x2="228" y2="210" class="sym" />
        <line x1="215" y1="214" x2="225" y2="214" class="sym" />
        <line x1="218" y1="218" x2="222" y2="218" class="sym" />
        <text x="236" y="214" class="cls">GroundDisconnector</text>
      </g>
      <g class="dev" style="--i:6">
        <line x1="196" y1="186" x2="196" y2="226" class="wire" />
        <path d="M 196 242 L 189.5 228 L 202.5 228 Z" class="arrow" />
      </g>

      <!-- CIM class of each device, on a leader. -->
      {#each labels as l, i (i)}
        <g class="dev" style="--i:{i === 5 ? 6 : i}">
          <line x1="212" y1={l.y} x2="230" y2={l.y} class="leader" />
          <text x="236" y={l.y + 3} class="cls">{l.cls}</text>
        </g>
      {/each}
    </svg>
  </div>

  <!-- What the package is -->
  <div class="flex flex-col justify-center">
    <div class="flex flex-wrap items-center gap-2">
      <p class="font-mono text-xs text-primary">@sld-kit/cim</p>
      <span class="rounded border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
        >CGMES 3.0 · EQ · SSH · DL · GL</span
      >
      <span class="rounded border border-dashed px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">opt-in</span>
    </div>
    <h3 class="mt-3 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
      Hand the grid model over, and take it back, as CIM.
    </h3>
    <p class="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
      Export your diagrams as CGMES files for grid-model, planning and BIM tools: every bay expanded into its devices,
      connected the way you drew them, under a permanent identity, with the switching state, the drawing and the map.
      Import CGMES files back into diagrams, placed as the file draws them.
    </p>

    <ul class="mt-5 space-y-2 text-sm">
      {#each facts as f (f.k)}
        <li class="flex gap-2 text-muted-foreground">
          <span class="mt-[7px] h-1.5 w-1.5 shrink-0 rotate-45 bg-primary"></span>
          <span><span class="font-medium text-foreground">{f.k}</span> — {f.v}</span>
        </li>
      {/each}
    </ul>

    <div class="mt-5 flex items-center gap-2 rounded-md border border-border bg-muted/40 py-1.5 pl-3 pr-1.5">
      <code class="min-w-0 flex-1 break-words font-mono text-xs leading-relaxed">{install}</code>
      <CopyButton text={install} label="Copy the CIM install command" />
    </div>

    <div class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
      <a href="{base}/docs/cim/" class="group inline-flex items-center gap-1 text-sm font-medium text-primary">
        Read the CIM docs <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </a>
      <a
        href="{base}/showcase"
        class="group inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        Try the import <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </a>
      <a
        href="{GITHUB_URL}/tree/main/packages/cim"
        target="_blank"
        rel="noopener noreferrer"
        class="group inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        README <ArrowUpRight class="h-4 w-4 transition-transform group-hover:-translate-y-0.5" />
      </a>
    </div>
  </div>

  <!-- The breaker above, as it lands in the file -->
  <div class="min-w-0 overflow-hidden rounded-xl border bg-card/60 shadow-sm backdrop-blur-sm lg:col-span-2">
    <div
      class="flex items-center justify-between border-b px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground"
    >
      <span>example.eq.xml</span><span>L1.breaker</span>
    </div>
    <pre class="xml overflow-x-auto px-4 py-3 font-mono text-[11.5px] leading-relaxed sm:text-xs"><code
        ><span class="t">&lt;cim:Breaker</span> <span class="a">rdf:ID</span>=<span class="v"
          >"_<mark>{mrid}</mark>"</span
        ><span class="t">&gt;</span>
  <span class="t">&lt;cim:IdentifiedObject.mRID&gt;</span><mark>{mrid}</mark><span class="t"
          >&lt;/cim:IdentifiedObject.mRID&gt;</span
        >
  <span class="t">&lt;cim:IdentifiedObject.name&gt;</span>L1.breaker<span class="t"
          >&lt;/cim:IdentifiedObject.name&gt;</span
        >
  <span class="t">&lt;cim:Switch.normalOpen&gt;</span>false<span class="t">&lt;/cim:Switch.normalOpen&gt;</span>
  <span class="t">&lt;cim:Switch.retained&gt;</span>true<span class="t">&lt;/cim:Switch.retained&gt;</span>
  <span class="t">&lt;cim:Equipment.EquipmentContainer</span> <span class="a">rdf:resource</span>=<span class="v"
          >"#_{bay}"</span
        ><span class="t">/&gt;</span>
<span class="t">&lt;/cim:Breaker&gt;</span></code
      ></pre>
  </div>
</div>

<style>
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
  .wire-solid,
  .sym {
    stroke: hsl(var(--foreground) / 0.75);
    stroke-width: 1.6;
    stroke-linecap: round;
    fill: none;
  }
  .wire-solid {
    stroke: hsl(var(--primary));
    stroke-width: 1.5;
  }
  .ct {
    fill: hsl(var(--card));
  }
  .box {
    fill: hsl(var(--card));
    stroke: hsl(var(--foreground) / 0.7);
    stroke-width: 1.5;
  }
  .box-label {
    font-family: ui-monospace, monospace;
    font-size: 11px;
    fill: hsl(var(--foreground));
  }
  .breaker {
    fill: hsl(var(--primary));
    stroke: hsl(var(--background));
    stroke-width: 1.5;
  }
  .cn {
    fill: hsl(var(--background));
    stroke: hsl(var(--primary));
    stroke-width: 1.4;
  }
  .arrow {
    fill: hsl(var(--primary));
  }
  .bracket {
    fill: none;
    stroke: hsl(var(--muted-foreground) / 0.6);
    stroke-width: 1.2;
    stroke-dasharray: 3 4;
  }
  .leader {
    stroke: hsl(var(--muted-foreground) / 0.45);
    stroke-width: 1;
  }
  .tag,
  .cls {
    font-family: ui-monospace, monospace;
    font-size: 8.5px;
    letter-spacing: 0.08em;
    fill: hsl(var(--muted-foreground));
  }
  .tag {
    text-transform: uppercase;
  }
  .cls {
    font-size: 9.5px;
    letter-spacing: 0.02em;
    fill: hsl(var(--foreground) / 0.85);
  }

  /* The template explodes the bay: the bracket opens, then each device lands,
     bus side first. With reduced motion, everything is simply there. */
  .cim .expand,
  .cim .dev {
    transition:
      opacity 0.45s ease,
      transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .cim:not(.live) .expand,
  .cim:not(.live) .dev {
    opacity: 0;
  }
  .cim:not(.live) .dev {
    transform: translateX(-10px);
  }
  .cim .dev {
    transition-delay: calc(0.25s + var(--i) * 0.12s);
  }

  .xml mark {
    background: hsl(var(--primary) / 0.12);
    color: hsl(var(--foreground));
    border-radius: 2px;
    padding: 0 2px;
  }
  .xml .t {
    color: hsl(var(--primary));
  }
  .xml .a {
    color: hsl(var(--muted-foreground));
  }
  .xml .v {
    color: hsl(var(--foreground) / 0.85);
  }

  @keyframes flow {
    to {
      stroke-dashoffset: -20;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .wire {
      animation: none;
    }
    .cim .expand,
    .cim .dev {
      transition: none;
    }
    .cim:not(.live) .expand,
    .cim:not(.live) .dev {
      opacity: 1;
      transform: none;
    }
  }
</style>
