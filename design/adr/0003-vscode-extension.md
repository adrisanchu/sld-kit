# ADR 0003 — The VS Code extension bundles the packages and renders in the host

- **Status:** accepted (2026-12-11)
- **Context:** with `@sld-kit/schema` split from core, an editor integration
  needs only the format package (validation) and core (SVG export), both pure
  ES2022 with no DOM.

## Context

People hand-write and review SLD files as JSON. They want two things an editor
can give them: errors while they type, and a picture of what they wrote.
VS Code offers both through its extension API: diagnostics for errors, and
webviews (isolated iframes) for custom views. The questions were where each
piece runs, how the extension depends on the packages, and how it avoids
reporting a problem twice.

## Decision

1. **A private workspace member, `extensions/vscode`, not an npm package.** It
   is shipped as a `.vsix` file, never through `pnpm publish`, so it is left out
   of `check-packages.mjs` and of the npm release steps.
2. **Bundle, don't depend.** esbuild bundles core, schema and `jsonc-parser`
   into one CommonJS file for the extension host, and the package is built with
   `vsce package --no-dependencies`. Core and schema are ESM-only, and vsce's
   npm-based dependency walk doesn't understand pnpm's `workspace:` ranges;
   bundling sidesteps both problems.
3. **Render in the extension host; the webview only displays.**
   `SvgExporter` / `CompositeSvgExporter` already return standalone SVG
   strings without a DOM. The host renders and posts the string, and the
   webview script handles nothing but pan, zoom and buttons. The preview is
   therefore the export, byte for byte, and the webview stays small and
   loads no SLD code.
4. **Two layers of diagnostics, each problem once.** Structural rules come from
   the JSON Schema files: through `jsonValidation` for `*.sld.json` /
   `*.composite.json`, or through VS Code's own `$schema` support. The
   extension runs `checkDiagram` / `checkComposite` and drops the rules marked
   `structural` whenever a schema is applied, keeping every rule only for files
   it recognised by content alone. A JSON Pointer maps to a source range
   through `jsonc-parser`'s syntax tree.
5. **Composite children resolve through core's `DocumentResolver`.** The
   bundle layout (`diagrams/` next to the composite) comes first, then a
   workspace index keyed by `meta.id`. The index is built lazily, on the first
   composite, and kept current by a file watcher and by unsaved editor changes.
   Files are read with `workspace.fs` (no `node:fs`), so a later web-extension
   build needs no rewrite.

## Consequences

- No new public API: the extension uses only exported functions, so it doubles
  as an integration test of the packages' public surface.
- Rendering runs on every edit (debounced). That is fine for hand-sized files.
  A very large composite would want the layout off the main extension-host
  thread.
- Files recognised by content alone get the rules but no autocomplete, until
  the "Add `$schema`" quick fix names their schema.
- The rules link to `/docs/schema/validation/rules/#<code>`, so those anchors
  are now a public contract of the docs site.

## Distribution (2026-12-15)

Until the extension is on the Marketplace and Open VSX (#134), each version is a
GitHub Release, `vscode-v<version>`, created by the `vscode` job of
`release.yml` when the extension's `version` changes. The asset is always named
`sld-kit-vscode.vsix` and the release is marked latest, so
`releases/latest/download/sld-kit-vscode.vsix` is a permanent link to the
newest build; the landing page and the install docs use it. That link relies on
extension releases being the repository's only GitHub Releases: if the npm
packages ever get releases too, the link has to move (for example to a
`vscode-latest` release that the job updates).
