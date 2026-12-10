# Examples

Apps that consume the packages through `workspace:*`. **All `private: true`, never published.** They double as integration tests (they break when a public API changes) and as onboarding.

| Folder      | What                                                                                                                  | Run                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `svelte`    | SvelteKit site: landing, API showcase, editors, power flow, and the **docs site** (`/docs`); deployed to GitHub Pages | `pnpm run dev:example` / `build:example` |
| `react`     | Vite SPA + Tailwind v4 / shadcn, the React editor                                                                     | `pnpm run dev:example:react` (port 5175) |
| `react-box` | The grid-level box view at scale; merged into the Pages deploy under `/box/`                                          | `pnpm run dev:example:react-box`         |
| `node`      | Copy-paste quickstart: build a diagram, export an SVG                                                                 | `pnpm run start:node`                    |

- **Fictional data only.** Fixtures are the invented "Example" (and South/West) substations. No real grid data ever lands in an example.
- **Smoke tests render the built adapter.** `react` and `react-box` run `ssr-smoke.mjs` against `@sld-kit/react`'s `dist`, matching exact markup: rebuild the adapter first.
- **Test in a clean origin.** Run previews and browser checks on `127.0.0.1`, never `localhost`, so you never touch a `localhost` origin's saved libraries.
- Build the packages first (`pnpm run build`): the examples resolve them from their `dist`.
