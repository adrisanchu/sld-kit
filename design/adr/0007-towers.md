# ADR 0007 — Transmission towers are first-class composite assets

- **Status:** accepted (2026-12-18)
- **Context:** double circuits in the box view (#150).

## Context

Two circuits often share one row of towers (a double circuit) for part of
their route, then split to reach different substations. A composite had no way
to say so. Two lines looked parallel only when the router happened to place
them side by side, and moving a box pulled them apart.

Towers are also identified assets: maintenance and topology work names them
("re-route from T-32"). Users want to see which towers a line passes through,
and sometimes draw every one of them.

The tools users come from all model the tower as a separate object that the
lines point to:

- **CIM (IEC 61968):** `Tower` is a `Structure`, which is an `Asset`. It links
  to the segments it carries through `Asset.PowerSystemResources`.
- **PowerFactory:** lines point to a _line coupling_ (`ElmTow`), which refers
  to a tower type.
- **ArcGIS Utility Network:** towers and poles are structures that lines have
  _structural attachments_ to.

## Decision

1. **A `Tower` entity in the composite format.** `CompositeDocumentJson.towers`
   (optional) holds towers with an `id` and, all optional, a `name`, a
   position (`x`, `y`), an `axis`, a `circuitOrder`, `locked` and `data`. It is
   additive under composite v2. CIM attributes (mRID, `constructionKind`,
   `height`) live under `data.cim`, as for every other asset (ADR 0004).
   - **Rejected: a generic `waypoint` with an open kind.** It is the
     domain-agnostic option, but someone coming from CIM or PowerFactory
     wouldn't recognise it, and it hides that towers are identified assets.
     Like switch state (ADR 0002), the tower is part of the electrical model,
     not business metadata, so core knows it. It is still not a styling
     policy.
2. **The line holds the sequence.** An interior line vertex
   `{ kind: 'tower', towerId }` attaches the line to a tower, in physical
   order. Tower → lines is derived (`linesThrough`), as in CIM. A tower is
   never a line's end: T-taps at a tower are out of scope.
3. **Pinned or riding.**
   - A tower with `x`/`y` is pinned: its lines' routes pass through it.
   - A tower without a position rides its lines. It is drawn spaced evenly
     between pinned neighbours and never bends a route. That lets a user draw
     every tower without the route zig-zagging between them.
4. **Shared spans.** Lines between the same two pinned towers share one centre
   route and are drawn offset from it, in an order chosen to minimise
   crossings (the same rule as parallel lanes). A stored `circuitOrder`
   overrides that order ("swap circuits").
5. **Validation:**
   - a tower vertex names a tower of the composite (`C053`);
   - a tower vertex is never a line's first or last vertex (`C054`);
   - a line lists each tower once (`C055`);
   - a tower gives both `x` and `y`, or neither (`C064`).

## Consequences

- Composites without towers serialise and render exactly as before; older
  readers reject a `tower` vertex (`C051`).
- Lines through a pinned tower are routed leg by leg, like lines with free
  bends.
- `@sld-kit/cim` exports each tower as a `Tower` asset (AS profile) that
  supports the segments of every line through it, with one DL point where the
  layout draws it. `Asset.PowerSystemResources` is many-valued, so the CIM
  graph gained `refLists` (a key repeated in RDF/XML, read back in file order).
  Reading towers back into a composite is a follow-up.
- Lines sharing consecutive towers are, in PowerFactory terms, a line coupling
  on that stretch. Electrical coupling (`LineSegmentCoupling`) is not modelled.
