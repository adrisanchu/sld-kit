<script lang="ts">
  // The copy-to-clipboard icon of a pane header (and the untitled code block).
  import { toast } from 'svelte-sonner';
  import Copy from 'lucide-svelte/icons/copy';
  import Check from 'lucide-svelte/icons/check';

  export let text = '';
  export let label = 'Copy to clipboard';

  let copied = false;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 1500);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }
</script>

<button
  type="button"
  on:click={copy}
  disabled={!text}
  class="rounded p-1.5 transition-colors disabled:opacity-40 {copied
    ? 'text-green-500'
    : 'text-muted-foreground hover:text-foreground'}"
  title={label}
  aria-label={label}
>
  {#if copied}
    <Check class="h-4 w-4" />
  {:else}
    <Copy class="h-4 w-4" />
  {/if}
</button>
