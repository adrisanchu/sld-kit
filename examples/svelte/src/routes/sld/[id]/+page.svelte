<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { base } from '$app/paths';
  import { toast } from 'svelte-sonner';
  import ArrowLeft from 'lucide-svelte/icons/arrow-left';
  import Check from 'lucide-svelte/icons/check';
  import LoaderCircle from 'lucide-svelte/icons/loader-circle';
  import SldEditor from '$lib/components/sld/SldEditor.svelte';
  import CompositeEditor from '$lib/components/sld/composite/CompositeEditor.svelte';
  import { CompositeSerializer, Serializer, type SldDocument, type CompositeDocument } from '@sld-kit/core';
  import { buildDemoById, SLD_DEMOS, SLD_COMPOSITE_DEMOS } from '$lib/sld/demoFixture';
  import { sldLibrary } from '$lib/stores/sldLibrary';

  // Demo tool: editing is always enabled, decoupled from any host app's RBAC.
  const userRole = 'editor';

  const id = $page.params.id ?? '';
  let doc: SldDocument | null = null;
  let compositeDoc: CompositeDocument | null = null;
  let name = '';
  // Editable single-diagram metadata (mirrors doc.meta; committed on blur/change).
  let substation = '';
  let voltage: number | null = null;
  // Informative, non-editable timestamps. createdAt is fixed; updatedAt is
  // refreshed on every mutation (see scheduleSave) since doc mutates in place.
  let createdAt = '';
  let updatedAt = '';
  let saving = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubDoc: (() => void) | undefined;

  onMount(() => {
    // Seed a demo on demand (deep-link / refresh) if it is missing.
    if (!sldLibrary.exists(id)) seedDemo(id);

    if (sldLibrary.kindOf(id) === 'composite') {
      const json = sldLibrary.loadCompositeJson(id);
      if (!json) return notFound();
      try {
        const loaded = CompositeSerializer.fromJSON(json);
        loaded.resolveChildren(sldLibrary.resolver);
        compositeDoc = loaded;
        name = loaded.meta.name;
        createdAt = loaded.meta.createdAt;
        updatedAt = loaded.meta.updatedAt;
        unsubDoc = loaded.subscribe(scheduleSave);
      } catch (err) {
        return loadFailed(err);
      }
      return;
    }

    const json = sldLibrary.loadJson(id);
    if (!json) return notFound();
    let loaded: SldDocument;
    try {
      loaded = Serializer.fromJSON(json);
    } catch (err) {
      return loadFailed(err);
    }
    doc = loaded;
    name = doc.meta.name;
    substation = doc.meta.substation ?? '';
    voltage = doc.meta.voltageKv ?? null;
    createdAt = doc.meta.createdAt;
    updatedAt = doc.meta.updatedAt;
    // Autosave: every document mutation (command or rename) schedules a
    // debounced write back to the localStorage library.
    unsubDoc = doc.subscribe(scheduleSave);
  });

  function notFound() {
    toast.error('Diagram not found');
    goto(`${base}/sld`);
  }

  const isDemo = (demoId: string) =>
    SLD_DEMOS.some((d) => d.id === demoId) || SLD_COMPOSITE_DEMOS.some((d) => d.id === demoId);

  /**
   * (Re)write a demo from its seed. A composite references its child diagrams
   * by id; seed any missing ones too (as the library index does) so
   * resolveChildren finds them and the inter-diagram links render. Without this,
   * deep-linking straight to a composite leaves the children unresolved.
   */
  function seedDemo(demoId: string) {
    const composite = SLD_COMPOSITE_DEMOS.find((d) => d.id === demoId);
    if (composite) {
      SLD_DEMOS.forEach((d) => {
        if (!sldLibrary.exists(d.id)) {
          const child = buildDemoById(d.id);
          if (child) sldLibrary.saveDoc(child);
        }
      });
      sldLibrary.saveComposite(CompositeSerializer.toJSON(composite.build()));
    } else {
      const demo = buildDemoById(demoId);
      if (demo) sldLibrary.saveDoc(demo);
    }
  }

  /**
   * The stored document exists but can't be parsed (e.g. saved by an older,
   * incompatible schema): say why instead of a bare "not found". A seeded demo
   * can be rebuilt from its seed — on explicit request only, since that
   * replaces the stored copy.
   */
  function loadFailed(err: unknown) {
    console.error(`[sld] could not open "${id}":`, err);
    const message = err instanceof Error ? err.message : String(err);
    const rebuildable = isDemo(id);
    toast.error(`Could not open “${name || id}”`, {
      description: rebuildable ? `${message}. Rebuilding replaces the stored copy with the current demo.` : message,
      duration: rebuildable ? 20000 : undefined,
      ...(rebuildable
        ? {
            action: {
              label: 'Rebuild demo',
              onClick: () => {
                seedDemo(id);
                goto(`${base}/sld/${id}`);
              }
            }
          }
        : {})
    });
    goto(`${base}/sld`);
  }

  onDestroy(() => {
    unsubDoc?.();
    clearTimeout(saveTimer);
  });

  function fmtDate(iso: string): string {
    return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '-';
  }

  function scheduleSave() {
    saving = true;
    // Mutations bump meta.updatedAt in place; mirror it so the display reacts.
    updatedAt = (doc ?? compositeDoc)?.meta.updatedAt ?? updatedAt;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (doc) sldLibrary.saveDoc(doc);
      else if (compositeDoc) sldLibrary.saveComposite(CompositeSerializer.toJSON(compositeDoc));
      saving = false;
    }, 500);
  }

  function commitName() {
    const next = name.trim() || 'Untitled';
    name = next;
    // emits → scheduleSave via subscription
    (doc ?? compositeDoc)?.updateMeta({ name: next });
  }

  // Substation / voltage are single-diagram only; commit both on any edit.
  // Empty values clear the field; a non-numeric/blank voltage stays unset.
  function commitMeta() {
    doc?.updateMeta({
      substation: substation.trim() || undefined,
      voltageKv: voltage == null || Number.isNaN(voltage) ? undefined : voltage
    });
  }
