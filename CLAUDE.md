# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A pnpm monorepo publishing several `@sld-kit/*` npm packages for **single-line (electrical) diagrams (SLD)**. `@sld-kit/schema` defines the JSON file format (the main product: usable from any language); `@sld-kit/core` is a headless, framework-agnostic engine built on it; framework adapters (Svelte first) wrap core with native views and declare `@sld-kit/core` as a peer dependency. The dependency graph is **linear: schema → core → adapters**.

- `packages/schema` (`@sld-kit/schema`) — the **JSON format**: the document types (`SldDocumentJson`, `CompositeDocumentJson`, `ElementJson`, …) and vocabularies (`DEFAULT_POSITION_TYPES`, `EXTERNAL_ASSET_KINDS`, …), validators (`validateDiagram` / `checkDiagram`, composite twins) with a **rule catalogue** of stable codes (`DIAGRAM_RULES` `D###`, `COMPOSITE_RULES` `C###`), `SldParseError` / `DuplicateIdError`, migrations, generated **JSON Schema** files (`schema/*.schema.json`, draft-07) and a **conformance suite** (`conformance/`, repo only, not published). **Zero runtime deps, ESM-only, Node ≥ 20.**
- `packages/core` (`@sld-kit/core`) — document model, layout, undo/redo commands, JSON (de)serialization (`Serializer` / `CompositeSerializer` bridge schema's JSON and live documents), SVG export. **Its only runtime dep is `@sld-kit/schema`** (no third-party deps), ESM-only, Node ≥ 20. Core **re-exports all of schema** at its root (`export * from '@sld-kit/schema'`, a facade like TanStack's `react-query` over `query-core`), so app code and the adapters import everything from `@sld-kit/core`. Format names are _defined_ only in schema, never in core; `tests/exportsSchema.test.ts` checks every schema export is reachable from core as the identical object. Import `@sld-kit/schema` directly only where the engine isn't wanted (core's own source, validation-only tools, other languages).
- `packages/svelte` (`@sld-kit/svelte`) — Svelte 4 components (headless pan/zoom canvas, element views, event-dispatching editor chrome) over the core.
- `packages/react` (`@sld-kit/react`) — the React 18/19 sibling of the Svelte adapter, ported 1:1 at **full parity** (canvas + element views, editor chrome, composite primitives, flow overlays). Built with tsup (like core), ships a `"use client"` banner.
- `examples/svelte` (`@sld-kit-examples/svelte`) — a SvelteKit + shadcn-svelte demo editor consuming both packages via `workspace:*`. **`private: true`, never published.** It doubles as an integration test (breaks when a package's public API changes) and as onboarding for new users, and it hosts the **docs site** (`/docs`, see below). Fixtures are entirely fictional ("Example" substation) — no real data ever lands here.
- `examples/react` (`@sld-kit-examples/react`) — the React equivalent: Vite SPA + Tailwind v4/shadcn. Same rules (private, fictional fixtures, integration test).

`packages/README.md` is the **adapter index**: the per-component implementation status across frameworks and the Svelte→React porting conventions. Update its parity table whenever a component lands in a new adapter.

## Commands

Run from the repo root (pnpm workspace). Uses `pnpm@10`.

```bash
pnpm install
pnpm check            # typecheck + lint + format:check + test across all packages (do this before pushing)
pnpm run build        # build every package (pnpm -r, in dependency order core → svelte)
pnpm run lint         # eslint . at root
pnpm run format       # prettier --write (whole repo; CI fails on any unformatted file)
pnpm run check:packages # pack every package as `pnpm publish` would and check the manifests (run after build)

# Schema package (the format)
pnpm --filter @sld-kit/schema test            # vitest: codes, conformance suite, JSON Schema (Ajv), drift
pnpm --filter @sld-kit/schema gen:schema      # regenerate schema/*.schema.json after changing a type
pnpm --filter @sld-kit/schema verify:pack     # build + publint + attw

# Core package (has the main test suite)
pnpm --filter @sld-kit/core test              # vitest run
pnpm --filter @sld-kit/core test:watch
pnpm --filter @sld-kit/core build             # tsup → dist
pnpm --filter @sld-kit/core verify:pack       # build + publint + attw (guards the published artifact)
pnpm --filter @sld-kit/core demo > /tmp/x.svg # smoke render of the example fixture

# Run a single core test file / test by name
pnpm --filter @sld-kit/core test layout             # file filter (tests/layout.test.ts)
pnpm --filter @sld-kit/core test -- -t "roundtrip"  # by test name

# React package
pnpm --filter @sld-kit/react build            # tsup → dist
pnpm --filter @sld-kit/react typecheck        # tsc --noEmit
pnpm --filter @sld-kit/react test             # vitest + happy-dom (snapshot.ts)
pnpm --filter @sld-kit/react verify:pack      # build + publint + attw

# Example editors (SPAs over the packages; build core + the adapter first)
pnpm run dev:example                                 # SvelteKit dev server
pnpm run build:example                               # adapter-static SPA + prerendered /docs → examples/svelte/build
pnpm --filter @sld-kit-examples/svelte docs:api      # regenerate the docs' API data (TypeDoc JSON); dev/build run it too
pnpm run dev:example:react                           # Vite dev server (port 5175)
pnpm run build:example:react                         # static SPA → examples/react/dist
```

**Build ordering gotcha:** every package's `dist` is gitignored, and dependents resolve types from it: core resolves `@sld-kit/schema` from `packages/schema/dist`, the adapters resolve core (and, through it, schema) from their `dist`. So **build before running `pnpm run typecheck` or core's tests at the root** (`pnpm run build` goes schema → core → adapters; CI runs it first for this reason). If something can't resolve `@sld-kit/schema` or `@sld-kit/core`, run `pnpm --filter @sld-kit/schema build` (then core). Likewise the React examples' `ssr-smoke.mjs` tests render the **built** `@sld-kit/react` `dist` (and match exact markup, attribute order included): rebuild the adapter before `pnpm check` after changing it.

Note `eslint` and `prettier` only have root-level scripts — run them as `pnpm -w run lint` / `pnpm -w run format` from a subdirectory. The whole repo is Prettier-clean and CI enforces it (`format:check`) for every source type, `.svelte` included (`prettier-plugin-svelte` **3.x**: 4.x requires Svelte 5 and crashes on these Svelte 4 components), so just run `pnpm run format` after editing. The format scripts also read `.git/info/exclude`, so anything kept private through git is never formatted (and never named in a committed file).

## Architecture

User-facing design is on the docs site (`docs/core/`); internals and decisions are in `design/` (`design/README.md` is the index); the core's public contract is in `packages/core/README.md`. Key invariants below.

### The content/layout split (Mermaid model)

The persisted document stores **no pixel coordinates**. Elements live in a matrix of rows × columns; `LayoutEngine.layout(doc)` maps that matrix to pixels via an injectable `SldLayoutConfig` (default `SLD_LAYOUT`). Restyling/rescaling is a config change, not a data migration.

```
JSON ──Serializer──▶ SldDocument ──LayoutEngine──▶ DiagramLayout ─┬─▶ your renderer
                                                                  └─▶ SvgExporter ─▶ SVG string
```

The exporter and the live view **share one `LayoutEngine`**, so what renders on screen equals what exports.

### Commands are the only mutators

`SldDocument`/`CompositeDocument` mutations are low-level and meant to be called **only by `Command` objects** run through a `CommandStack` (classic do/undo). This keeps undo/redo history complete and never desynced. When adding a mutation, add it as a command — don't mutate the document directly outside one. `AddPositionCommand` auto-wires a new bay into its column (and spawns external asset arrows) as one undoable step; `SnapshotCommand` swaps the whole document for compound ops.

Elements reference each other **only by id** (stable UUIDs via `newId()`), never by geometry; ids survive every roundtrip.

### Office-safe SVG export (hard constraint)

`SvgExporter` output must paste into PowerPoint: **presentation attributes only** — no `<style>`, no classes, no CSS variables, no `currentColor`, no `<marker>` (arrowheads are filled `<path>`s), no `<foreignObject>`; explicit pixel `width`/`height` on the root. Preserve these constraints when touching export code. All colors resolve against an injected `SldTheme`; `DEFAULT_THEME` reproduces the historical palette byte-for-byte, so exports with no theme option must stay unchanged.

The adapters have a second export path with the same constraints: the canvases' `exportSvg()` snapshots the **live view** (`snapshot.ts`: every computed style baked into attributes, colours to `#rrggbb`), so the file looks exactly like the screen. Chrome is skipped via `data-sld-chrome` (stays mounted during the export so entry animations don't replay); the canvas renders a clean view (no selection/hover, layout-size texts) for one synchronous render. `snapshot.ts` is byte-identical in both adapters (a React test enforces it, #96). Any new canvas chrome must carry `data-sld-chrome`, and any new visual option must reach the export too. The composite canvas draws into a `data-sld-view` pan group (a pan translates it instead of re-rendering; the snapshot flattens it), and its culling, level of detail and decluttering are off while exporting, so an export is the same at any zoom — keep any new view-dependent shortcut off in the export too.

### The format lives in `@sld-kit/schema`

The JSON format is its own package so other languages (Python first) can adopt it: types, validation, rule codes, JSON Schema, conformance fixtures. Validation is hand-rolled structural checking with **zero deps** (`src/diagram/validate.ts`, `src/composite/validate.ts`) and a migration registry keyed by _from_ version (`registerDiagramMigration`). Single-diagram format is **version 2** (v1 upgrades transparently); composite is **version 2**, on its own timeline. Core's `Serializer` / `CompositeSerializer` are static-only bridges: they validate through schema, then build live documents (and `toJSON` back).

- **Errors.** Bad input throws `SldParseError` with an English, user-presentable message (unchanged; tests and apps match on it) plus a stable `code` (`D###` / `C###`) and a JSON Pointer `path`. Localization is the consumer's job, keyed by `code`. Every `fail()` in a validator must pass a code from the catalogue (`src/rules.ts`; TypeScript rejects an unknown one).
- **Rules.** `DIAGRAM_RULES` / `COMPOSITE_RULES` list every check. `structural: true` = the JSON Schema files also enforce it; `false` = semantic (needs the whole document: unique ids, references, grid bounds). Tests hold the flag honest both ways (Ajv must reject structural breakage and accept semantic-only breakage).
- **JSON Schema** (`schema/diagram.v2.schema.json`, `composite.v2.schema.json`) is **generated** from the types by `scripts/build-schema.ts`: constraints come from JSDoc tags on the types (`@minLength 1`, `@asType integer`, `@minimum`, `@minItems`). After changing a type, run `gen:schema` and commit the result (`schemaDrift.test.ts` fails otherwise). `$id`s point at `https://adrisanchu.github.io/sld-kit/schema/…`.
- **Changing the format:** a new optional field = type + JSDoc + `gen:schema`. A new validation rule = catalogue entry + `fail(code, path, …)` + an invalid fixture in `conformance/` with its manifest entry (a test checks every code has one). Anything else is a version bump + migration.

### Open types & the opaque `data` channel

(Both are part of the format, so they're defined in `@sld-kit/schema`.)

- `PositionType` is `(the DEFAULT_POSITION_TYPES) | (string & {})` — any string is accepted; unknown types use `fallbackPositionType` and auto-name from the type string. (This is why eslint's `no-empty-object-type` is disabled.)
- `SldElement`/`DocumentMeta` carry optional `data?: unknown`: the library roundtrips it (deep-copied via `structuredClone`) but **never reads it** — it must be structured-cloneable (no functions, no `Date`; use ISO strings). Narrow it with `getElementData<T>()`.

### Composite ("diagram of diagrams")

A **sibling** document type to `SldDocument` (own model, layout engine, serializer, exporter) — it does _not_ extend the single-diagram path, so changes there carry zero risk to it. `CompositeDocument` holds `DiagramInstance` children, each a `libraryId` + `Transform2D` (rotate about pivot, then translate). A `DocumentResolver` (`MapResolver` for tests) looks up child JSON by `libraryId`; resolvers returning a composite are treated as unresolvable (no composite-in-composite). Children whose _external_ endpoints share the same connection id are auto-linked with a dashed edge.

### Adapter packages: headless & event-dispatching

Components never open dialogs or persist state — they **dispatch semantic events** (Svelte) / **call semantic callbacks** (React) and accept injectable label maps (English defaults, e.g. `DEFAULT_TOOLBAR_LABELS`) and a `positionTokens` class map. The consuming app owns theming, localization, dialogs, and orchestration. Adapters have **zero runtime deps**: `@sld-kit/core` is a peer (schema comes with it, one shared copy, so `instanceof SldParseError` holds), and so are the icons (`lucide-svelte` / `lucide-react`). They import format names (`PositionType`, `EXTERNAL_ASSET_KINDS`, …) from `@sld-kit/core`, like the apps; never add `@sld-kit/schema` to an adapter. They emit Tailwind/shadcn class names but ship no Tailwind config, so the consumer must scan the built package or the utilities get purged.

`createDocStore` bridges a core document's `subscribe()` into a Svelte `readable` store (re-notifies on same-reference `set` so `$:` blocks re-derive after every mutation).

### React adapter: four things that don't port directly

Documented in full in `packages/README.md`. In short:

1. **`createDocStore` has no React equivalent.** Documents mutate **in place**, so `Object.is` never sees a change. `useSldDocument(doc)` returns a **monotonic version counter**; every `useMemo`/`useCallback` that reads the document must list it (with an `eslint-disable react-hooks/exhaustive-deps`, since the rule can't see why it's needed). `SldCanvas` takes it as a `version` prop.
2. **`CommandStack.subscribe` fires its callback immediately** on subscribe (document `subscribe` does not). `useCommandStack` caches its snapshot object so `useSyncExternalStore` doesn't loop.
3. **Wheel is attached manually** with `{ passive: false }` — React's synthetic `onWheel` can't reliably `preventDefault`, so Ctrl/Cmd+wheel would zoom the page.
4. **`--sld-pos` is a complete CSS color**, not the HSL triplet the Svelte adapter expects (Tailwind v4 vs v3 tokens). Alpha rides on SVG `fill-opacity`/`stroke-opacity`.

Also: `tsup` must **not** use `treeshake` here — it routes the bundle through Rollup, which strips the `"use client"` banner.

## Docs site (`/docs`)

Modelled on the Svelte docs: **plain markdown in `docs/<pkg>/NN-section/NN-page.md`** (repo root, not inside the app), rendered by `examples/svelte` at build time and **prerendered** to static HTML for search engines (`src/routes/docs/+layout.ts`: `ssr`/`prerender` on, unlike the client-only editor routes in the `(app)` group). Numeric prefixes order the nav and are stripped from URLs (`schema/20-validation/20-rules.md` → `/docs/schema/validation/rules/`); every page needs frontmatter `title` and `description` (≤ 160 chars, used for SEO).

- **Markdown extensions** (`src/lib/server/docs/markdown.ts`): `> TYPES: <category>` / `> MODULE: @sld-kit/<pkg>` expand the API reference from TypeDoc JSON; `> RULES: diagram|composite` expands the rule catalogue; `/// file: name` as a code block's first line adds a filename header; `> [!NOTE]` / `[!TIP]` / `[!WARNING]` callouts; `[text](@core#Symbol)` / `(@schema#Symbol)` link to a symbol's reference section; links starting with `/` get the base path. Shiki highlights at build time (no client JS).
- **Reference categories** come from each symbol's source file (`CATEGORY_RULES` in `src/lib/server/docs/api.ts`). A new source file with no rule **fails the build**, and so does an unknown `@core#Symbol` link or a broken internal link (the prerender crawler checks every link), so docs can't silently rot.
- The API data (`src/lib/server/docs/generated/*.json`, gitignored) is regenerated by `docs:api` before every `dev` / `build`; it needs the packages built first.
- Also prerendered: `/schema/{diagram,composite}/v2.json` (the JSON Schema `$id` URLs), `/sitemap.xml`, and a redirect from `/docs/schema/rules/` (linked by schema 0.1.0) to the rules page.
- `vite preview` indexes `build/` when it starts: **restart it after every rebuild**, or new assets 404. Preview on `127.0.0.1` with `BASE_PATH=/sld-kit`.

## Release

`.github/workflows/release.yml` publishes on push to `main`: bump a package's `package.json` `version`, commit, push → that package publishes (each step checks the npm registry first, so it's idempotent; version-less pushes validate but publish nothing). `.github/workflows/ci.yml` runs build → typecheck → lint → format:check → test → `verify:pack` → `check:packages` on PRs; the release workflow runs the same gates before publishing.

**Publish order and `workspace:` ranges.** Internal dependencies use the pnpm workspace protocol (core's `"@sld-kit/schema": "workspace:^"`, the adapters' `@sld-kit/core` dev dep). Only **`pnpm publish`** rewrites it to a real range (`^0.1.0`); `npm publish` ships the literal `workspace:^` and breaks every consumer's install. The release workflow publishes `schema` → `core` → `svelte` / `react` (each package's dependencies reach the registry first), every step with `pnpm publish`. `scripts/check-packages.mjs` (`pnpm run check:packages`, in CI and release) packs each package and fails on a surviving `workspace:` range, on an internal range that excludes the local version (e.g. an adapter still peering on an older core after a core bump), or on any `npm publish` in `release.yml`.

`verify:pack` (publint + attw) exists only on `schema`, `core` and `react` (schema's attw skips its two JSON subpaths: no types to check, and node10 can't resolve `exports` subpaths). **`@sld-kit/svelte` has none by design** — `svelte-package` ships `.svelte` files in `dist/`, so its `index.d.ts` imports `'./SldCanvas.svelte'`, which attw can't resolve (false-positive `Internal resolution error`). svelte is still covered by the `pnpm -r` build/typecheck/lint/test steps. Don't "fix" this by adding the script; see the note in `ci.yml` and `packages/README.md`.
