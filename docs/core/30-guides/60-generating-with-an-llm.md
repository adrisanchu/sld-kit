---
title: Generating diagrams with an LLM
description: Have a language model write a short buildDocument spec instead of a whole file, and let core name, wire, size and validate the diagram.
llms: small
---

To write a whole [diagram file](/docs/schema/getting-started/generating-with-an-llm/), a model must mint every id and wire every connection. A [`buildDocument`](@core#buildDocument) spec describes only what a drawing shows: the bars, the columns of bays and the feeders that leave. It is shorter and gives the model fewer ways to be wrong. Core names the positions, wires each column, sizes the grid and validates the result.

## The spec

Ask for a JSON object of this shape ([`BuildDocumentSpec`](@core#BuildDocumentSpec)):

```ts
{
  meta?: { id?: string; name?: string; voltageKv?: number };
  busbars: { label: string; row: number; id?: string }[];
  bays: {
    col: number;
    positions: {
      type: string;          // 'line', 'transformer', 'coupler', …
      row: number;
      label?: string;        // auto-named line-1, line-2, … when omitted
      state?: 'open' | 'closed';
      bars?: string[];       // extra bars to wire to, by id or label
      feeder?: { asset: string; label: string; id?: string; branch?: { label: string; id?: string } };
    }[];
  }[];
}
```

Give the model these rules:

- A bar owns its row. A position never sits on a bar's row.
- In its column, a position connects to its nearest neighbour on each side, a bar or another position. A position between two bars therefore reaches both.
- A bay drawn on one side of a double bus bar lists the farther bar in `bars`.
- `feeder` is what leaves the diagram from that position. Its `asset` is one of `line`, `transformer`, `transformer3w`, `renewable`, `storage`, `demand`, `reactor` or `machine`. Only `transformer3w` takes a `branch`, and it requires one.
- Ids are optional. Set a feeder's `id` when another diagram must link to the same line.

## Examples

The two diagrams from the [file format example](/docs/schema/getting-started/generating-with-an-llm/), as specs. First, one bus bar:

```json
{
  "meta": { "id": "example-220", "name": "Example 220 kV", "voltageKv": 220 },
  "busbars": [{ "label": "BB1", "row": 0 }],
  "bays": [
    {
      "col": 0,
      "positions": [{ "type": "line", "label": "L1", "row": 1, "feeder": { "asset": "line", "label": "FEEDER NORTH" } }]
    },
    {
      "col": 1,
      "positions": [
        {
          "type": "line",
          "label": "L2",
          "row": 1,
          "state": "open",
          "feeder": { "asset": "line", "label": "FEEDER SOUTH" }
        }
      ]
    },
    {
      "col": 2,
      "positions": [
        { "type": "transformer", "label": "T1", "row": 1, "feeder": { "asset": "transformer", "label": "66 kV" } }
      ]
    }
  ]
}
```

Then a double bus bar with a coupler and a three-winding autotransformer:

```json
{
  "meta": { "id": "example-400", "name": "Example 400 kV", "voltageKv": 400 },
  "busbars": [
    { "label": "BB1", "row": 0 },
    { "label": "BB2", "row": 2 }
  ],
  "bays": [
    { "col": 0, "positions": [{ "type": "coupler", "label": "CP1", "row": 1 }] },
    {
      "col": 1,
      "positions": [{ "type": "line", "label": "L1", "row": 1, "feeder": { "asset": "line", "label": "FEEDER EAST" } }]
    },
    {
      "col": 2,
      "positions": [
        {
          "type": "transformer",
          "label": "AT1",
          "row": 1,
          "feeder": { "asset": "transformer3w", "label": "220 kV", "branch": { "label": "33 kV" } }
        }
      ]
    }
  ]
}
```

## Build, then repair

`buildDocument` throws on a spec it can't build. The error is an [`SldParseError`](@core#SldParseError) whose message names the element, such as `buildDocument: position "line-1" references unknown bus bar "BB9"`. For clashing ids it is a [`DuplicateIdError`](@core#DuplicateIdError) that lists every clash at once. Send the message back to the model.

```ts
/// file: generate.ts
import { buildDocument, Serializer, SldParseError, type SldDocumentJson } from '@sld-kit/core';

export async function generateDiagram(
  description: string,
  send: (message: string) => Promise<string>
): Promise<SldDocumentJson> {
  let reply = await send(`Write a buildDocument spec, JSON only, for: ${description}`);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return Serializer.toJSON(buildDocument(JSON.parse(reply)));
    } catch (e) {
      if (!(e instanceof SldParseError || e instanceof SyntaxError)) throw e;
      reply = await send(`That spec failed: ${e.message}. Return the whole corrected spec.`);
    }
  }
  throw new Error('No valid diagram after 3 attempts');
}
```

`send` posts one message in an ongoing conversation with the model and returns its reply. The result is a plain diagram file, ready to save or to load into an editor.

> [!NOTE] The spec covers what most drawings show. Breaker-and-a-half diameters and taps between positions are in [Authoring diagrams](/docs/core/guides/authoring/). Anything the spec can't express is still reachable through the element and command API.
