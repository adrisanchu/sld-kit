<script lang="ts">
  // One docs page: the article (prerendered HTML from markdown) and its
  // "On this page" outline, which follows the reader as they scroll.
  import { onMount, tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import FileText from 'lucide-svelte/icons/file-text';
  import Pencil from 'lucide-svelte/icons/pencil';
  import type { PageData } from './$types';

  export let data: PageData;

  let article: HTMLElement;
  let activeId = '';
  let observer: IntersectionObserver | undefined;

  $: canonical = `${$page.url.origin}${$page.url.pathname}`;
  $: fullTitle = `${data.title} · ${data.pkgLabel} · SLD-KIT docs`;

  /** Highlight the section whose heading most recently crossed the top of the view. */
  async function trackHeadings() {
    observer?.disconnect();
    await tick();
    const headings = [...article.querySelectorAll<HTMLElement>('h2[id], h3[id]')];
    activeId = headings[0]?.id ?? '';
    observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) activeId = (e.target as HTMLElement).id;
      },
      { rootMargin: '-72px 0px -70% 0px' }
    );
    headings.forEach((h) => observer!.observe(h));
  }

  /** Copy buttons on code blocks (rendered at build time; wired here). */
  async function onClick(event: MouseEvent) {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
    if (!button) return;
    const code = button.closest('figure')?.querySelector('pre')?.innerText ?? '';
    try {
      await navigator.clipboard.writeText(code);
      button.classList.add('copied');
      setTimeout(() => button.classList.remove('copied'), 1400);
    } catch {
      // Clipboard blocked (e.g. insecure context): nothing to do.
    }
  }

  onMount(() => {
    trackHeadings();
    // Delegated: one listener for every copy button the markdown rendered.
    article.addEventListener('click', onClick);
    return () => {
      observer?.disconnect();
      article.removeEventListener('click', onClick);
    };
  });
  afterNavigate(() => trackHeadings());
</script>

<svelte:head>
  <title>{fullTitle}</title>
  <meta name="description" content={data.description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="article" />
  <meta property="og:title" content={fullTitle} />
  <meta property="og:description" content={data.description} />
  <meta property="og:url" content={canonical} />
  <link rel="alternate" type="text/markdown" href={data.mdUrl} />
</svelte:head>

<div class="flex">
  <main class="min-w-0 flex-1 px-5 pb-24 pt-10 sm:px-10 lg:px-14">
    <header class="max-w-[46rem]">
      <p class="docs-eyebrow docs-rise">{data.pkgLabel} · {data.section}</p>
      <h1 class="docs-title docs-rise docs-rise-1 mt-3">{data.title}</h1>
      <p class="docs-lead docs-rise docs-rise-2 mt-4">{data.description}</p>
    </header>

    <article bind:this={article} class="prose-sld docs-rise docs-rise-3 mt-8">
      {@html data.html}
    </article>

    <footer class="mt-16 max-w-[46rem]">
      <nav class="docs-pager grid gap-3 sm:grid-cols-2" aria-label="Previous and next page">
        {#if data.prev}
          <a href="{base}/docs/{data.pkg}/{data.prev.path}/">
            <span class="label">Previous</span>
            <span class="title block">{data.prev.title}</span>
          </a>
        {:else}
          <span></span>
        {/if}
        {#if data.next}
          <a href="{base}/docs/{data.pkg}/{data.next.path}/" class="text-right">
            <span class="label">Next</span>
            <span class="title block">{data.next.title}</span>
          </a>
        {/if}
      </nav>
      <div class="mt-8 flex flex-wrap gap-x-6 gap-y-2">
        <a
          href={data.editUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="docs-toplink inline-flex items-center gap-2 text-sm"
        >
          <Pencil class="h-3.5 w-3.5" /> Edit this page on GitHub
        </a>
        <a href={data.mdUrl} data-sveltekit-reload class="docs-toplink inline-flex items-center gap-2 text-sm">
          <FileText class="h-3.5 w-3.5" /> View as Markdown
        </a>
      </div>
    </footer>
  </main>

  {#if data.toc.length}
    <aside class="hidden w-60 shrink-0 xl:block" aria-label="On this page">
      <div class="sticky top-14 max-h-[calc(100dvh-3.5rem)] overflow-y-auto py-10 pr-6">
        <p class="docs-toc-title mb-3">On this page</p>
        <nav class="docs-toc">
          {#each data.toc as entry (entry.id)}
            <a
              href="#{entry.id}"
              class:depth-3={entry.depth === 3}
              class:mono={entry.code}
              class:active={entry.id === activeId}>{entry.text}</a
            >
          {/each}
        </nav>
      </div>
    </aside>
  {/if}
</div>
