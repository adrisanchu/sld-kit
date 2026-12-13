---
title: Introduction
description: The SLD JSON format stores a single-line diagram as a small, versioned file that any language can read, validate and write.
llms: small
---

`@sld-kit/schema` defines the **SLD JSON format**: how an electrical single-line diagram is stored and shared as a `.json` file. It is the contract every sld-kit tool reads and writes, and it is written so that tools in other languages can adopt it too.

The package holds four things:

- the **document types**: what a diagram or composite file contains, field by field;
- **validators** that report every problem with a stable rule code and the exact location in the file;
- **JSON Schema files** (draft-07) that any JSON Schema validator can check a file against, from Python, Go, C# or anything else;
- a **conformance suite** of valid and invalid files, in the repository, that pins down how an implementation must behave.

## The model in one minute

A diagram stores **no pixel coordinates**. Everything sits on a grid of rows × columns, and a renderer turns that grid into a drawing:

- a **bus bar** occupies a whole row;
- a **position** (a bay: a line, a transformer, a coupler…) sits in one `(row, col)` slot;
- a **connection** joins two elements **by id**, or runs from a position to an **external** asset that leaves the drawing (an overhead line, a transformer winding, a battery…).

```json
/// file: example-400.json
{
  "version": 2,
  "meta": { "id": "example-400", "name": "Example 400 kV" },
  "grid": { "rows": 2, "cols": 1 },
  "elements": [
    { "id": "bb1", "kind": "busbar", "label": "BB1", "row": 0 },
    { "id": "p1", "kind": "position", "label": "L1", "type": "line", "row": 1, "col": 0 },
    {
      "id": "c1",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "p1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "f1",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "p1" },
      "to": { "kind": "external", "asset": "line", "label": "FEEDER A", "direction": "down" }
    }
  ]
}
```

Because the file only says _what_ is connected to _what_, restyling or rescaling a diagram never changes the data. Any element, and the document itself, may also carry an opaque `data` value that tools pass through untouched: ratings, commissioning dates, a [CIM identifier](/docs/cim/guides/the-data-cim-namespace/).

A second document kind, the **composite**, places several diagrams on one canvas by reference. See [Composite files](/docs/schema/getting-started/composite-files/).

## Install

```bash
npm install @sld-kit/schema
```

Using the engine as well? Install [`@sld-kit/core`](/docs/core/) instead: it depends on this package and re-exports all of it, so everything imports from `@sld-kit/core`. Use `@sld-kit/schema` on its own when you only need the format, for example to validate uploads on a server.

Working in another language? You don't need npm at all: the [JSON Schema files](/docs/schema/validation/json-schema/) and the [conformance suite](/docs/schema/validation/conformance-suite/) are plain JSON.

## Next steps

- [Diagram files](/docs/schema/getting-started/diagram-files/): every field of a diagram.
- [Validating files](/docs/schema/validation/validating-files/): checking a file and reading its errors.
- [Rules](/docs/schema/validation/rules/): every check, with its code.
