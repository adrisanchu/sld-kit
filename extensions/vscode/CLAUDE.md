# extensions/vscode — the VS Code extension

Diagnostics, autocomplete and a live SVG preview for SLD files. **Private, never published to npm**: it ships as a `.vsix` (`vsce`). User docs: `docs/schema/10-getting-started/50-vs-code-extension.md`; why it is built this way: `design/adr/0003-vscode-extension.md`.

```bash
pnpm --filter sld-kit-vscode build      # esbuild → dist/extension.cjs (+ dist/schemas/, copied from @sld-kit/schema)
pnpm --filter sld-kit-vscode test       # vitest, on the modules that don't import `vscode`
pnpm --filter sld-kit-vscode package    # build + vsce → sld-kit-vscode-<version>.vsix (gitignored)
```

**Release:** bump `version` in `package.json` and push `main`. The `vscode` job in `.github/workflows/release.yml` creates the GitHub Release `vscode-v<version>` with the package attached as `sld-kit-vscode.vsix` (a fixed name, so `releases/latest/download/sld-kit-vscode.vsix`, linked from the landing page and the docs, always serves the newest build). CI packages it on every PR, so a broken `.vsix` fails there first.

To debug, open this folder in VS Code and press F5: it builds, then opens an Extension Development Host on `packages/schema/conformance`. It resolves core and schema from their `dist`, so build them first.

## Layout

- **Pure modules (unit-tested, no `vscode` import):** `detect.ts` (is this file SLD, and how do we know), `json.ts` (parse, JSON Pointer → range, the `$schema` edit), `diagnostics.ts` (rule checks → problems), `render.ts` (JSON → SVG via core).
- **VS Code glue:** `extension.ts` (wiring, commands, context key `sldKit.isSldFile`), `document.ts` (one parse per document version), `validation.ts` (diagnostics + "Add $schema" quick fix), `library.ts` (composite children: `diagrams/` folder, then a workspace index by `meta.id`), `preview.ts` (the webview panel).
- **Webview:** `media/preview.{js,css}`. Plain browser JS that only displays the SVG the host posts (pan, zoom, buttons). Strict CSP, nonce scripts.

## Rules

- **Bundle, don't depend.** Core, schema and `jsonc-parser` are devDependencies bundled into `dist/extension.cjs`; `vsce package --no-dependencies` ships only `dist/`, `media/` and the manifest (`.vscodeignore`).
- **Each problem once.** When a JSON Schema is applied (`$schema` or file name), `diagnostics.ts` drops `structural` rules; it reports every rule only for files recognised by content alone.
- **The preview is the export.** Render with the default `SvgExporter` / `CompositeSvgExporter`, never a preview-only styling path.
- **No `node:fs` in `src/`.** Read files through `workspace.fs` / open documents (`readText`), so a web-extension build stays possible.
- Keep `vscode` out of the pure modules, so they stay testable with vitest.
