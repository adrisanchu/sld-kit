---
title: Architecture
description: The ideas @sld-kit/core is built on - the content/layout split, commands as the only mutators, and two ways to an Office-safe SVG.
---

## Content, not coordinates

The persisted document stores **no pixel coordinates**. Elements live in a matrix of rows and columns, and [`LayoutEngine.layout(doc)`](@core#LayoutEngine) maps that matrix to pixels using an [`SldLayoutConfig`](@core#SldLayoutConfig): spacing, box sizes, margins. This is the Mermaid model: content is decoupled from presentation, so restyling or rescaling a diagram is a config change, not a data migration.

Elements reference each other **only by id**, never by geometry. Ids are stable (UUIDs from [`newId`](@core#newId)) and survive every save and load, which is what makes attaching your own data to elements reliable.

## Commands are the only mutators

[`SldDocument`](@core#SldDocument) and [`CompositeDocument`](@core#CompositeDocument) expose low-level mutation methods, but they are meant to be called **only by commands**. Every edit is a [`Command`](@core#Command) with `do` and `undo`, run through a [`CommandStack`](@core#CommandStack), so undo/redo history is always complete and never out of sync. See [Commands](/docs/core/core-concepts/commands/).

Documents expose `subscribe()`, a minimal store contract any framework can bridge to its own reactivity.

## Layout

[`LayoutEngine`](@core#LayoutEngine) returns a [`DiagramLayout`](@core#DiagramLayout): a geometry per element plus the overall size and helpers (`cellRect`, `cellAt`, `rowBoundaryY`). All connection routing (stems, orthogonal jogs, taps for double-bus-bar bays, external arrows and their lanes) happens here, so every renderer draws the same picture.

## Two ways to an SVG

Both paths produce SVG that pastes into PowerPoint: presentation attributes only, arrowheads as filled paths (never `<marker>`), no `<style>`, classes, CSS variables, `currentColor` or `<foreignObject>`, and explicit pixel `width` / `height`.

- **Headless:** [`SvgExporter`](@core#SvgExporter) and [`CompositeSvgExporter`](@core#CompositeSvgExporter) render a layout straight to a string with colours from an injected [`SldTheme`](@core#SldTheme). No DOM: they run in Node, and their output is byte-stable.
- **What you see:** the Svelte and React canvases' `exportSvg` snapshots the live view, every computed style baked into attributes, so the file looks exactly like the screen. Browser only.

## Theme

All export colours resolve against an injected [`SldTheme`](@core#SldTheme): colours per position type, a fallback for unknown types, and structure colours for bars, stems and labels. [`DEFAULT_THEME`](@core#DEFAULT_THEME) is a sensible light palette, and [`resolveTheme`](@core#resolveTheme) deep-merges a partial theme over it. See [Layout and theming](/docs/core/guides/layout-and-theming/).
