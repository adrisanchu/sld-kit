---
title: SVG export
description: Export diagrams and composites as standalone SVG that pastes straight into PowerPoint, headless in Node or from the live view.
---

[`SvgExporter`](@core#SvgExporter) turns a diagram into a standalone SVG string, and [`CompositeSvgExporter`](@core#CompositeSvgExporter) does the same for a composite. No DOM is involved, so they run in Node (CLIs, servers, tests) and their output is byte-stable.

```ts
import { Serializer, SvgExporter } from '@sld-kit/core';
import { writeFileSync } from 'node:fs';

const doc = Serializer.fromJSON(JSON.parse(text));
writeFileSync('substation.svg', new SvgExporter().export(doc));
```

## Office-safe by construction

The output pastes into PowerPoint and other Office apps as editable shapes:

- presentation attributes only: no `<style>`, classes, CSS variables or `currentColor`;
- arrowheads are filled paths, never `<marker>`;
- no `<foreignObject>`;
- explicit pixel `width` and `height` on the root.

Colours come from the [theme](/docs/core/guides/layout-and-theming/). With no theme option the output is byte-for-byte the same across releases.

## Headless or what you see

The exporters share the [`LayoutEngine`](@core#LayoutEngine) with the live view, so the geometry matches the screen exactly. Colours match only as far as the theme and `resolveElementFormat` encode them, since CSS can't reach a headless exporter.

To export exactly what a canvas shows, CSS colours and fonts included, use the Svelte or React canvas's `exportSvg`: it snapshots the live view with every computed style baked into attributes, under the same Office-safe rules. That path needs a browser.
