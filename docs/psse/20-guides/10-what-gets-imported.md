---
title: What gets imported
description: 'How a PSS/E case becomes diagrams: voltage levels, couplers, transformers, equipment, names, ids and placement.'
---

[`fromPsse`](@psse#fromPsse) returns `documents` (one diagram per voltage level), `grid` (a composite of all of them) and `issues`.

| In the case                                                       | In the diagrams                                                             |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Buses of one name and voltage joined by a zero-impedance branch   | One diagram: a bar per bus, and a `coupler` between them                    |
| Buses of one voltage joined by a switching device                 | The same                                                                    |
| Any other bus                                                     | A diagram of its own                                                        |
| Line                                                              | A `line` bay at each end, and a line on the grid                            |
| Transformer of two or three windings                              | A `transformer` bay per winding, and a grid line to each lower voltage      |
| Two or three transformers around a star bus                       | The one transformer they stand for                                          |
| Loads, generators, shunts                                         | One bay per kind on each bus: `demand`, `machine` or `renewable`, `reactor` |
| A small bus with only transformers to one bus of a higher voltage | A bay of that bus                                                           |
| `STAT` = 0                                                        | An open bay                                                                 |

Every record ends up in a diagram, on a grid line or in an issue. Nothing is dropped silently.

## Voltage levels and couplers

A case has buses, not substations. Two buses share a diagram when a coupler joins them: a branch whose reactance is at or below the case's zero-impedance threshold (`THRSHZ`, 0.0001 by default), between buses with the same voltage **and the same name**.

The name matters. Planned lines whose data isn't known yet often carry a coupler's impedance, and going by impedance alone would merge different substations. Such lines stay lines, and are counted in `PSSE020`. If they are couplers in your cases, [say so](/docs/psse/guides/your-own-conventions/).

A single bar has its bays below. With several, the first bar has its bays above and the others below.

## Transformers

A three-winding transformer is drawn from its highest voltage: that bay carries the three-winding glyph, and the other two lead back to it.

Many cases model one as two or three separate transformers around a **star bus**, an invented bus of 1 kV or less. They become one transformer again, and `data.psse` keeps the originals. A bus like that with a load or a generator on it is a real one, and stays.

Transformers between two buses of the same diagram, such as a phase shifter, are drawn inside it.

## Small buses

A generator usually has its own bus: a low voltage, and one transformer to the grid. Drawn as a diagram, it would be a box with nothing to show. So a bus whose only connections are transformers to **one** bus of a higher voltage becomes a bay of that bus, with its loads and generators in the bay's data. `foldLeaves: false` draws it as a diagram instead.

The rule looks at connections, not at voltage: a 66 kV bus that only feeds a load through one transformer is folded too.

## Equipment

Loads, generators and shunts get one bay per kind and bus, labelled with what is in service: `120 MW`, `-45 Mvar`. The bay's data has each record.

- A generator is a `machine`, or `renewable` when every machine of the bay has a wind mode (`WMOD`). Few cases set it: [`assetFor`](/docs/psse/guides/your-own-conventions/) can go by something else.
- Every shunt is a `reactor` for now, capacitors included: the sign in its label tells them apart.

## Names and ids

Bus names lose the voltage at their end (`EXAMPLE 400`, `EXAMPLE_400`), also when the 12 characters PSS/E allows cut it short, and that is the `substation`. The diagram's name adds the voltage back: `EXAMPLE 400`. When two diagrams would share a name, each gets its bus number.

**Ids come from bus numbers and circuits**, never from the order of the file: `psse/1` for a diagram, `br/1-3-1` for a branch, `tr/1-2-1` for a transformer. A later version of the same case gives the same ids, so you can compare two of them, or keep notes on a substation.

## Placement

A case rarely says where anything is, so boxes are placed by what joins them, with core's [`arrangeByLinks`](@core#arrangeByLinks): linked substations close together, separate networks apart. When every diagram has coordinates (a `.rawx` file with substation data), the map decides instead.

If you draw the grid with your own [`CompositeLayoutEngine`](@core#CompositeLayoutEngine), pass it as `engine`: boxes are placed by the size it gives them.
