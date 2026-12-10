# @sld-kit/react — the React 18/19 adapter

The React twin of `@sld-kit/svelte`, ported 1:1 at **full parity**: canvas and element views, editor chrome, composite primitives, flow overlays. Follow the adapter contract, the porting conventions and the parity table in `packages/README.md` (read it before changing a component; update the table when a component lands).

```bash
pnpm --filter @sld-kit/react build         # tsup → dist
pnpm --filter @sld-kit/react typecheck     # tsc --noEmit
pnpm --filter @sld-kit/react test          # vitest + happy-dom
pnpm --filter @sld-kit/react verify:pack   # build + publint + attw
```

## Four things that don't port directly from Svelte

1. **No `createDocStore`.** Documents mutate in place, so `Object.is` never sees a change. `useSldDocument(doc)` returns a **monotonic version counter**; every `useMemo` / `useCallback` that reads the document must list it (with an `eslint-disable react-hooks/exhaustive-deps`, since the rule can't see why). `SldCanvas` takes it as a `version` prop.
2. **`CommandStack.subscribe` fires immediately** on subscribe (a document's `subscribe` doesn't). `useCommandStack` caches its snapshot object so `useSyncExternalStore` doesn't loop.
3. **Wheel is attached manually** with `{ passive: false }`: React's `onWheel` can't reliably `preventDefault`, so Ctrl/Cmd+wheel would zoom the page.
4. **`--sld-pos` is a complete CSS colour** (Tailwind v4), not the HSL triplet the Svelte adapter expects; alpha rides on SVG `fill-opacity` / `stroke-opacity`.

## Build

- tsup must **not** use `treeshake`: it routes the bundle through Rollup, which strips the `"use client"` banner.
- `examples/react` and `examples/react-box` smoke-test the **built** `dist` with exact markup (attribute order included): rebuild this package before `pnpm check` after changing it.
- `snapshot.ts` is byte-identical to the Svelte adapter's; a test here enforces it.
