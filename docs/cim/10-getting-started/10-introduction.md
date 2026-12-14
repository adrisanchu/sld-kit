---
title: Introduction
description: '@sld-kit/cim exchanges single-line diagrams as CIM: CGMES 3.0 files out (equipment, state, layout, locations, assets) and back in.'
---

`@sld-kit/cim` connects your diagrams to tools that speak **CIM** (IEC 61970 / 61968), the standard utilities use to exchange the electrical model of a grid. It exports one or more diagrams, or a composite, as **CGMES 3.0 files**, and reads CGMES files back into diagrams:

- **EQ (equipment):** every bus bar, bay, switch, instrument transformer, line and transformer, as a CIM object with a permanent identity, connected the way the diagram connects them.
- **SSH (switching state):** whether each switch is open now.
- **DL (diagram layout):** where the drawing places each object.
- **GL (locations):** where each substation is on the map.
- **Assets (IEC 61968):** the physical unit installed in each piece of equipment.

```bash
npm install @sld-kit/core @sld-kit/cim
```

It is an opt-in package next to the adapters: a peer of [`@sld-kit/core`](/docs/core/), ESM-only, for Node ≥ 20 and the browser. Nothing changes for projects that don't install it.

## How the pieces fit

```text
             toCim / compositeToCim                toCgmesXml / toCgmesFiles
diagrams ──────────────────────────▶ CimGraph ───────────────────────────▶ CGMES files
         ◀──────────────────────────          ◀───────────────────────────
                    fromCim                          fromCgmesXml
```

- **Three entry points.** `@sld-kit/cim` holds the translators both ways and the CIM graph; `@sld-kit/cim/rdf` writes RDF/XML; `@sld-kit/cim/read` reads it. Only the reader has a dependency (an XML parser), so an app that only exports never loads it. The graph is plain data you can inspect, test or post-process.
- **Bays become devices.** A diagram draws a bay as one box, but CIM needs every device inside it. [Bay templates](/docs/cim/guides/bay-templates/) expand each bay into its bus disconnector, breaker, instrument transformers and so on, and the import recognises bays by the same templates.
- **Identity is stable.** Exporting the same diagrams twice gives the same file, and importing a file sld-kit wrote gives back diagrams that export to the same file. See [Identity](/docs/cim/guides/identity/).
- **Problems are reported, not guessed.** Anything that can't be mapped comes back as an [issue with a stable code](/docs/cim/reference/issue-codes/), never as an exception.

## What this version covers

- Export: containment (`Substation`, `VoltageLevel`, `Bay`), connectivity (`Terminal`, `ConnectivityNode`), switches, instrument transformers, lines, transformers and other feeder equipment, extra names, switching state, the diagram layout, substation locations and assets. [What gets exported](/docs/cim/guides/what-gets-exported/) lists the mapping.
- Import: CGMES 3.0 and 2.4 files into one diagram per voltage level and a composite per substation, placed as the file's layout draws them. See [Importing CIM](/docs/cim/guides/importing-cim/).

Not yet: drawing each device of a bay, breaker-and-a-half diameters, bus sections, phases other than `ABC`, and equipment that a file keeps outside any bay (reported on import).

## Next steps

- [Quickstart](/docs/cim/getting-started/quickstart/): export two voltage levels and read them back.
- [The `data.cim` namespace](/docs/cim/guides/the-data-cim-namespace/): attach CIM classes, attributes, names and assets to a diagram.
