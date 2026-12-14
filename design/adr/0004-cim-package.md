# ADR 0004 — CIM lives in `@sld-kit/cim`: export first, bay templates, CGMES RDF/XML

- **Status:** accepted (2026-12-12)
- **Supersedes:** [ADR 0001](./0001-property-model-and-cim.md) D3 (the shape of the CIM adapter). D1 and D2 stand.
- **Tracking:** #117

> **Status update (2026-12-14).** D4's later steps landed in
> [ADR 0006](./0006-cim-import-and-profiles.md): the RDF/XML reader and import
> (`@sld-kit/cim/read`, `fromCim`), the Diagram Layout, SSH switching state,
> the IEC 61968 asset side and geographical locations. D3's bay templates
> remain the device model; drawing devices is proposed in
> [ADR 0005](./0005-bay-devices.md). The rest of this record stands.

## Context

CIM (IEC 61970 / 61968) is how utilities exchange the electrical model of a
substation: which equipment exists, how it is contained (`Substation` →
`VoltageLevel` → `Bay`), how it is connected (`Terminal` → `ConnectivityNode`),
and with which permanent identity (`mRID`). Utilities building substation BIM
models use it as the glue between the single-line diagram and the 3D model: the
planning SLD enters the model as a CIM exchange (CGMES EQ, plus DL for the
drawing), and the as-built leaves it the same way, with the asset side
(IEC 61968: serial numbers, catalogue models) added. IFC carries the geometry
but not the electrical topology; CIM carries the topology and the identity. That
gives sld-kit a clear role: **the authoring tool for the SLD layer of such an
exchange**.

ADR 0001 D3 planned a peer-dependency adapter converting a CIM subset to and from
`SldDocumentJson`. Nothing was built, and three facts changed the details:

1. **The format has its own package.** The graph is now linear, schema → core →
   adapters, and core re-exports the whole format. A CIM module must fit that
   graph without pulling CIM into core.
2. **The two models sit at different levels.** CIM EQ is device-level: every
   breaker, disconnector and instrument transformer is an object with its own
   terminals, joined by connectivity nodes. An sld-kit diagram is bay-level: a
   `Position` is one box, and `subElements` is a reserved, unrendered
   placeholder. ADR 0001's mapping (`Breaker` / `Disconnector` →
   `Position.subElements`) assumed devices that do not exist yet.
