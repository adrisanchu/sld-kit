# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. It holds only what applies everywhere; each area below has its own `CLAUDE.md` with its rules and commands, loaded when you work there.

## What this is

A pnpm monorepo publishing `@sld-kit/*` npm packages for **single-line (electrical) diagrams (SLD)**: an open JSON file format, a headless TypeScript engine over it, and Svelte / React adapters. The dependency graph is **linear: schema → core → adapters** (and `cim` and `psse`, siblings of the adapters), and core re-exports the whole format, so apps import everything from `@sld-kit/core`.

| Folder                              | What                                                                                                                | Notes                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `packages/schema`                   | `@sld-kit/schema`: the JSON format (types, validation with rule codes, JSON Schema, conformance suite). Zero deps.  | `packages/schema/CLAUDE.md`                                               |
| `packages/core`                     | `@sld-kit/core`: model, layout, commands, composites, SVG export. Depends only on schema.                           | `packages/core/CLAUDE.md`                                                 |
| `packages/cim`                      | `@sld-kit/cim`: CIM (IEC 61970 / 61968) export to a CIM graph and CGMES RDF/XML. Peer on core only.                 | `packages/cim/CLAUDE.md`, `design/adr/0004-cim-package.md`                |
| `packages/psse`                     | `@sld-kit/psse`: opens PSS/E cases as diagrams (`.raw`, `.rawx`) and a grid. Peer on core only.                     | `packages/psse/CLAUDE.md`, `design/adr/0008-psse-package.md`              |
| `packages/svelte`, `packages/react` | The adapters, at full parity. Peer on core only.                                                                    | their `CLAUDE.md` + `packages/README.md` (adapter contract, parity table) |
| `extensions/vscode`                 | The VS Code extension: diagnostics, autocomplete and a live SVG preview. Private, shipped as a `.vsix`, not on npm. | `extensions/vscode/CLAUDE.md`                                             |
| `examples/`                         | Private apps: the site + docs (`svelte`), the React editor, the box view, a Node quickstart.                        | `examples/CLAUDE.md`, `examples/svelte/CLAUDE.md`                         |
| `docs/`                             | The website content (markdown), published at `/sld-kit/docs/`.                                                      | `docs/CLAUDE.md`                                                          |
| `design/`                           | Maintainer docs: ADRs and internals. Not published.                                                                 | `design/README.md`                                                        |
| `scripts/`                          | Repo tooling (`check-packages.mjs`).                                                                                |                                                                           |

**One fact, one home:** how to use something → `docs/` (website); why or how it works inside → `design/`, updated in the same PR as the code; plans and ideas → outside the repo. Link between them instead of copying.

## Commands

Run from the repo root (pnpm@10). Per-package commands are in each area's `CLAUDE.md`.

```bash
pnpm install
pnpm check                # typecheck + lint + format:check + test, every package (before pushing)
pnpm run build            # every package and example, in dependency order (schema → core → adapters → examples)
pnpm run format           # prettier --write, whole repo
pnpm run check:packages   # pack every package as `pnpm publish` would and check the manifests (after build)
```

- **Build before typecheck or tests.** Every `dist/` is gitignored and dependents resolve types from it (core from schema's, adapters from core's, examples from the adapters'). If `@sld-kit/schema` or `@sld-kit/core` can't be resolved, build it.
- **Formatting is enforced.** The whole repo is Prettier-clean and CI fails otherwise; just run `pnpm run format` after editing. `eslint` and `prettier` only have root scripts (`pnpm -w run lint` / `format` from a subfolder). The format scripts also read `.git/info/exclude`, so anything kept private through git is never formatted (and never named in a committed file).

## Release

`.github/workflows/release.yml` publishes on push to `main`: bump a package's `version`, commit, push, and that package publishes (each step checks the registry first, so it's idempotent). `ci.yml` runs build → typecheck → lint → format:check → test → `verify:pack` → `check:packages` on PRs; the release runs the same gates first.

- **Order and protocol.** Internal dependencies use `workspace:^`, which only **`pnpm publish`** rewrites into a real range (`npm publish` ships it literally and breaks installs). Release publishes `schema` → `core` → `cim` / `psse` / `svelte` / `react`, every step with `pnpm publish`.
- **`check:packages`** (`scripts/check-packages.mjs`) packs each package and fails on a surviving `workspace:` range, an internal range that excludes the local version (e.g. an adapter peering on an older core after a core bump), or any `npm publish` in `release.yml`.
- **The VS Code extension** is not on npm: bumping `extensions/vscode`'s `version` makes the `vscode` job (after the npm one) publish a GitHub Release `vscode-v<version>` with `sld-kit-vscode.vsix` attached (see `extensions/vscode/CLAUDE.md`).
- **`verify:pack`** (publint + attw) exists on `schema`, `core`, `cim`, `psse` and `react`, not on `svelte` by design (see `packages/svelte/CLAUDE.md`).
