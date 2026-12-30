---
title: Introduction
description: '@sld-kit/psse opens PSS/E cases (.raw, .rawx) as single-line diagrams: one per voltage level, and a grid that joins them.'
---

`@sld-kit/psse` turns a **PSS/E case** into diagrams. Planners keep their networks as cases: buses, lines, transformers, loads and generators, with no drawing. This package draws them:

- **A diagram per voltage level**, with its bus bars, a bay for every line, transformer and piece of equipment, and what is out of service shown open.
- **A grid**: a [composite](/docs/core/guides/composite-diagrams/) with every diagram as a box, placed by what joins them and connected by the case's lines and transformers.

```bash
npm install @sld-kit/core @sld-kit/psse
```

It is an opt-in package next to the adapters: a peer of [`@sld-kit/core`](/docs/core/) with no other dependency, ESM-only, for Node ≥ 20 and the browser.

## How the pieces fit

```text
                readRaw                 fromPsse
.raw / .rawx ─────────────▶ PsseCase ─────────────▶ documents + grid
```

- **Two entry points.** `@sld-kit/psse/raw` reads files; `@sld-kit/psse` holds the case model and the conversion. An app that builds its own [`PsseCase`](@psse#PsseCase), from a database for example, never loads the reader.
- **The case is plain data** you can inspect, filter or change before converting it.
- **Problems are reported, not guessed.** Both steps return [issues with a stable code](/docs/psse/reference/issue-codes/) and never throw on content.

## What this version covers

- **Formats:** `.raw` revisions 33 to 35, and `.rawx`. Revision 35 is checked on files saved by PSS/E; 33 and 34 follow published descriptions, so [tell us](https://github.com/adrisanchu/sld-kit/issues) if one reads wrong. Revisions 31, 32 and later than 35 are read like the nearest one, with a warning. To open a case kept in another format, export it as `.raw` from PSS/E first.
- **Records:** buses, loads, shunts, machines, lines, transformers of two and three windings, switching devices, areas, zones and owners. DC lines, FACTS devices, induction machines and GNE devices are reported, not drawn.

It only imports: it doesn't write PSS/E files. The diagrams are ordinary ones, so [`@sld-kit/cim`](/docs/cim/), installed separately, can [export them as CIM](/docs/psse/getting-started/quickstart/#from-pss-e-to-cim).

> [!NOTE]
> A case is a bus-branch model: it doesn't say which breakers and bays a substation has. The diagrams show what connects to each bus, not how the substation is built.

PSS/E is a trademark of its owner. This project is not affiliated with, or endorsed by, the makers of PSS/E.

## Next steps

- [Quickstart](/docs/psse/getting-started/quickstart/): from a small case to a drawing.
- [What gets imported](/docs/psse/guides/what-gets-imported/): how buses become diagrams.
- **[Try it in the browser](/box/):** in the box view, open Edit and click the network icon. Your file stays on your computer.
