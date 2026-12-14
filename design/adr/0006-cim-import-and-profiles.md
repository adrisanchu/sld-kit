# ADR 0006 — CIM import, and the other CGMES profiles

- **Status:** accepted (2026-12-14)
- **Tracking:** #138 (DL), #139 (import), #140 (assets), #141 (SSH)
- **Builds on:** [ADR 0004](./0004-cim-package.md), which this extends; ADR 0004 stays in force

## Context

ADR 0004 shipped the EQ export and left four steps for later: reading CIM
back, the Diagram Layout (DL), switching state in SSH, and the IEC 61968 asset
side. They share two problems.

- **Several profiles of one model.** CGMES spreads a model over files: EQ
  defines objects, SSH and DL extend or refer to them, each file names the EQ
  file it depends on.
- **Losing nothing on the way back.** An import is only useful if exporting
  the result gives the same identities, so a model can go
  sld-kit → CIM tool → sld-kit without re-identifying anything.

The ENTSO-E CGMES conformity test models (MiniGrid, SmallGrid) were used as
references while building this. Their licence keeps them out of the repo:
they live in a git-excluded folder, and no fixture is derived from them.

## Decision

1. **A third subpath for the reader.** `@sld-kit/cim/read` (`fromCgmesXml`) is
   the only module with a runtime dependency, `fast-xml-parser` (v5, ESM).
   `@sld-kit/cim` and `@sld-kit/cim/rdf` never import it, so an app that only
   exports never loads a parser. The reader is the writer's inverse: reading
   the golden EQ file and writing it again gives the same bytes. Literals
   become numbers or booleans only when they read back as the same text.
2. **One graph for every profile, written in slices.** EQ, SSH, DL, GL and AS
   objects live in one `CimGraph`. `src/rdf/profiles.ts` says which class or
   key belongs to which profile, and the writer writes one profile per file:
   - DL, GL and AS are whole classes, written as `rdf:ID` objects;
   - SSH is keys of EQ classes (`Switch.open`, `ACDCTerminal.connected`),
     written as `rdf:about` extensions.

   Each non-EQ file names the EQ file in `md:Model.DependentOn`. The EQ model
   id derives from the EQ slice only, so adding other profiles never changes
   the EQ file. The reader merges files the same way: definitions first, then
   extensions.

3. **Import identity: ids are mRIDs.** `fromCim` gives every element its mRID
   as id. Since `toCim` uses a UUID id as the mRID, a re-export keeps
   identities without pinning anything. Pins in `data.cim` cover what can't
   derive:
   - non-UUID mRIDs;
   - bus switches, whose derivation key names the original bar id, which the
     file doesn't carry;
   - the end of a three-winding transformer whose feeder joins through a
     branch id.

   Terminals and nodes of files from other tools are re-derived. The import
   checks itself by exporting its result and reports what wouldn't come back:
   `CIM041` (objects) and `CIM047` (values).

4. **Bays are recognised by their templates.** The import parses each bay
   against the same templates the export uses (`resolveBayTemplate`): bus
   switches to a first node, the chain node by node, earthing and instruments
   by their anchors. The best match is ranked by devices left over first,
   then items missing, so a bay without instrument transformers (most real
   files) still reads as the template whose switches it has. Devices other
   tools keep in the voltage level, such as bus disconnectors, join the bay
   whose nodes they touch. Only what the export can't derive goes to
   `data.cim`.
5. **Placement through `buildDocument`, then the drawing.**
   - Bus bars come in order. Bays go below a single bar, or between two bars
     when they connect to both. Columns follow file order. Feeder direction,
     tap and side are left to the layout.
   - With a DL file, bars follow the drawn top-to-bottom order, bays sit above
     or below as drawn, and columns follow the drawn x order. Gaps between
     columns come back only when sld-kit drew the layout: its pitch is known
     from a bay outline of the layout's box width.
   - Composites (one per substation, plus a whole-grid one) are arranged from
     the DL diagram that draws the most of their voltage levels, else from map
     positions (GL, `meta.location`), with core's `arrangeByAnchors`. The rest
     are packed in shelves.
6. **DL is the layout's geometry.** `toCim({ diagramLayout })` turns
   `LayoutEngine` geometry into `DiagramObject` points, so DL shows what the SVG
   export shows: bars as lines, bays as their box, lines as their polyline,
   other feeders at their glyph. Template devices sit along the bay's box
   until [ADR 0005](./0005-bay-devices.md) draws them. A composite gets its own
   diagram, with children turned as placed and a line's halves joined.
7. **`positionState` says what `Position.state` means**: the breaker's normal
   state in EQ (`normal`, the default and the 0.1 behaviour), its current state
   in SSH (`current`), or both. Other switches' SSH state is their normal state
   unless `data.cim.devices[role]` says otherwise.
8. **Assets go in their own file.** `data.cim.asset` exports an `Asset` linked to
   the equipment, a shared `ProductAssetModel` and `Manufacturer`, and an
   `AssetInfo` class. A new serial number is a new `Asset`; the equipment
   doesn't change. CGMES has no asset profile, so the AS file carries
   sld-kit's own profile URI (`urn:sld-kit:profile:asset:1.0`), which callers
   can replace.
   - The commissioning date (`data.sld.commissioning`) becomes the
     installation date.
   - A commissioning category maps to a lifecycle state only through a hook,
     since the categories are the consumer's.
   - Compound values (`Asset.lifecycleDate`) are written and read as nested
     elements.
9. **GL holds substation locations.** `toCim({ geoLocation })` writes each
   substation's `meta.location` as a WGS84 `Location`. The import reads it
   back from a substation's own location, or else from the ends of the lines a
   file locates (each line turned to fit the others), since many files only
   draw lines on the map.

## Consequences

- **Round trips are tested per profile.** diagrams → EQ (+ SSH, DL, GL, AS) →
  diagrams → files is byte-identical on the fixtures, and each profile has a
  golden file. A new export default needs its inverse in the import.
- **Core's layout now feeds a data file.** A change to `LayoutEngine` geometry
  moves DL points; regenerate `example.dl.xml` and review it.
- **The asset and nested-value naming is unconfirmed.** `Asset.lifecycleDate`,
  the `AssetLifecycleStateKind` literals and the `ProductAssetModel`
  attributes follow common CIM usage. They weren't checked against IEC
  61968-11; user feedback will correct them in a later minor.

## Out of this step

- **Equipment directly in a voltage level.** Generators and loads with no
  `Bay`, common in real files, are reported (`CIM044`) and not drawn. Building
  positions from connectivity is a follow-up.
- **Breaker-and-a-half, bus sections and phases other than ABC** stay out, as
  in ADR 0004.
- **TP and SV.** Topology and state-variable files are read as plain objects
  and reported as not kept.
