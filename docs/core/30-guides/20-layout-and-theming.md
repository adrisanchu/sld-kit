---
title: Layout and theming
description: Tune how @sld-kit/core lays out a diagram, colour it with a theme, and style elements by your own data with one resolver.
---

## Layout config

[`LayoutEngine`](@core#LayoutEngine) takes an [`SldLayoutConfig`](@core#SldLayoutConfig): spacing, cell and box sizes, margins, fonts. [`SLD_LAYOUT`](@core#SLD_LAYOUT) is the default; spread it to change what you need:

```ts
import { LayoutEngine, SLD_LAYOUT } from '@sld-kit/core';

const layout = new LayoutEngine({ ...SLD_LAYOUT, cellWidth: 160, busBarLabelAnchor: 'center-left' }).layout(doc);
```

The document never changes: the same file renders at any scale. A `busBarLabel` option overrides each bar's text (for example a bus number from its `data`), resolved in the layout so the view and the export agree.

## Theme

All export colours come from an injected [`SldTheme`](@core#SldTheme). Pass a partial theme: it is deep-merged over [`DEFAULT_THEME`](@core#DEFAULT_THEME).

```ts
import { SvgExporter } from '@sld-kit/core';

const svg = new SvgExporter().export(doc, {
  theme: {
    positionTypes: { line: { fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e' } },
    structure: { busbar: '#111827' }
  }
});
```

Live-view theming (dark mode, CSS custom properties) belongs to your app and the adapters, not here.

## Styling by your own data

A theme can carry one property-agnostic styling hook, `resolveElementFormat(el)`. Core never reads `data`: **you** inspect whatever you like and return an [`ElementFormat`](@core#ElementFormat), layered over the per-type colours. Every field is an Office-safe presentation attribute:

- `strokeWidth`, `dashArray`;
- `fill` and `fillOpacity` for positions and bus bars;
- `stroke` for connections and lines, or a box's border;
- `text` for a label's colour.

```ts
import { getElementData, SvgExporter } from '@sld-kit/core';

// Your policy: dash and ghost anything your app considers "future".
const byFuture = (el) =>
  getElementData<{ future?: boolean }>(el)?.future ? { dashArray: '6 3', fillOpacity: 0.45 } : undefined;

const svg = new SvgExporter().export(doc, { theme: { resolveElementFormat: byFuture } });
```

Feed the **same** resolver to the adapters' canvases (their `formatResolver` prop) and one rule styles both the screen and the export. Without a resolver, output is unchanged. [`resolveFormat`](@core#resolveFormat) is the shared rule both use: your resolver wins, otherwise the open-switch looks apply.
