# ADR 0001 — Property model & CIM (IEC 61968) interchange

- **Status:** Accepted
- **Date:** 2026-07-30
- **Scope:** `@sld-kit/core` data model, `@sld-kit/svelte` styling hooks, and a future `@sld-kit/cim` adapter package.

> **Status update (2026-11-26).** The record below is kept as written on
> 2026-07-30; this note says where it landed.
>
> - **D1 — done, in a more general shape.** The single styling seam is
>   `SldTheme.resolveElementFormat(el) => ElementFormat` (fill, fill opacity,
>   stroke, stroke width, dash) for every element kind, not
>   `resolvePositionColors`. Both adapters take the same function as a
>   `formatResolver` prop (not `styleResolver`), so screen and export share one
>   rule. Composite boxes have their own `boxFill` export option.
> - **D2 — done.** The `sld` / `cim` namespaces are documented in
>   `packages/core/README.md` ("Reserved `data` namespaces"); `voltageKv` is
>   still a doc-level field on `DocumentMeta`. Two later decisions made a field
>   first-class on purpose: switching state (`Position.state`,
>   [ADR 0002](./0002-switch-state.md)) and geographic placement
>   (`DocumentMeta.location`, #107).
> - **D3 — superseded by [ADR 0004](./0004-cim-package.md) (2026-12-12).** The
>   separate `@sld-kit/cim` package stands, but it is export-first, expands
>   bays through templates instead of `subElements`, and writes CGMES RDF/XML
>   first. Tracked in #117.
>
> File paths and line-level details below describe the code as of July 2026.

## Context

The core library has grown, and two element/document properties — `type` and
`voltageKv` — sit awkwardly between "data the engine needs" and "domain data the
consumer owns." At the same time, early adopters have asked for direct import
and export against **CIM for Assets (IEC 61968)**. Both pressures raise the same
underlying question: **which properties should be first-class, and which should
live in an open bag?**

The guiding mental model is Leaflet / GeoJSON: **geometry is first-class,
everything domain-semantic lives in an open `properties` bag, and styling is a
user-supplied function over that bag** — the same separation of concerns as CSS
from HTML. Two forces make deciding this now worthwhile: consumers want the
library to stay style-agnostic so they fully own theming, and CIM interchange
needs a stable place to put a large, evolving set of domain attributes.

Findings that anchor the decision (from a survey of the current code):

- **The layout/render hot path is already property-agnostic.** `LayoutEngine`
  (`packages/core/src/layout/LayoutEngine.ts`) reads only `row` / `col` /
  `colSpan` plus connectivity (endpoints by id). It never reads `type` or
  `voltageKv`. So **drawing performance is not a factor** in the
  first-class-vs-`data` choice — the only cost of `data` is a `structuredClone`
  at serialize time (`packages/core/src/elements/Element.ts`), never at render
  time. The real decision axes are **ease of use, shareability, and API
  stability**.
- **`voltageKv` is dead weight in the engine.** Nothing in core or svelte reads
  it; it is doc-level metadata on `DocumentMeta` (`packages/core/src/types.ts`)
  preserved only through roundtrip.
- **`position.type` is the only domain property the engine uses**, and only for
  three things: color (`positionColors(theme, pos.type)` in
  `packages/core/src/theme.ts` and `packages/core/src/export/SvgExporter.ts`;
  `tokens[pos.type]` in
  `packages/svelte/src/lib/elements/PositionView.svelte`), auto-naming
  (`POSITION_LABEL_PREFIX` in `packages/core/src/naming.ts`), and external-asset
  generation (`EXTERNAL_POSITION_TYPES` in `packages/core/src/wiring.ts`).
- **CIM aligns structurally with the existing design.** `IdentifiedObject.mRID`
  is a UUID → maps onto `newId()` ids; CIM separates equipment / geometry /
  attributes into **profiles joined by mRID**, mirroring our content/layout
  split. But CIM voltage is a referenced `BaseVoltage` object (not a scalar),
  CIM's DiagramLayout profile stores **explicit coordinates** where we store a
  **matrix**, and CIM serializes as verbose **RDF/XML** — which collides with
  core's zero-runtime-deps rule.
- **An adapter precedent already exists:** `DocumentResolver` / `MapResolver`
  (`packages/core/src/composite/DocumentResolver.ts`) and `SvgExporter` as an
  output adapter. CIM interchange should follow the same shape — a separate unit
  that converts to and from `SldDocumentJson`.

## Decision

### D1 — Keep `type` first-class; make styling property-agnostic via a resolver

`type` stays a first-class field on `Position`. It is the **functional role**
discriminator the engine genuinely needs (naming + external wiring), analogous
to a GeoJSON geometry `type` — load-bearing and cheap. What changes is that
**styling stops depending on `type` being first-class**: we introduce an
optional, property-agnostic **style resolver** (the Leaflet `style(feature)`
function). Consumers can then color by voltage, by CIM class, or by anything in
`data`, without touching layout or export internals. Default behavior stays
**byte-for-byte identical** to today, honoring the `DEFAULT_THEME` and
office-safe-SVG invariants.

- **Core:** extend `SldTheme` with an optional
  `resolvePositionColors?: (pos: Position) => PositionTypeColors`. In
  `SvgExporter`, the direct `positionColors(theme, pos.type)` call becomes
  `theme.resolvePositionColors?.(pos) ?? positionColors(theme, pos.type)`.
  Absent a resolver, output is unchanged — guarded by the existing
  `packages/core/tests/export.test.ts` snapshots.
- **Svelte:** `PositionView.svelte` already accepts a `colorClass` override.
  Formalize a `styleResolver?: (pos) => string | null` prop threaded from
  `SldCanvas`, defaulting to `tokens[pos.type]`. This makes the currently-latent
  `colorMode: 'by-type' | 'by-voltage'` toggle in `SldToolbar.svelte` /
  `CompositeToolbar.svelte` implementable by supplying a resolver, instead of
  every consumer re-inventing it.

### D2 — `data` is the home for growing domain attributes, with a namespacing convention

Rather than promoting more fields to first-class, new domain attributes
(ratings, ownership, CIM identity, asset info, per-element voltage) live in the
existing `data?: unknown` channel. To let multiple adapters coexist without
clobbering each other, **reserve top-level namespace keys** in `data`:

```
data: { sld?: {...}, cim?: {...}, /* consumer-owned keys */ }
```

`getElementData<T>()` (`packages/core/src/data.ts`) remains the typed escape
hatch; the convention is documented in `packages/core/README.md`. `voltageKv`
stays as a first-class **doc-level convenience alias** (backward-compatible; a
single-line diagram is typically one voltage level), while per-element / CIM
voltage lives under `data.cim` (see D3). No breaking schema migration.

### D3 — CIM as a separate `@sld-kit/cim` adapter package, pragmatic subset

Create `packages/cim` (`@sld-kit/cim`), declaring `@sld-kit/core` as a **peer
dependency** — the same shape as `@sld-kit/svelte`. It converts a **curated CIM
subset ↔ `SldDocumentJson`**; core stays zero-dep and untouched, and any
RDF/XML dependency is isolated to this package. Unmapped CIM attributes are
parked under `data.cim` so nothing is lost on roundtrip.

Initial mapping (EQ + connectivity first; geometry second):

| CIM (IEC 61970 / 61968)                                | sld-kit                                               |
| ------------------------------------------------------ | ----------------------------------------------------- |
| `IdentifiedObject.mRID` (UUID)                         | element `id` (`newId()`)                              |
| `IdentifiedObject.name` / `aliasName` / `description`  | `label` + `data.cim`                                  |
| `BusbarSection`                                        | `BusBar`                                              |
| `Breaker` / `Disconnector` (as bay devices)            | `Position.subElements` / `type`                       |
| `ACLineSegment`                                        | `Position` `type: 'line'`                             |
| `PowerTransformer`                                     | `Position` `type: 'transformer'`                      |
| `Terminal` + `ConnectivityNode`                        | `Connection` endpoints (by id)                        |
| `BaseVoltage.nominalVoltage`                           | `meta.voltageKv` (doc-level) + `data.cim.baseVoltage` |
| `Asset` / `AssetInfo` (IEC 61968)                      | element `data.cim.asset`                              |
| `DiagramObject` + `DiagramObjectPoint` (IEC 61970-453) | layout coordinates (Phase 4)                          |

Geometry is the hard seam. **Export is clean:** emit `DiagramObjectPoint`s from
the `LayoutEngine` geometry that `SvgExporter` already computes. **Import is
lossy:** CIM's absolute coordinates must be bucketed into the row/col matrix — a
heuristic that will likely need snap assistance. We therefore ship EQ +
connectivity first and treat DiagramLayout import as a later, clearly-scoped
step.

## Consequences

- Consumers gain full, property-agnostic control over styling (color by voltage,
  CIM class, or any `data` field) with zero change to default output.
- The engine's public surface stays small and stable; domain growth happens in
  `data`, not in new first-class fields — good for shareability and for CIM's
  large attribute set.
- Core keeps its zero-runtime-deps, office-safe-SVG, and no-pixel-coordinates
  invariants; the RDF/XML weight and the lossy coordinate-import problem are
  confined to the opt-in `@sld-kit/cim` package.
- Cost: a `data` namespacing convention must be documented and observed, and
  full CIM fidelity (especially DiagramLayout import) is explicitly deferred.

## Alternatives considered

- **Move `type` into `data`** (strict Leaflet geometry+properties split).
  Rejected: high-friction and breaks auto-naming and external-asset wiring,
  which genuinely need a first-class discriminator. Making styling
  property-agnostic (D1) captures the benefit without the churn.
- **Full bidirectional CIM RDF/XML in core, now.** Rejected: violates the
  zero-deps rule and front-loads the lossy coordinate-import problem. A pragmatic
  subset in a peer-dep package delivers value sooner and keeps core clean.
- **Bake a `by-voltage` color mode into the components.** Rejected in favor of
  the general style resolver, which subsumes it and any other keying scheme.

## Roadmap

- **Phase 1 — Property-agnostic style resolver (D1).** Core
  `SldTheme.resolvePositionColors` + svelte `styleResolver` prop; wire the
  `colorMode` toggle to a supplied resolver. _Verify:_ existing
  `export.test.ts` snapshots unchanged with no resolver; new test asserting a
  voltage-based resolver overrides colors.
- **Phase 2 — `data` namespacing + docs (D2).** Document the reserved `sld` /
  `cim` namespaces and the "type = functional role, not style class" framing in
  `packages/core/README.md`. No schema change. _Delivered by issue #15
  (commissioning): the first concrete `data.sld` consumer + the first use of the
  property-agnostic format resolver (D1 generalized from fill color to
  `ElementFormat` = stroke width + fill opacity). `data.sld.commissioning`
  (`date` + open `category`) maps to CIM `Asset.lifecycleDate` /
  `lifecycleState` in Phase 3._
- **Phase 3 — `@sld-kit/cim` scaffold, EQ + connectivity (D3).** New workspace
  package, peer-dep core, `CimImporter` / `CimExporter` returning/consuming
  `SldDocumentJson`, unmapped attributes → `data.cim`. _Verify:_ CIM → JSON →
  CIM roundtrip test on a small fixture.
- **Phase 4 — CIM DiagramLayout profile.** Export coordinates from
  `LayoutEngine`; import coordinate → matrix bucketing (heuristic + snapping).
  _Verify:_ export produces valid `DiagramObjectPoint`s; import round-trips a
  matrix-authored fixture within tolerance.
