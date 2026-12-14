---
title: Switching state
description: 'Export whether each switch is open now (CGMES SSH), choose what a position state means, and read it back.'
---

A position's [`state`](/docs/schema/getting-started/diagram-files/) (`open`, or closed when absent) is exported on the bay's breaker. CIM has two places for it:

- **The normal state** (EQ): `Switch.normalOpen`, how the bay is meant to be operated.
- **The current state** (SSH, the steady-state hypothesis): `Switch.open`, how it is right now.

`positionState` chooses which one `state` stands for:

| `positionState`    | EQ `Switch.normalOpen` of the breaker | SSH `Switch.open` of the breaker |
| ------------------ | ------------------------------------- | -------------------------------- |
| `normal` (default) | `state`                               | its normal state                 |
| `current`          | the template's default                | `state`                          |
| `both`             | `state`                               | `state`                          |

```ts
import { toCim } from '@sld-kit/cim';
import { toCgmesFiles } from '@sld-kit/cim/rdf';

const { graph } = toCim(diagrams, { positionState: 'current' }); // `current` and `both` turn SSH on
const [eq, ssh] = toCgmesFiles(graph, { created: '2026-01-01T00:00:00Z' });
```

With `ssh: true` (implied by `current` and `both`), every switch gets a `Switch.open` and every terminal `ACDCTerminal.connected = true`. Switches other than the breaker are open when they are normally open (earthing switches are), unless their [`data.cim.devices`](/docs/cim/guides/the-data-cim-namespace/) attributes say otherwise:

```json
{ "cim": { "devices": { "lineDisconnector": { "attrs": { "Switch.open": true } } } } }
```

The SSH file only extends objects of the EQ file (`rdf:about`), and names the EQ file it depends on. The EQ file is the same with or without it.

## Reading it back

Pass the same `positionState` to [`fromCim`](@cim#fromCim):

- `normal` reads the breaker's `Switch.normalOpen`;
- `current` reads its `Switch.open`, falling back to the normal state when the file has no SSH;
- `both` reads the current state, and reports `CIM049` when the two disagree.

Other switches' current states come back in `data.cim.devices` when they differ from the normal state. Values a diagram can't hold, such as a terminal that isn't connected, are reported (`CIM047`).
