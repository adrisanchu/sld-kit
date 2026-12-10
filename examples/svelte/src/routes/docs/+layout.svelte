<script lang="ts">
  // The docs frame, modelled on the Svelte and Tailwind docs: a top bar, the
  // section nav on the left (a drawer on small screens), a hatched gutter,
  // then the page. Pages render their own "On this page" column.
  import '@fontsource/newsreader/500.css';
  import '@fontsource/newsreader/600.css';
  import '@fontsource/ibm-plex-sans/400.css';
  import '@fontsource/ibm-plex-sans/500.css';
  import '@fontsource/ibm-plex-sans/600.css';
  import '@fontsource/ibm-plex-mono/400.css';
  import '@fontsource/ibm-plex-mono/500.css';
  import '$lib/docs/docs.css';
  import { page } from '$app/stores';
  import { base } from '$app/paths';
  import Github from 'lucide-svelte/icons/github';
  import Sun from 'lucide-svelte/icons/sun';
  import Moon from 'lucide-svelte/icons/moon';
  import Menu from 'lucide-svelte/icons/menu';
  import { toggleMode } from 'mode-watcher';
  import * as Sheet from '$lib/components/ui/sheet';
  import { GITHUB_URL } from '$lib/components/layout/navItems';
  import DocsNav from '$lib/docs/DocsNav.svelte';
  import type { LayoutData } from './$types';

  export let data: LayoutData;

  let drawerOpen = false;

  $: pkg = ($page.params.pkg as 'schema' | 'core' | undefined) ?? 'schema';
  $: current = ($page.params.path ?? '').replace(/\/$/, '');
  $: onLanding = !$page.params.pkg;
</script>

<div class="docs min-h-dvh">
  <header class="docs-header">
    <div class="mx-auto flex h-full max-w-[90rem] items-center gap-6 px-4 sm:px-6">
      {#if !onLanding}
        <Sheet.Root bind:open={drawerOpen}>
          <Sheet.Trigger asChild let:builder>
            <button
              use:builder.action
              {...builder}
              class="-ml-1 rounded-md p-1.5 text-muted-foreground hover:text-foreground lg:hidden"
              aria-label="Open the docs menu"
            >
              <Menu class="h-5 w-5" />
            </button>
          </Sheet.Trigger>
          <Sheet.Content side="left" class="docs w-72 overflow-y-auto p-6">
            <DocsNav nav={data.nav} {pkg} {current} onNavigate={() => (drawerOpen = false)} />
          </Sheet.Content>
        </Sheet.Root>
      {/if}

      <a href="{base}/docs/" class="docs-brand flex items-center gap-2.5" aria-label="SLD-KIT docs home">
        <span class="docs-mark" aria-hidden="true"></span>
        SLD-KIT <span class="text-muted-foreground">DOCS</span>
      </a>

      <nav class="ml-auto flex items-center gap-5" aria-label="Site">
        <a href="{base}/docs/" class="docs-toplink hidden sm:block" aria-current="page">Docs</a>
        <a href="{base}/showcase" class="docs-toplink hidden sm:block">Showcase</a>
        <a href="{base}/sld" class="docs-toplink hidden sm:block">Editor</a>
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          class="docs-toplink"
          aria-label="sld-kit on GitHub"
        >
          <Github class="h-[1.15rem] w-[1.15rem]" />
        </a>
        <button type="button" on:click={toggleMode} class="docs-toplink" aria-label="Toggle dark mode">
          <Sun class="h-[1.15rem] w-[1.15rem] dark:hidden" />
          <Moon class="hidden h-[1.15rem] w-[1.15rem] dark:block" />
        </button>
      </nav>
    </div>
  </header>

  {#if onLanding}
    <slot />
  {:else}
    <div class="mx-auto flex max-w-[90rem]">
      <aside class="hidden w-64 shrink-0 lg:block">
        <div class="sticky top-14 max-h-[calc(100dvh-3.5rem)] overflow-y-auto px-6 py-8">
          <DocsNav nav={data.nav} {pkg} {current} />
        </div>
      </aside>
      <div class="docs-gutter hidden w-5 shrink-0 lg:block" aria-hidden="true"></div>
      <div class="min-w-0 flex-1">
        <slot />
      </div>
    </div>
  {/if}
</div>
