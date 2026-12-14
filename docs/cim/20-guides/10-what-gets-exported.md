---
title: What gets exported
description: How diagrams, bus bars, bays and feeders map to CIM equipment, containers and connectivity in a CGMES EQ file.
---

A diagram is bay-level: bus bars, bays (positions) and the connections between them. A CGMES EQ file is device-level: every switch and instrument transformer, with its terminals and the nodes joining them. [`toCim`](@cim#toCim) bridges the two with [bay templates](/docs/cim/guides/bay-templates/).

## Containers

| In the diagrams                                                     | In CIM                                                                                                  |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Diagrams sharing `meta.substation` (or the children of a composite) | One `Substation`, in a `SubGeographicalRegion` of a `GeographicalRegion` (named by the `region` option) |
| A diagram, with `meta.voltageKv`                                    | A `VoltageLevel`, plus one `BaseVoltage` per kV value, shared across the export                         |
| A position                                                          | A `Bay` in that voltage level                                                                           |

Name diagrams one per voltage level: the translator expects each diagram to hold one level, as a substation is usually drawn.

## Bus bars and bays

- Each **bus bar** is a `BusbarSection` with one terminal on its own `ConnectivityNode`.
- Each **bay** becomes a series path from its bar to its outgoing node: a bus disconnector per bar it connects to (a double-busbar bay gets two), then the template's chain (breaker, line disconnector…), with a `ConnectivityNode` between consecutive devices. Every device has two terminals, bus side first.
- **Instrument transformers and surge arresters** (`CurrentTransformer`, `PotentialTransformer`, `SurgeArrester`) are associated to a terminal, outside the topology, as CGMES models them.
- **Earthing switches** are `GroundDisconnector`s with one terminal on a bay node, normally open.
- A **coupler** bay joins its two bars: bus disconnector, breaker, then a second bus disconnector onto the other bar.
- A position whose `state` is `open` exports with its breaker's `Switch.normalOpen` set.

## Feeders

A feeder is a connection with an external end. Its equipment's first terminal sits on the bay's outgoing node.

| Feeder asset                   | CIM class                               | Notes                                                                                                                                                                                                            |
| ------------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `line`                         | `ACLineSegment`, in a `Line`            | Two diagrams with the same feeder id are the two ends of one line, each end a terminal in its own substation.                                                                                                    |
| `transformer`, `transformer3w` | `PowerTransformer`, in the `Substation` | One `PowerTransformerEnd` per voltage level that carries the feeder id, numbered from the highest voltage. A three-winding transformer picks up its third end from the diagram whose feeder id is its branch id. |
| `reactor`                      | `LinearShuntCompensator`                |                                                                                                                                                                                                                  |
| `machine`                      | `SynchronousMachine`                    |                                                                                                                                                                                                                  |
| `demand`                       | `EnergyConsumer`                        |                                                                                                                                                                                                                  |
| `renewable`, `storage`         | `PowerElectronicsConnection`            |                                                                                                                                                                                                                  |

[`DEFAULT_FEEDER_CLASSES`](@cim#DEFAULT_FEEDER_CLASSES) holds this table. Change a class for every feeder of a kind with the `classFor` option, or for one feeder with its `data.cim.cls`:

```ts
const { graph } = toCim(diagrams, {
  classFor: (asset) => (asset === 'machine' ? 'AsynchronousMachine' : undefined) // undefined: keep the default
});
```

## Names

Each object's `IdentifiedObject.name` comes from the diagram: a bay is named by its position's label, and its devices by the label and their role (`L1.breaker`, `L1.busDisconnector.B1`). Extra names, such as reference-designation codes (IEC 81346), are CIM `Name`s of a `NameType`. Add them per element in [`data.cim.names`](/docs/cim/guides/the-data-cim-namespace/), or for every object with the `names` option:

```ts
const { graph } = toCim(diagrams, {
  names: ({ object, source }) =>
    object.cls === 'Bay' && source?.elementId ? [{ type: 'Asset code', name: `EX-${source.elementId}` }] : undefined
});
```

## Beyond the equipment

The EQ file is the equipment. Options add the other profiles, each in a file of its own that depends on it:

- [Switching state](/docs/cim/guides/switching-state/) (SSH): whether each switch is open now.
- [Diagram layout and locations](/docs/cim/guides/diagram-layout-and-locations/) (DL, GL): the drawing and the map.
- [Assets](/docs/cim/guides/assets/): the physical units installed.

## What isn't mapped

Breaker-and-a-half diameters (bays wired to each other), bus sections (bars wired to each other) and phases other than `ABC` are not in the first version. They come back as [issues](/docs/cim/reference/issue-codes/), and the rest of the diagram still exports.
