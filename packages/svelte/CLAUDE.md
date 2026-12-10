# @sld-kit/svelte — the Svelte 4 adapter

Svelte 4 components (pan/zoom canvas, element views, event-dispatching editor chrome) over `@sld-kit/core`. **Svelte 4 syntax** (`export let`, `$:`, stores): no runes. Follow the adapter contract and keep the parity table current in `packages/README.md` (read it before changing a component).

```bash
pnpm --filter @sld-kit/svelte build       # svelte-package → dist
pnpm --filter @sld-kit/svelte typecheck   # svelte-check
```

- **Events, not callbacks.** Components `dispatch` semantic events; the React twin calls callbacks with the same names.
- **`createDocStore`** bridges a core document's `subscribe()` into a `readable` store and re-notifies on same-reference `set`, so `$:` blocks re-derive after every in-place mutation.
- **No `verify:pack` by design.** `svelte-package` ships `.svelte` files in `dist/`, so `index.d.ts` imports `'./SldCanvas.svelte'`, which attw can't resolve (false-positive "Internal resolution error"). The `pnpm -r` build/typecheck/lint/test steps still cover the package. Don't add the script.
- **`snapshot.ts` must stay byte-identical** to `packages/react/src/snapshot.ts` (a React test compares them).
- Formatting uses `prettier-plugin-svelte` **3.x**: 4.x requires Svelte 5 and crashes on these components.
