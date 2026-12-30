# The site (`@sld-kit-examples/svelte`)

SvelteKit 2 + Svelte 4 + Tailwind v3 / shadcn-svelte, built with `adapter-static` and deployed to GitHub Pages at `/sld-kit/` (`.github/workflows/deploy-pages.yml`, `BASE_PATH=/sld-kit`).

Two kinds of route, on purpose:

- **`src/routes/(app)/`** — landing, showcase, editors, power flow: a **client-only SPA** inside the app shell (root `+layout.ts`: `ssr = false`, `prerender = false`; the build's `404.html` is the SPA fallback). The editors keep their library in `localStorage`.
- **`src/routes/docs/`**, plus `schema/*/v2.json`, `sitemap.xml` and the `llms*.txt` files — **prerendered** static HTML with SSR (`docs/+layout.ts`), so search engines index it. The docs have their own layout (no app shell).

## The docs pipeline

Content is plain markdown in the repo's `docs/` (see `docs/CLAUDE.md` for writing it). At build time:

- `scripts/docs-api.mjs` (`docs:api`, run by `dev` and `build`) writes TypeDoc JSON for every documented package (`src/lib/docs/packages.ts`; cim and psse with all their entry points) to `src/lib/server/docs/generated/` (gitignored; needs the packages built).
- `src/lib/server/docs/content.ts` reads `docs/<pkg>/NN-section/NN-page.md` into the nav tree; `api.ts` turns TypeDoc JSON into reference markdown, one category per source file (`CATEGORY_RULES`: a new source file with no rule **fails the build**); `markdown.ts` renders with `marked` + Shiki and expands the placeholders.
- The prerender crawler follows every link: a broken internal link or an unknown `@core#Symbol` fails the build. `/box/` (the React build merged at deploy) is the one ignored 404.
- `/docs/schema/rules/` redirects to the rules page (schema 0.1.0's JSON Schema links there).
- **For agents** (`llms.ts`, llmstxt.org modelled on svelte.dev): every page also prerenders as `/docs/<pkg>/<path>.md` (the `[...path=md]` endpoint), plus `/llms.txt` (index), `/llms-small.txt` (pages with `llms: small`), `/llms-full.txt` and `/docs/<pkg>/llms-full.txt`. Same source, expanded in `md` mode (no HTML) with absolute links to the `.md` copies. They stay out of `sitemap.xml`.

Design: "schematic editorial" (Newsreader / IBM Plex via `@fontsource`, bus-bar rules, hatched gutters, one copper accent), all in `src/lib/docs/docs.css` on top of the site's light/dark tokens.

## Checking a change

```bash
BASE_PATH=/sld-kit pnpm run build:example          # from the repo root; prerenders and link-checks /docs
cd examples/svelte && BASE_PATH=/sld-kit npx vite preview --host 127.0.0.1 --port 4317
```

`vite preview` indexes `build/` when it starts: **restart it after every rebuild**, or new assets 404. It also needs `BASE_PATH`, or every `/sld-kit/…` URL serves the fallback.
