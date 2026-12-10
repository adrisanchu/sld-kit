<script lang="ts">
  // Docs sidebar: the package switcher, then the current package's sections
  // and pages. Shared by the desktop column and the mobile drawer.
  import { base } from '$app/paths';
  import type { NavSection } from '../../routes/docs/+layout.server';

  export let nav: Record<'schema' | 'core', NavSection[]>;
  export let pkg: 'schema' | 'core';
  /** Current page path below `/docs/<pkg>/` (no slashes around it), or '' on the landing. */
  export let current = '';
  export let onNavigate: (() => void) | undefined = undefined;

  const PKGS = [
    { id: 'schema', label: 'schema' },
    { id: 'core', label: 'core' }
  ] as const;
</script>

<nav aria-label="Documentation" class="flex flex-col gap-7">
  <div>
    <p class="docs-nav-section mb-2">Package · @sld-kit/</p>
    <div class="docs-pkg-switch" role="tablist" aria-label="Package">
      {#each PKGS as p (p.id)}
        <a
          href="{base}/docs/{p.id}/"
          role="tab"
          aria-selected={p.id === pkg}
          aria-current={p.id === pkg ? 'true' : undefined}
          on:click={onNavigate}>{p.label}</a
        >
      {/each}
    </div>
  </div>

  {#each nav[pkg] as section (section.title)}
    <div>
      <p class="docs-nav-section mb-2.5">{section.title}</p>
      <ul class="docs-nav-list">
        {#each section.pages as p (p.path)}
          <li>
            <a
              href="{base}/docs/{pkg}/{p.path}/"
              aria-current={p.path === current ? 'page' : undefined}
              on:click={onNavigate}>{p.title}</a
            >
          </li>
        {/each}
      </ul>
    </div>
  {/each}
</nav>
