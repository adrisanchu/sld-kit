---
title: Assets
description: 'Export the physical unit installed in each piece of equipment (IEC 61968): serial number, catalogue model, manufacturer and lifecycle dates.'
---

The equipment model (EQ) says what a function is: a breaker on this bay. The asset side (IEC 61968) says which physical unit does it: serial number, catalogue model, manufacturer, when it was installed. Keeping them apart lets a unit be replaced without changing the function's identity, its containment or its connections.

Set `data.cim.asset` on a bus bar, a position or a feeder, or `data.cim.devices[role].asset` for a device of a bay:

```json
{
  "cim": {
    "devices": {
      "breaker": {
        "asset": {
          "serialNumber": "SN-1001",
          "lifecycleState": "inService",
          "lifecycle": { "manufacturedDate": "2023-11-02" },
          "model": { "manufacturer": "Example Switchgear", "modelNumber": "XB-400", "modelVersion": "2" },
          "info": { "cls": "SwitchInfo", "attrs": { "SwitchInfo.ratedCurrent": 4000 } }
        }
      }
    }
  }
}
```

The export writes:

- an `Asset` linked to the breaker (`Asset.PowerSystemResources`), with its serial and lot numbers, type, lifecycle state and lifecycle dates;
- a `ProductAssetModel` and its `Manufacturer`, shared by every unit of the same manufacturer and model number;
- the `info` class (`SwitchInfo`, `PowerTransformerInfo`…) with its attributes.

[`CimAssetData`](@cim#CimAssetData) lists every field. A new serial number gives a new `Asset`, while the breaker and the model stay. An asset set on a role the bay's template doesn't create is reported (`CIM070`).

## Transmission towers

[`compositeToCim`](@cim#compositeToCim) exports each tower of a composite (see [Towers and double circuits](/docs/core/guides/composite-diagrams/#towers-and-double-circuits)) as a `Tower` asset:

- named after the tower's code, with `Structure.height` and `Tower.constructionKind` (`suspension` or `tension`) from its `data.cim` ([`CimTowerData`](@cim#CimTowerData));
- `Asset.PowerSystemResources` lists the `ACLineSegment` of every line through it, so a double-circuit tower names both segments (the property is repeated, once per segment);
- with `diagramLayout`, the composite's diagram places it as one point, where the layout draws it.

Its mRID is a pinned `data.cim.mRID`, else the tower's id when it is a UUID, else one derived from the composite and tower ids. A line through a tower that doesn't join two exported feeders has no segment to list, and is reported (`CIM062`). Towers are export-only for now: importing a file with towers reports them as not kept (`CIM041`).

## Commissioning

An element's `data.sld.commissioning` (`{ date, category }`) feeds its assets: the date becomes their installation date, unless the asset sets one. The categories are yours, so they reach `Asset.lifecycleState` only through a hook:

```ts
const { graph } = toCim(diagrams, {
  assets: { lifecycleState: ({ category }) => (category === 'new' ? 'installed' : undefined) }
});
```

No asset is created from commissioning alone.

## The asset file

CGMES has no profile for the asset side, so the assets go in a file of their own (profile `AS`), with sld-kit's profile URI [`ASSET_PROFILE_URI`](@cim#ASSET_PROFILE_URI). It names the EQ file it depends on. `toCgmesFiles` writes it when there are assets; pass `profiles` to `toCgmesXml` to use another URI. On import, assets come back into `data.cim.asset`.
