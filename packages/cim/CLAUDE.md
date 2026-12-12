# @sld-kit/cim — CIM interchange

Translates sld-kit documents into CIM (IEC 61970 / 61968) and writes CGMES RDF/XML. **Peer on `@sld-kit/core` only** (the format comes with it); no runtime deps; ESM-only, Node ≥ 20. Design and mapping: `design/adr/0004-cim-package.md`.

```bash
pnpm --filter @sld-kit/cim test          # vitest
pnpm --filter @sld-kit/cim build         # tsup → dist (two entries: index, rdf)
pnpm --filter @sld-kit/cim verify:pack   # build + publint + attw (esm-only profile)
```

Build core (and schema) first if `@sld-kit/core` can't be resolved.

## Invariants

- **Two subpaths.** `@sld-kit/cim` = the `data.cim` types, the CIM graph and the translator; `@sld-kit/cim/rdf` = the CGMES 3.0 RDF/XML serializer. The graph never imports the serializer. attw runs with `--profile esm-only`: node10 resolution can't see subpath exports and doesn't apply to an ESM-only package.
- **Core stays untouched.** Everything CIM lives here; core only reserves the `data.cim` key and never reads it. Don't add CIM names, types or helpers to core or schema.
- **Export first, bay-level.** A `Position` is one `Bay`; its devices come from a bay template (consumer-overridable), and device data persists under `data.cim.devices` keyed by template role. No device is drawn.
- **Stable identity** (`src/mrid.ts`). An element's mRID is its pinned `data.cim.mRID`, else its id if it is a UUID, else a UUIDv5 of document id + element id; a feeder's equipment derives from the feeder id alone (shared across diagrams). Synthesized objects derive a UUIDv5 from their owner and role (`MridResolver.child`), so exporting the same document twice gives identical output. Never change `SLD_KIT_CIM_NAMESPACE` or a derivation key: every derived mRID depends on them.
- **One translator, many diagrams.** `Translator` (`src/translate/toCim.ts`) accumulates diagrams; anything that needs every diagram (terminal numbering, transformer end numbers, open-end issues) happens in `finish()`.
- **Codes, not text.** Translator issues carry a stable code and the element id; apps label them.
- **No utility policy.** Default templates are generic. A utility's bay rules, name types and catalogue codes belong in its own integration, passed in through the hooks. Tests and fixtures use fictional data only.
- **No dependencies on the export path.** The RDF/XML writer is string building. Only a future reader may add an XML parser; `fast-xml-parser` is a devDependency, used by tests to check well-formedness.
- **Golden file.** `tests/__golden__/example.eq.xml` pins the whole EQ export of the fixtures byte for byte. When a change is intended, regenerate it with `UPDATE_GOLDEN=1 pnpm --filter @sld-kit/cim test` and review the diff: every changed mRID is an identity change for consumers.
