---
title: Bay templates
description: 'A bay template says which devices a bay expands into: the defaults per position type, and how to plug in your own.'
---

A diagram draws a bay as one box. On export, its **bay template** expands it into devices: the switches in series from the bus bar to the outgoing node, the instrument transformers hanging off their terminals, and the earthing switches on its nodes.

```text
bar node ─[bus switch]─ N1 ─[chain[0]]─ N2 ─[chain[1]]─ … ─ outgoing node ── feeder
```

## The defaults

[`DEFAULT_BAY_TEMPLATES`](@cim#DEFAULT_BAY_TEMPLATES) has one template per position type. They are deliberately small: they give every bay a valid device chain, not any utility's standard.

| Position type | Chain (bus side first)                                          | On terminals and nodes                                                                                                               |
| ------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `line`        | bus disconnector, breaker, line disconnector                    | current transformer after the breaker; voltage transformer and surge arrester on the line side; earthing switch on the outgoing node |
| `transformer` | bus disconnector, breaker                                       | current transformer after the breaker; surge arrester on the transformer terminal                                                    |
| `coupler`     | bus disconnector, breaker, bus disconnector onto the second bar | current transformer after the breaker                                                                                                |
| `reserve`     | nothing: the bay's node sits on the bar                         |                                                                                                                                      |
| anything else | bus disconnector, breaker                                       | current transformer after the breaker                                                                                                |

## Your own templates

Pass `bayTemplate`: it gets each position with its bars and feeders, and returns a template, or `undefined` to use the default.

```ts
import { toCim, DEFAULT_BAY_TEMPLATES, type BayTemplateFn } from '@sld-kit/cim';

// Our line bays also get an earthing switch on the bus side of the breaker.
const bayTemplate: BayTemplateFn = (position) =>
  position.type === 'line'
    ? {
        ...DEFAULT_BAY_TEMPLATES.line,
        earthing: [
          { role: 'busEarthingSwitch', at: 'first' },
          { role: 'earthingSwitch', at: 'outgoing' }
        ]
      }
    : undefined;

const { graph } = toCim(diagrams, { bayTemplate });
```

A [`BayTemplate`](@cim#BayTemplate) has:

- `busSwitch`: the switch created once per connected bar, on the bus side. Its role gets the bar id appended (`busDisconnector:b1`). `null` puts the bay's first node directly on the bar.
- `chain`: the series devices after it, each a `role` and a class (`Breaker`, `Disconnector`, `LoadBreakSwitch`, `Fuse`…), optionally `normalOpen`. The first `Breaker` follows the position's `state`.
- `auxiliary`: instrument transformers and surge arresters, each at a terminal: `{ device: 'breaker', terminal: 2 }`, or `{ feeder: true }` for the feeder equipment's terminal.
- `earthing`: one-terminal earthing devices on the `first` node (after the bus switches) or the `outgoing` one.
- `coupler: true`: the outgoing node joins the second bar through another bus switch.

The context also carries the document, so a template can depend on the voltage (`ctx.doc.meta.voltageKv`) or on anything you store in `data`.

## Roles are identities

A device's **role** is its name within the bay. It names the device in the file (`L1.lineDisconnector`), keys its overrides in [`data.cim.devices`](/docs/cim/guides/the-data-cim-namespace/), and seeds its [mRID](/docs/cim/guides/identity/). Keep roles stable once files are shared: renaming a role gives the device a new identity. Adding or removing a device leaves the others' identities alone.

If a template anchors equipment on a role that isn't in its chain, the equipment is skipped and reported as [`CIM014`](/docs/cim/reference/issue-codes/).

## Templates on import

The import recognises bays by the same templates: it tries the templates of several position types against each bay's devices and keeps the best fit (see [Importing CIM](/docs/cim/guides/importing-cim/)). Pass the `bayTemplate` you export with to [`fromCim`](@cim#fromCim) too. A template function sees the position type it is tried for, its `data.cim.names` and the bus bars; one that reads more of the position or the document may choose differently on import.