3. **The first consumer needs export.** The use case above starts with a
   planning SLD authored in sld-kit and handed to a BIM configurator. Import
   (reading an asset database's CIM back into diagrams) comes after.

## Decision

1. **A separate package, `@sld-kit/cim`, peer on `@sld-kit/core` only.** It is a
   sibling of the adapters (schema → core → {svelte, react, cim}).
   - Not a core subpath (`@sld-kit/core/cim`): core stays domain-agnostic and
     dependency-free, and most users never need CIM.
   - Not a `@sld-kit/parsers` package with a `/cim` subpath: npm has no nested
     package names, so that would be one package bundling unrelated formats
     with their own dependencies and release cadence, and it describes an
     export-first translator badly. Revisit if a second open interchange format
     appears.
2. **Four layers inside the package.**
   - **CIM graph** (`src/model/`): a typed, serialization-neutral object graph
     of the supported subset (`mRID`, class, name, attributes, references). It
     has no dependencies, and tests assert on it.
   - **Translator** (`src/translate/`): pure functions from sld documents to the
     graph, returning `{ graph, issues }`. Issues carry a stable code and the
     element id, never only English text (same convention as the schema rules).
   - **Serializers** (`@sld-kit/cim/rdf`): a CGMES 3.0 RDF/XML writer
     (`http://iec.ch/TC57/CIM100#`, `rdf:ID="_<mRID>"`), built by string
     concatenation with no dependency. The later reader is the only piece
     allowed an XML-parser dependency.
   - **Hooks** for policy the package must not own:
     - `bayTemplate(position, ctx)` expands a bay into devices;
     - `identity` chooses mRIDs;
     - `names` adds `Name` / `NameType` entries, such as reference-designation
       codes (IEC 81346);
     - `classFor(asset)` overrides the CIM class of a feeder kind.

     Generic defaults ship. A utility's own bay rules, name types and catalogue
     codes stay in its integration.
3. **Bay templates, not device drawing.** Diagrams stay bay-level. On export,
   each `Position` becomes a `Bay` whose devices come from its template, with a
   `ConnectivityNode` between consecutive devices. Device data (an mRID, a
   rating) is stored per template role under `data.cim.devices`, so it survives
   a roundtrip without being drawn. The shape is chosen so it can later move
   into real `subElements` (ADR 0002 already expects devices to own state).
4. **Export first, CGMES RDF/XML first.** EQ export comes first. DL export (from
   the geometry `LayoutEngine` already computes), the RDF/XML reader and import
   (placement through `buildDocument`), the IEC 61968 asset side and the SSH
   `Switch.open` follow as separate steps.
5. **Stable identity.**
   - An element's mRID is its pinned `data.cim.mRID`, else its id when that is
     a UUID (`newId()` mints UUIDs). Ids that are not UUIDs (a hand-written
     spec, an importer's keys) are only unique per document, so they get a
     name-based UUID of the document id and the element id.
   - A feeder is an asset shared across diagrams (the same connection id means
     the same asset), so its equipment's mRID comes from the feeder id alone.
     That is how two diagrams' halves of a line or transformer meet.
   - Objects the translator synthesizes (devices, terminals, connectivity
     nodes, transformer ends, containers) get a name-based UUID (v5) of
     `<owner mRID>/<role>`. Exporting the same document twice gives the same
     mRIDs, so the identity born when a diagram is authored survives every
     later exchange.
   - An `assignMrids(doc)` helper stamps `data.cim.mRID` for teams that want the
     identity written into the file. It matters when ids are not UUIDs: an
     import that gives the document a fresh id would otherwise move them.

### Mapping (EQ export)

| sld-kit                                                | CIM                                                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Diagrams sharing `meta.substation` (or a composite)    | `Substation`, with region objects from options                                                            |
| A diagram (`meta.voltageKv`)                           | `VoltageLevel`, plus one shared `BaseVoltage` per kV value                                                |
| `BusBar`                                               | `BusbarSection` (one `Terminal`) and its `ConnectivityNode`, both in the voltage level                    |
| `Position`                                             | `Bay` in the voltage level                                                                                |
| Each bay → bar `Connection`                            | A bus disconnector whose first terminal sits on that bar's node (two bars → two disconnectors)            |
| Template devices                                       | A series chain of `Disconnector` / `Breaker`, each with two terminals, a `ConnectivityNode` between pairs |
| Template instruments                                   | `CurrentTransformer`, `PotentialTransformer`, `SurgeArrester` associated to a terminal, outside topology  |
| Template earthing                                      | `GroundDisconnector`, one terminal on the bay's outgoing node, normally open                              |
| `Position.state`                                       | The bay breaker's `Switch.normalOpen`                                                                     |
| `line` feeder                                          | `ACLineSegment` in a `Line`; its far terminal on the remote bay when the feeder id is shared              |
| `transformer` / `transformer3w` feeder (shared id)     | `PowerTransformer` in the `Substation`, one `PowerTransformerEnd` per voltage level (three for 3w)        |
| `reactor`, `machine`, `demand`, `renewable`, `storage` | Default classes (e.g. `LinearShuntCompensator`, `SynchronousMachine`, `EnergyConsumer`), via `classFor`   |
| `label`; anything unmapped                             | `IdentifiedObject.name`; `data.cim` (`mRID`, `cls`, `names`, `attrs`, `devices`)                          |

The default templates are deliberately small:

- a line bay is bus disconnector, breaker, line disconnector, with a current
  transformer after the breaker and a voltage transformer, surge arrester and
  earthing switch on the line side;
- a transformer bay is bus disconnector, breaker, current transformer, with the
  surge arrester on the transformer terminal.

Breaker-and-a-half diameters, bus sections, and phases other than `ABC` are out
of the first version: the translator reports them as issues instead of guessing.

## Consequences

- **Core is untouched.** No CIM vocabulary enters core or the format; `data.cim`
  stays an opaque namespace that only `@sld-kit/cim` reads.
- **The release wiring grows by one package.** `check-packages.mjs`, CI's
  `verify:pack` and a release step after core.
- **Device fidelity depends on templates.** A diagram does not show the
  devices it exports. That is acceptable for planning, where devices follow
  from the bay type. Device-level drawing becomes its own decision when a
  consumer needs to edit devices on the canvas.
- **Import stays lossy.** CIM coordinates must still be bucketed into rows and
  columns, and device chains folded back into bays. It is easier once export
  defines the templates, since import can recognise them.
- **Identity depends on ids staying stable.** Re-creating an element (delete +
  add) mints a new mRID. Editors that replace elements should copy
  `data.cim.mRID`, or teams should stamp mRIDs early with `assignMrids`.
