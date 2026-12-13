---
title: Introduction
description: '@sld-kit/cim exports single-line diagrams as CIM: a CGMES 3.0 equipment (EQ) file with stable identities, for grid-model and BIM tools.'
---

`@sld-kit/cim` hands your diagrams to tools that speak **CIM** (IEC 61970 / 61968), the standard utilities use to exchange the electrical model of a grid. It turns one or more diagrams, or a composite, into a **CGMES 3.0 equipment (EQ) file**: every bus bar, bay, switch, instrument transformer, line and transformer as a CIM object with a permanent identity, connected the way the diagram connects them.

```bash
npm install @sld-kit/core @sld-kit/cim
```

It is an opt-in package next to the adapters: a peer of [`@sld-kit/core`](/docs/core/), with no runtime dependencies, ESM-only, for Node ≥ 20 and the browser. Nothing changes for projects that don't install it.

## How the pieces fit

```text
SldDocumentJson[] ──toCim──▶ { graph: CimGraph, issues } ──toCgmesXml──▶ CGMES EQ (RDF/XML)
     composite ──compositeToCim──┘        ▲
                                    bay templates, hooks
```

- **Two entry points.** `@sld-kit/cim` holds the translator and the CIM graph; `@sld-kit/cim/rdf` holds the RDF/XML writer. The graph is plain data you can inspect, test or post-process before writing it.
- **Bays become devices.** A diagram draws a bay as one box, but CIM needs every device inside it. [Bay templates](/docs/cim/guides/bay-templates/) expand each bay into its bus disconnector, breaker, instrument transformers and so on. Generic defaults ship; you can plug in your own.
- **Identity is stable.** Exporting the same diagrams twice gives the same file, so an object keeps its mRID from the moment it is drawn. See [Identity](/docs/cim/guides/identity/).
- **Problems are reported, not guessed.** Anything the translator can't map comes back as an [issue with a stable code](/docs/cim/reference/issue-codes/), never as an exception.

## What the first version covers

The EQ (equipment) profile: containment (`Substation`, `VoltageLevel`, `Bay`), connectivity (`Terminal`, `ConnectivityNode`), switches, instrument transformers, lines, transformers and other feeder equipment, and extra names such as reference-designation codes. [What gets exported](/docs/cim/guides/what-gets-exported/) lists the mapping.

Not yet: the diagram layout (DL) profile, reading CIM files back into diagrams, the IEC 61968 asset side, switching state (SSH), breaker-and-a-half diameters, bus sections, and phases other than `ABC`.

## Next steps

- [Quickstart](/docs/cim/getting-started/quickstart/): export two voltage levels as an EQ file.
- [The `data.cim` namespace](/docs/cim/guides/the-data-cim-namespace/): attach CIM classes, attributes and names to a diagram.
