# @sld-kit/core — the engine

Document model, grid layout, undo/redo commands, JSON (de)serialization, composites and SVG export. **Its only runtime dep is `@sld-kit/schema`**; ESM-only, Node ≥ 20. User-facing docs: `docs/core/`; internals: `design/`.

```bash
pnpm --filter @sld-kit/core test                    # vitest
pnpm --filter @sld-kit/core test layout             # one file (tests/layout.test.ts)
pnpm --filter @sld-kit/core test -- -t "roundtrip"  # by test name
pnpm --filter @sld-kit/core build                   # tsup → dist
pnpm --filter @sld-kit/core verify:pack             # build + publint + attw
pnpm --filter @sld-kit/core demo > /tmp/x.svg       # smoke render of the example fixture
```

Core resolves `@sld-kit/schema` from `packages/schema/dist`: build schema first if it can't.

## Invariants

- **Facade over the format.** `src/index.ts` does `export * from '@sld-kit/schema'`, so apps and adapters import everything from `@sld-kit/core`. Format names are _defined_ only in schema; core's own source imports them from `@sld-kit/schema`. `tests/exportsSchema.test.ts` checks every schema export is reachable from core as the identical object.
- **No pixel coordinates in documents.** Elements live on a grid; `LayoutEngine.layout(doc)` maps it to pixels via an injectable `SldLayoutConfig` (default `SLD_LAYOUT`). The exporter and the live view share one `LayoutEngine`, so screen = export.
- **Commands are the only mutators.** `SldDocument` / `CompositeDocument` mutation methods are called only by `Command` objects on a `CommandStack`. A new mutation = a new command. `AddPositionCommand` wires a bay and spawns its feeder as one step; `SnapshotCommand` swaps the whole document for compound ops.
- **Ids, not geometry.** Elements reference each other only by id (`newId()`); ids survive every roundtrip.
- **Office-safe SVG (hard constraint).** `SvgExporter` / `CompositeSvgExporter` output pastes into PowerPoint: presentation attributes only (no `<style>`, classes, CSS variables, `currentColor`, `<marker>` — arrowheads are filled paths — or `<foreignObject>`), explicit pixel `width`/`height`. Colours come from an injected `SldTheme`; `DEFAULT_THEME` reproduces the historical palette **byte-for-byte**, so an export with no theme option must never change.
- **Composites are a sibling**, not an extension: own model, layout engine, serializer, exporter, so changes there carry no risk to single diagrams. Children resolve by `libraryId` through a `DocumentResolver` (no composite-in-composite); external endpoints sharing a connection id auto-link. Layouts are structurally shared (an unchanged child keeps the same object): treat them as read-only.
- **Domain-agnostic.** Core never interprets `data` or knows domain concepts; styling by domain data goes through the consumer's `resolveElementFormat`.

Detailed composite behaviour (routing, avoidance, labels, large composites) is in `design/composite-internals.md`: update it with the code.
