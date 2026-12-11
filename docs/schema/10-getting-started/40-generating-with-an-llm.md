---
title: Generating files with an LLM
description: Have a language model write SLD diagram files from a description or a drawing, then validate them and feed the errors back until the file loads.
llms: small
---

A diagram file is small and regular, so a language model can write one from a description, a photo of a drawing or a table of bays. Tell it the format, validate what it writes, and hand the errors back: each one names a rule and points at the field.

> [!TIP] Give the model `https://adrisanchu.github.io/sld-kit/llms-small.txt`: this page, the format and every rule, in one file. In JavaScript, a [`buildDocument`](/docs/core/guides/generating-with-an-llm/) spec is shorter still.

## The mental model

- **No pixels.** A diagram is a grid of rows and columns, and the renderer draws it.
- **A bus bar owns a whole row.** It spans every column, and nothing else sits on its row.
- **A position (a bay) fills one cell** at `(row, col)`, beside or between the bars.
- **Connections join ids.** A wire is a `connection` element. Its `from` and `to` name other elements, or describe an `external` asset that leaves the drawing (a line, a transformer, …).

A diagram is therefore: the bars, the positions next to them, a connection from each position to every bar it touches, and a connection from a position to every asset that leaves.

## What to ask for

A JSON object that matches `https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json`, with:

1. `"version": 2`, a `meta` with a non-empty `id` and a `name`, and a `grid` whose `rows` and `cols` fit every element.
2. One `busbar` per bar, each on its own row.
3. One `position` per bay, never on a bar's row, with a [default `type`](@schema#DEFAULT_POSITION_TYPES) when one fits.
4. A connection from each position to each bar it touches, and one from a position to each asset leaving the diagram.
5. A unique `id` on every element, and a `label` on every element (`""` is fine for connections).

It may leave these out:

| Field                                                    | When omitted                |
| -------------------------------------------------------- | --------------------------- |
| `tap` and `side` on an endpoint, `direction` on an asset | The layout derives them     |
| `colSpan`                                                | 1                           |
| `subElements`                                            | `[]`                        |
| `state`                                                  | Closed                      |
| `meta.createdAt`, `meta.updatedAt`                       | The time the file is loaded |

### Position types and assets

A position's `type` and the asset its feeder points to are separate fields. The [external-typed positions](@schema#EXTERNAL_POSITION_TYPES) (`line`, `transformer`, `renewable`, `storage`, `demand`, `reactor`, `machine`) usually feed an asset of the same name. `coupler`, `central` and `reserve` feed nothing: a coupler joins two bars. A three-winding transformer is a `transformer` position whose feeder asset is `transformer3w`, with a `branch` for the third winding.

## Example: one bus bar

> Example 220 kV has one bus bar, BB1. Two line bays, L1 and L2, feed FEEDER NORTH and FEEDER SOUTH; L2 is open. A transformer bay, T1, steps down to 66 kV.

```json
{
  "version": 2,
  "meta": { "id": "example-220", "name": "Example 220 kV", "voltageKv": 220 },
  "grid": { "rows": 2, "cols": 3 },
  "elements": [
    { "id": "bb1", "kind": "busbar", "label": "BB1", "row": 0 },
    { "id": "l1", "kind": "position", "label": "L1", "type": "line", "row": 1, "col": 0 },
    { "id": "l2", "kind": "position", "label": "L2", "type": "line", "row": 1, "col": 1, "state": "open" },
    { "id": "t1", "kind": "position", "label": "T1", "type": "transformer", "row": 1, "col": 2 },
    {
      "id": "c1",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "c2",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l2" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "c3",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "t1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "feeder-north",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l1" },
      "to": { "kind": "external", "asset": "line", "label": "FEEDER NORTH" }
    },
    {
      "id": "feeder-south",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l2" },
      "to": { "kind": "external", "asset": "line", "label": "FEEDER SOUTH" }
    },
    {
      "id": "tr-66",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "t1" },
      "to": { "kind": "external", "asset": "transformer", "label": "66 kV" }
    }
  ]
}
```

