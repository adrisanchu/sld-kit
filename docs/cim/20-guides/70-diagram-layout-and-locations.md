---
title: Diagram layout and locations
description: 'Export the drawing (CGMES DL) and where substations are (GL), and use both to place what an import builds.'
---

## The diagram layout (DL)

With `diagramLayout`, the export adds a `Diagram` per voltage level that places every object where the SVG export draws it. A CIM tool can then show the same single-line diagram, not just the equipment:

```ts
import { toCim } from '@sld-kit/cim';
import { toCgmesFiles } from '@sld-kit/cim/rdf';

const { graph } = toCim(diagrams, { diagramLayout: true });
const [eq, dl] = toCgmesFiles(graph, { created: '2026-01-01T00:00:00Z' });
```

Each `DiagramObject` refers to an object of the EQ file and holds its points:

| Object                                     | Points                                                     |
| ------------------------------------------ | ---------------------------------------------------------- |
| `BusbarSection`                            | A line through the bar, end to end                         |
| `Bay`                                      | The position's box, as a closed polygon                    |
| `ACLineSegment`                            | The feeder as drawn                                        |
| `PowerTransformer` and other feeders       | The centre of their symbol (or the arrow tip)              |
| Bus disconnectors                          | Halfway along the link to their bar                        |
| Breaker and other series devices           | Spaced along the box, from the bus side                    |
| Earthing switches, instrument transformers | On the box edge at their node, or beside what they measure |

Diagrams don't draw a bay's devices yet, so their points are an approximation along the box. `diagramLayout: { devices: 'omit' }` leaves them out. Coordinates are pixels at the default layout, with y growing downwards (`OrientationKind.negative`). Pass `layout` to draw with another layout config.

With [`compositeToCim`](@cim#compositeToCim), a `Diagram` of the whole composite comes too: each child is moved and turned as the composite places it, and a line whose two ends sit in two children is one polyline across them. Each of the composite's transmission towers is one point there. `diagramLayout: { composite: false }` leaves it out.

On import, a DL file places bars, bays and columns as it draws them: see [Importing CIM](/docs/cim/guides/importing-cim/).

## Locations on the map (GL)

A diagram's `meta.location` (`{ lat, lng }`) says where its substation is. With `geoLocation`, the export writes it as the substation's `Location`, one WGS84 point, in a GL file:

```ts
const { graph } = toCim(diagrams, { geoLocation: true }); // the first located diagram of each substation wins
```

On import, each voltage level's `meta.location` comes from its substation's `Location`. Many files only locate their lines (a route from one substation to the other); then each substation's position is the average of the ends of the lines that reach it. Locations in a coordinate system other than WGS84 are ignored.

## How imported composites are arranged

The composites an import builds (one per substation, and `grid`) arrange their voltage levels with core's [`arrangeByAnchors`](@core#arrangeByAnchors): who sits west or north of whom is kept, overlaps are removed.

1. **The drawing first.** If a DL diagram draws at least two of the voltage levels, they go where it draws them. The diagram that draws the most of them is used, so a grid overview wins over per-level diagrams.
2. **Then the map.** Otherwise, voltage levels with a `meta.location` go where the map puts them. A substation's levels share a place, so they sit side by side.
3. **Then shelves.** The rest are packed in rows below, a substation's levels side by side.

`arrange: 'geography'` swaps the first two. Composites also turn on `autoFacing`, so each feeder leaves on the side facing the voltage level it links to.
