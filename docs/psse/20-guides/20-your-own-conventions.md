---
title: Your own conventions
description: 'Teach the import how your cases are written: what names mean, which buses belong together, and what kind of generator an id stands for.'
---

Every utility writes its cases in its own way: a number range for each voltage, a letter in the machine id for the technology, a suffix for a bus section. The package knows none of that. [`fromPsse`](@psse#fromPsse) takes it as hooks:

```ts
import { fromPsse } from '@sld-kit/psse';

const { documents, grid } = fromPsse(psseCase, {
  // Bus names are "EXAMPLE_4", with a digit for the voltage.
  nameOf: (bus) => bus.name.replace(/_\d$/, ''),
  // A circuit id of "BC" always means a bus coupler, whatever the names say.
  sameLevel: (a, b, joint) => 'branch' in joint && joint.branch.circuit === 'BC',
  // Machine ids start with a letter for the technology.
  assetFor: ({ generators }) => (generators.some((g) => /^[WS]/.test(g.id)) ? 'renewable' : undefined)
});
```

## `nameOf`: the substation's name

Gets a bus, returns the name of its substation. The default removes the voltage from the end of the bus name. It decides which buses are sections of one substation, and names the diagrams.

If your names come from a table, by bus number, this is the place to look them up.

## `sameLevel`: which buses are one diagram

Asked for every zero-impedance branch and every switching device between two buses of the same voltage. Return `true` to draw them as two bars of one diagram.

The default is `true` for a switching device, and for a branch when both buses have the same `nameOf`. Your function replaces it, so cover switching devices too if your cases have them:

```ts
sameLevel: (a, b, joint) => 'switchingDevice' in joint || joint.branch.circuit === 'BC';
```

## `assetFor`: what a bay feeds

Asked once per kind of equipment (loads, generators, shunts) of each bus, and once for each [folded bus](/docs/psse/guides/what-gets-imported/) with everything on it. Return an [`ExternalAssetKind`](@schema#ExternalAssetKind), or `undefined` for the default.

It gets the [records themselves](@psse#PsseEquipment), so it can go by id, by name, by size or by a list of your own.

## Before converting

The case is plain data, so anything else can be done to it first. For example, to open one area only, with the lines that leave it left out:

```ts
import type { PsseCase } from '@sld-kit/psse';

function onlyArea(c: PsseCase, area: number): PsseCase {
  const inside = new Set(c.buses.filter((b) => b.area === area).map((b) => b.number));
  const on = <T extends { bus: number }>(list: T[]) => list.filter((record) => inside.has(record.bus));
  const between = <T extends { from: number; to: number }>(list: T[]) =>
    list.filter((record) => inside.has(record.from) && inside.has(record.to));
  return {
    ...c,
    buses: c.buses.filter((b) => inside.has(b.number)),
    loads: on(c.loads),
    generators: on(c.generators),
    fixedShunts: on(c.fixedShunts),
    switchedShunts: on(c.switchedShunts),
    branches: between(c.branches),
    switchingDevices: between(c.switchingDevices),
    transformers: c.transformers.filter((t) => t.windings.every((w) => inside.has(w.bus)))
  };
}
```

> [!WARNING]
> `fromPsse` expects every record to name a bus the case has, as `readRaw` guarantees. When you remove buses, remove what hangs from them too.
