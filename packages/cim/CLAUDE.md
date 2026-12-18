# @sld-kit/cim — CIM interchange

Translates sld-kit documents into CIM (IEC 61970 / 61968), writes CGMES RDF/XML and reads it back. **Peer on `@sld-kit/core` only** (the format comes with it); one runtime dep, `fast-xml-parser`, for the reader only; ESM-only, Node ≥ 20. Design and mapping: `design/adr/0004-cim-package.md` (export), `0006-cim-import-and-profiles.md` (import and the other profiles), `0005-bay-devices.md` (proposed device drawing).

```bash
pnpm --filter @sld-kit/cim test          # vitest
pnpm --filter @sld-kit/cim build         # tsup → dist (three entries: index, rdf, read)
pnpm --filter @sld-kit/cim verify:pack   # build + publint + attw (esm-only profile)
```

Build core (and schema) first if `@sld-kit/core` can't be resolved.

## Invariants

- **Three subpaths.** `@sld-kit/cim` = the `data.cim` types, the CIM graph and the translators; `@sld-kit/cim/rdf` = the CGMES 3.0 RDF/XML writer; `@sld-kit/cim/read` = the reader (`src/rdf/read.ts`). The graph never imports either. Constants both need live in `src/rdf/cgmes.ts` and are re-exported from `/rdf` only (TypeDoc lists every entry together, so a second re-export would duplicate them). attw runs with `--profile esm-only`: node10 resolution can't see subpath exports and doesn't apply to an ESM-only package.
- **Core stays untouched.** Everything CIM lives here; core only reserves the `data.cim` key and never reads it. Don't add CIM names, types or helpers to core or schema.
- **Bay-level, both ways.** A `Position` is one `Bay`; its devices come from a bay template (consumer-overridable), and device data persists under `data.cim.devices` keyed by template role. No device is drawn. Import (`src/import/`) reads a bay back by parsing it against the same templates (`resolveBayTemplate` picks them for both directions) and folds into `data.cim` only what the export can't derive.
- **Round trip.** `fromCim` gives every element its mRID as id, so a re-export keeps the identities; for a file `toCim` wrote, diagrams → EQ → diagrams → EQ is byte-identical (`tests/roundtrip.test.ts`). `fromCim` checks itself by exporting its result and reports what wouldn't come back (`CIM041`, `CIM047`). A change to `toCim` must keep that test green; new derived values need their inverse in the import.
- **Stable identity** (`src/mrid.ts`). An element's mRID is its pinned `data.cim.mRID`, else its id if it is a UUID, else a UUIDv5 of document id + element id; a feeder's equipment derives from the feeder id alone (shared across diagrams). Synthesized objects derive a UUIDv5 from their owner and role (`MridResolver.child`), so exporting the same document twice gives identical output. Never change `SLD_KIT_CIM_NAMESPACE` or a derivation key: every derived mRID depends on them.
- **One translator, many diagrams.** `Translator` (`src/translate/toCim.ts`) accumulates diagrams; anything that needs every diagram (terminal numbering, transformer end numbers, open-end issues) happens in `finish()`.
- **Codes, not text.** Translator, reader and import issues carry a stable code and the element id; apps label them.
- **No utility policy.** Default templates are generic. A utility's bay rules, name types and catalogue codes belong in its own integration, passed in through the hooks. Tests and fixtures use fictional data only.
- **No dependencies on the export path.** The RDF/XML writer is string building. Only `src/rdf/read.ts` imports `fast-xml-parser`; nothing reachable from `index` or `rdf` may (check `grep -l fast-xml-parser dist/*.js` lists `read.js` only).
- **The reader is the writer's inverse.** Reading the golden EQ file and writing it again gives the same bytes (`tests/read.test.ts`): literals are typed only when they read back as the same text, enum URIs become `Enum.literal` again, and graph order is file order. A reference repeated on one object (a tower's `Asset.PowerSystemResources`) is many-valued: it lives in `refLists`, never also in `refs`.
- **One graph, sliced by profile.** EQ, SSH, DL, GL and AS (the IEC 61968 asset side, sld-kit's own profile URI) objects live in one `CimGraph`; `src/rdf/profiles.ts` says which class or key belongs to which profile, and the writer writes one slice per file (`toCgmesXml(graph, { profile })`, `toCgmesFiles`). Adding SSH or DL content must never change the EQ slice (the EQ model id derives from the EQ slice only).
- **DL = the layout's geometry.** `src/translate/diagramLayout.ts` turns `LayoutEngine` geometry into `DiagramObject` points, so a DL file shows what the SVG export draws. A change to core's layout moves DL points: regenerate `example.dl.xml` and review it.
- **Golden files.** `tests/__golden__/example.eq.xml` pins the whole EQ export of the fixtures byte for byte; `example.dl.xml`, `example.ssh.xml`, `example.gl.xml` and `example.as.xml` pin the other profiles. Each profile's round trip (diagrams → files → diagrams → files) is byte-identical; keep it that way when a value gains an export default, by giving the import its inverse. When a change is intended, regenerate it with `UPDATE_GOLDEN=1 pnpm --filter @sld-kit/cim test` and review the diff: every changed mRID is an identity change for consumers.