The bar takes row 0 and the bays sit on row 1, one per column.

## Example: a double bus bar

> Example 400 kV has two bus bars, BB1 above and BB2 below, joined by coupler CP1. Line bay L1 feeds FEEDER EAST. AT1 is a 400/220/33 kV autotransformer.

```json
{
  "version": 2,
  "meta": { "id": "example-400", "name": "Example 400 kV", "voltageKv": 400 },
  "grid": { "rows": 3, "cols": 3 },
  "elements": [
    { "id": "bb1", "kind": "busbar", "label": "BB1", "row": 0 },
    { "id": "bb2", "kind": "busbar", "label": "BB2", "row": 2 },
    { "id": "cp1", "kind": "position", "label": "CP1", "type": "coupler", "row": 1, "col": 0 },
    { "id": "l1", "kind": "position", "label": "L1", "type": "line", "row": 1, "col": 1 },
    { "id": "at1", "kind": "position", "label": "AT1", "type": "transformer", "row": 1, "col": 2 },
    {
      "id": "c1",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "cp1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "c2",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "cp1" },
      "to": { "kind": "element", "id": "bb2" }
    },
    {
      "id": "c3",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "c4",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l1" },
      "to": { "kind": "element", "id": "bb2" }
    },
    {
      "id": "c5",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "at1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "c6",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "at1" },
      "to": { "kind": "element", "id": "bb2" }
    },
    {
      "id": "feeder-east",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "l1" },
      "to": { "kind": "external", "asset": "line", "label": "FEEDER EAST" }
    },
    {
      "id": "at1-220",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "at1" },
      "to": {
        "kind": "external",
        "asset": "transformer3w",
        "label": "220 kV",
        "branch": { "id": "at1-33", "label": "33 kV" }
      }
    }
  ]
}
```

Every bay sits between the two bars, so each connects to both. The autotransformer is one feeder: the 220 kV winding is its `label`, and the 33 kV winding is its `branch`, whose `id` must also be unique.

## Check, then repair

The JSON Schema catches structure: types, enums, required fields. Some rules need the whole document: unique ids, references to real elements, positions inside the grid and off the bars' rows. [`checkDiagram`](@schema#checkDiagram) runs every rule. In other languages, use the schema and check the rest of the [rule table](/docs/schema/validation/rules/) yourself.

Each error has a code, a JSON Pointer and a message. Hand them back to the model as they are:

```text
D065 /elements/1/row Position l1: shares a row with a bus bar
D090 /elements/2/to/id Connection c1: references missing element bb-1
```

A repair loop in JavaScript, where `send` posts one message in an ongoing conversation with the model and returns its reply:

```ts
/// file: generate.ts
import { checkDiagram, type SldDocumentJson } from '@sld-kit/schema';

export async function generateDiagram(
  description: string,
  send: (message: string) => Promise<string>
): Promise<SldDocumentJson> {
  let reply = await send(`Write an SLD v2 diagram file, JSON only, for: ${description}`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { ok, errors } = checkDiagram(JSON.parse(reply));
    if (ok) return JSON.parse(reply);
    const report = errors.map((e) => `${e.code} ${e.path} ${e.message}`).join('\n');
    reply = await send(`That file breaks these rules. Return the whole corrected file:\n${report}`);
  }
  throw new Error('No valid diagram after 3 attempts');
}
```

In Python, the same loop reports the schema's errors:

```python
/// file: generate.py
import json, urllib.request
from jsonschema import Draft7Validator

validator = Draft7Validator(json.load(urllib.request.urlopen("https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json")))

def problems(doc):
    return ["/" + "/".join(map(str, e.absolute_path)) + " " + e.message for e in validator.iter_errors(doc)]
```

> [!WARNING] A valid file is not necessarily the right diagram. No rule requires a position to be connected, so a missing wire still validates. Render the result and compare it with the source.
