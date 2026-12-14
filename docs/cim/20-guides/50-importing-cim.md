---
title: Importing CIM
description: 'Read CGMES files into diagrams: how bays are recognised, where things are placed, what data comes back and what gets reported.'
---

Importing takes two steps. [`fromCgmesXml`](@cim#fromCgmesXml) (in `@sld-kit/cim/read`) reads RDF/XML into a CIM graph, and [`fromCim`](@cim#fromCim) turns the graph into diagrams:

```ts
import { fromCim } from '@sld-kit/cim';
import { fromCgmesXml } from '@sld-kit/cim/read';

// Every file of one model at once: EQ, its boundary set, SSH, DL, GL… in any order.
const read = fromCgmesXml([eqXml, dlXml, glXml]);
const { documents, composites, grid, region, issues } = fromCim(read.graph);
```

- `documents`: one diagram per `VoltageLevel`, in file order.
- `composites`: one per `Substation`, its voltage levels side by side or arranged as the file draws them.
- `grid`: every voltage level in one composite, so lines between substations show.
- `region`: the file's region. Pass it to `toCim` to export the same region objects.
- `issues`: what couldn't be read (`read.issues`) or kept (`issues`), each with a [code](/docs/cim/reference/issue-codes/). Neither step throws on content.

The reader takes CGMES 3.0 and 2.4 files. Definitions are read first and extensions after (SSH and DL files extend EQ objects), so the order of the files doesn't matter.

## How bays are recognised

A CIM bay is a chain of devices; an sld-kit position is one box with a type. The import reads each `Bay` against the [bay templates](/docs/cim/guides/bay-templates/) of several position types and keeps the one that fits best:

1. The type the bay's feeder suggests comes first (an `ACLineSegment` suggests `line`), then `positionTypes` (default `line`, `transformer`, `coupler`, `reserve`), then `fallbackType` (default `default`).
2. A template fits when its bus switches and series chain are all there. Among those that fit, the one that leaves fewest of the bay's devices unexplained wins, then the one missing fewest items. Real files rarely carry instrument transformers or earthing switches, so a bay with a bus disconnector, a breaker and a line disconnector still reads as a `line`.
3. The bay breaker's state gives the position's `state` (see [Switching state](/docs/cim/guides/switching-state/)).

Pass the same `bayTemplate` and `classFor` you export with, and bays come back as the positions you drew. Bus disconnectors that a file keeps in the voltage level instead of the bay join the bay whose nodes they touch.

A bay that only partly matches is imported with the closest template and reported (`CIM043`). On a later export it gets the template's missing devices, and its extra devices aren't kept. A bay no template reads (`CIM042`) becomes a position of the fallback type.

## Where things are placed

The import leaves the drawing to the layout and only decides rows and columns:

- **Bus bars** in file order, top to bottom.
- **Bays** one per column, in file order: below a single bar, or between two bars when they connect to both; a bay on one bar of two goes above the first bar or below the last.
- **Feeders** with no direction, tap or side, so the layout derives them.

With a Diagram Layout (DL) file among the inputs, the drawing decides instead. Bars follow its top-to-bottom order, each bay sits above or below its bar as drawn, and columns follow its left-to-right order. When sld-kit drew the layout, gaps between columns come back too. The layout can draw bays and bars themselves, or only their devices and nodes, as many tools do; both work. `columns: 'file' | 'name'` ignores it.

Composites are arranged from the DL diagram that draws the most of their voltage levels, else from map positions (see [Diagram layout and locations](/docs/cim/guides/diagram-layout-and-locations/)); `arrange: 'geography'` prefers the map. Feeders face the voltage level they link to (`autoFacing`).

## What data comes back

Every element's id is its mRID: `meta.id` is the voltage level's, a bus bar's is its `BusbarSection`'s, a position's is its `Bay`'s, and a feeder connection's is its equipment's, the same in every voltage level it reaches. Since a UUID id is its own mRID on export, the identities survive without pinning. See [Identity](/docs/cim/guides/identity/).

Everything else that the export can't derive goes to [`data.cim`](/docs/cim/guides/the-data-cim-namespace/): attributes, enumerations, extra names, a class override, a device's mRID or name when it differs from the derived one, assets. Nothing is stored when everything derives. For a file sld-kit wrote, the only values stored are the bus disconnectors' mRIDs, because their derivation names the original bus bar id, which the file doesn't carry.

## Checking what was kept

The import checks itself: it exports what it built and compares with the file. Objects a re-export wouldn't reproduce are reported per voltage level and class (`CIM041`), and so are values it would change (`CIM047`). For a file from another tool, expect these for terminals and nodes, whose mRIDs the export derives, and for values sld-kit doesn't model. For a file sld-kit wrote, there should be none.

## Equipment outside bays

Many files keep generators, loads or a bay's switches directly in the voltage level, with no `Bay`. Switches that touch one bay's nodes join that bay. Other equipment can't be placed in a position yet: it's reported (`CIM044`) and not drawn.
