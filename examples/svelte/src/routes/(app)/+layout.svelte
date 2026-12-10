<script lang="ts">
  // The app's pages (landing, showcase, editors) share the sidebar shell. The
  // docs (`/docs`) live outside this group with their own three-column layout.
  import AppShell from '$lib/components/layout/AppShell.svelte';
</script>

<AppShell>
  <slot />
</AppShell>
