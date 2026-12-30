---
title: Introduction
description: '@sld-kit/core is the headless TypeScript engine for single-line diagrams: model, commands, layout, composites and Office-safe SVG export.'
llms: small
---

`@sld-kit/core` is a headless, framework-agnostic engine for **single-line (electrical) diagrams**. It owns the document model, the grid layout, undoable commands, JSON serialization, composites and SVG export, and nothing else: no colours baked into geometry, no UI strings, no framework imports. You bring the renderer and the theme.

```bash
npm install @sld-kit/core
```

It is pure TypeScript, ships as ESM with bundled types, and runs anywhere from Node ≥ 20 to the browser. Its only dependency is [`@sld-kit/schema`](/docs/schema/), the file format, which it **re-exports in full**: import everything, format names included, from `@sld-kit/core`.

## How the pieces fit

```text
JSON ──Serializer──▶ SldDocument ──LayoutEngine──▶ DiagramLayout ─┬─▶ your renderer
                         ▲                                        └─▶ SvgExporter ─▶ SVG string
                    Commands (undo/redo)
```

- A document stores **no pixel coordinates**: elements sit on a grid of rows × columns. The [`LayoutEngine`](@core#LayoutEngine) maps the grid to pixels with an injectable config, so restyling is a config change, not a data migration.
- **Commands are the only mutators.** Every edit is a [`Command`](@core#Command) on a [`CommandStack`](@core#CommandStack), so undo/redo history is always complete.
- The live view and the [`SvgExporter`](@core#SvgExporter) share one layout engine, so what renders on screen equals what exports.

The [Svelte](https://www.npmjs.com/package/@sld-kit/svelte) and [React](https://www.npmjs.com/package/@sld-kit/react) adapters draw core's layouts as interactive canvases and editor chrome, and [`@sld-kit/cim`](/docs/cim/) exports diagrams as CIM (CGMES) for grid-model tools. [`@sld-kit/psse`](/docs/psse/) opens PSS/E cases as diagrams.

## Next steps

- [Quickstart](/docs/core/getting-started/quickstart/): build, edit, save and export a diagram in a dozen lines.
- [Architecture](/docs/core/core-concepts/architecture/): the ideas the rest builds on.
