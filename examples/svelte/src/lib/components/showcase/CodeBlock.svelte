<script lang="ts">
  // Read-only, syntax-highlighted code block with a copy button. With a
  // `title`, it gets a header like the docs' code blocks (filename + copy
  // icon); without one, the copy button floats over the top-right corner.
  // Adapted from dpe-app's CodeBlock; highlighting is reactive so it can display
  // the live-generated JSON as the showcase re-runs.
  import hljs from 'highlight.js/lib/core';
  import json from 'highlight.js/lib/languages/json';
  import javascript from 'highlight.js/lib/languages/javascript';
  import typescript from 'highlight.js/lib/languages/typescript';
  import xml from 'highlight.js/lib/languages/xml';
  import CopyIcon from './CopyIcon.svelte';
  import PaneHeader from './PaneHeader.svelte';

  hljs.registerLanguage('json', json);
  hljs.registerLanguage('javascript', javascript);
  hljs.registerLanguage('typescript', typescript);
  hljs.registerLanguage('xml', xml);

  export let lang = '';
  export let text = '';
  /** Header title (a filename); none floats the copy button instead. */
  export let title = '';
  export let note = '';

  $: highlighted = highlight(text, lang);

  function highlight(value: string, language: string): string {
    try {
      if (language && hljs.getLanguage(language)) {
        return hljs.highlight(value, { language }).value;
      }
      return hljs.highlightAuto(value).value;
    } catch {
      return value;
    }
  }
</script>

{#if title}
  <div class="flex h-full flex-col overflow-hidden rounded-md border border-border bg-muted/40">
    <PaneHeader {title} {note}>
      <slot name="actions" />
      <CopyIcon {text} label="Copy {title}" />
    </PaneHeader>
    <pre class="titled min-h-0 flex-1 overflow-auto p-3 text-xs leading-relaxed"><code class="hljs"
        >{#if highlighted}{@html highlighted}{:else}{text}{/if}</code
      ></pre>
  </div>
{:else}
  <div class="group relative h-full">
    <div class="absolute right-1.5 top-1.5 z-10 opacity-0 transition-opacity group-hover:opacity-100">
      <CopyIcon {text} label="Copy code" />
    </div>
    <pre class="h-full overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed"><code
        class="hljs"
        >{#if highlighted}{@html highlighted}{:else}{text}{/if}</code
      ></pre>
  </div>
{/if}

<style>
  pre :global(.hljs) {
    color: #24292e;
  }
  pre :global(.hljs-keyword),
  pre :global(.hljs-selector-tag),
  pre :global(.hljs-deletion) {
    color: #d73a49;
  }
  pre :global(.hljs-string),
  pre :global(.hljs-addition) {
    color: #032f62;
  }
  pre :global(.hljs-attr),
  pre :global(.hljs-number),
  pre :global(.hljs-literal),
  pre :global(.hljs-variable),
  pre :global(.hljs-template-variable),
  pre :global(.hljs-built_in),
  pre :global(.hljs-type) {
    color: #005cc5;
  }
  pre :global(.hljs-comment),
  pre :global(.hljs-quote) {
    color: #6a737d;
    font-style: italic;
  }
  pre :global(.hljs-title),
  pre :global(.hljs-section),
  pre :global(.hljs-name) {
    color: #6f42c1;
  }

  :global(.dark) pre:not(.titled) {
    border-color: hsl(var(--muted-foreground) / 0.25);
  }
  :global(.dark) pre :global(.hljs) {
    color: hsl(210 40% 80%);
  }
  :global(.dark) pre :global(.hljs-keyword),
  :global(.dark) pre :global(.hljs-selector-tag),
  :global(.dark) pre :global(.hljs-deletion) {
    color: hsl(210 80% 72%);
  }
  :global(.dark) pre :global(.hljs-string),
  :global(.dark) pre :global(.hljs-addition),
  :global(.dark) pre :global(.hljs-attr) {
    color: hsl(140 60% 60%);
  }
  :global(.dark) pre :global(.hljs-comment),
  :global(.dark) pre :global(.hljs-quote) {
    color: hsl(215 20% 50%);
    font-style: italic;
  }
  :global(.dark) pre :global(.hljs-number),
  :global(.dark) pre :global(.hljs-literal),
  :global(.dark) pre :global(.hljs-variable),
  :global(.dark) pre :global(.hljs-template-variable),
  :global(.dark) pre :global(.hljs-built_in),
  :global(.dark) pre :global(.hljs-type) {
    color: hsl(30 80% 65%);
  }
  :global(.dark) pre :global(.hljs-title),
  :global(.dark) pre :global(.hljs-section),
  :global(.dark) pre :global(.hljs-name) {
    color: hsl(280 70% 72%);
  }
</style>