</script>

<div class="mx-auto flex h-full max-w-7xl flex-col p-4">
  <div class="flex shrink-0 items-center gap-3 py-1">
    <a
      href="{base}/sld"
      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      title="Back to list"
    >
      <ArrowLeft class="h-4 w-4" />
      <span class="sr-only">Back</span>
    </a>
    {#if doc || compositeDoc}
      <input
        class="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-xl font-bold tracking-tight outline-none hover:border-input focus:border-input lg:text-2xl"
        bind:value={name}
        on:change={commitName}
        on:blur={commitName}
        placeholder="Untitled"
      />
      <span class="flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title="Saved locally">
        {#if saving}
          <LoaderCircle class="h-3.5 w-3.5 animate-spin" /> Saving…
        {:else}
          <Check class="h-3.5 w-3.5" /> Saved
        {/if}
      </span>
    {/if}
  </div>
  {#if doc || compositeDoc}
    <div
      class="flex justify-between flex-wrap items-center gap-x-3 gap-y-2 pt-1 text-sm text-muted-foreground sm:pl-11 lg:shrink-0"
    >
      {#if doc}
        <label class="flex items-center gap-1.5">
          <span>Substation</span>
          <input
            class="w-32 rounded-md border border-input bg-muted/40 px-2 py-1 text-foreground shadow-sm outline-none transition-colors placeholder:text-muted-foreground hover:bg-muted/70 focus:border-ring focus:bg-background focus:ring-1 focus:ring-ring"
            bind:value={substation}
            on:change={commitMeta}
            on:blur={commitMeta}
            placeholder="—"
          />
        </label>
        <label class="flex items-center gap-1.5">
          <span>Voltage</span>
          <span class="relative inline-flex items-center">
            <input
              type="number"
              min="0"
              step="any"
              class="w-24 rounded-md border border-input bg-muted/40 py-1 pl-2 pr-8 text-right text-foreground shadow-sm outline-none transition-colors placeholder:text-muted-foreground hover:bg-muted/70 focus:border-ring focus:bg-background focus:ring-1 focus:ring-ring"
              bind:value={voltage}
              on:change={commitMeta}
              on:blur={commitMeta}
              placeholder="—"
            />
            <span class="pointer-events-none absolute right-2 text-xs text-muted-foreground">kV</span>
          </span>
        </label>
      {/if}
      <div class="flex items-center gap-x-2 whitespace-nowrap text-xs max-sm:w-full sm:ml-auto">
        <span title={createdAt}>Created {fmtDate(createdAt)}</span>
        <span aria-hidden="true" class="text-muted-foreground/40">·</span>
        <span title={updatedAt}>Modified {fmtDate(updatedAt)}</span>
      </div>
    </div>
  {/if}
  <div class="relative mt-2 w-full flex-1 overflow-hidden rounded-lg border bg-background">
    {#if compositeDoc}
      <CompositeEditor doc={compositeDoc} {userRole} />
    {:else if doc}
      <SldEditor {doc} {userRole} />
    {/if}
  </div>
</div>
