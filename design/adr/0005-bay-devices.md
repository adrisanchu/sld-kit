# ADR 0005 — Bay devices: drawing what a bay contains

- **Status:** proposed (2026-12-14)
- **Tracking:** #142
- **Builds on:** [ADR 0002](./0002-switch-state.md) (switching state), [ADR 0004](./0004-cim-package.md) D3 (bay templates)

## Context

A `Position` is one box. The CIM export expands it into devices through a bay
template (bus disconnectors, a breaker, a line disconnector, instrument
transformers, an earthing switch), but the canvas never shows them, and a
device can only be described through `data.cim.devices[role]`, keyed by the
template's role names.

Three things now push towards drawing devices:

- **The import already reads them.** `fromCim` recognises a bay's devices
  against the templates and folds what doesn't derive into
  `data.cim.devices`. A file whose bays don't match a template loses devices
  (`CIM042`, `CIM043`).
- **The Diagram Layout places them along the stem.** `toCim({ diagramLayout })`
  gives each template device a point on its bay's box, an approximation of
  where a drawing would put it.
- **State lives on the wrong object.** ADR 0002 put switching state on the
  position, the series result of its devices. With devices drawn, each one
  owns its state, and the position's follows from them.

The format has a placeholder for this: `Position.subElements`
(`{ id, symbol, slot: 'stem-top' | 'stem-bottom', props }`). It is validated
and roundtripped, but nothing renders it, and two slots can't express a chain
of five devices with branches.

## Decision (proposed)

1. **Devices as an ordered model on the position**, replacing `subElements`
   (schema minor: additive, the old field read and migrated):
   - `devices.chain`: series devices from the bus side to the outgoing side,
     each `{ id, kind, role?, state?, label?, data? }`, `kind` an open string
     seeded with `breaker`, `disconnector`, `loadBreakSwitch`, `fuse`;
   - `devices.busSwitches`: one per bus bar the position connects to, keyed by
     the bar id;
   - `devices.branches`: one-terminal devices on a chain node (`earthingSwitch`,
     `surgeArrester`), placed by the node index (`0` = after the bus switches,
     `-1` = outgoing);
   - `devices.instruments`: auxiliary equipment on a device's terminal
     (`currentTransformer`, `voltageTransformer`), by device id and terminal.

   Roles keep the bay-template names, so the CIM mapping stays a lookup.
   `slot` does not survive: a chain index says more.

2. **Migration from `data.cim.devices`.** An `upgradeDevices(doc, templateFor)`
   helper in `@sld-kit/cim` materialises a position's template into
   `devices`, moving each `data.cim.devices[role]` entry onto its device's
   `data.cim`. Files that never upgrade keep exporting through templates:
   `toCim` reads `devices` when present, else the template, so both shapes
   coexist.
3. **State.** A device may carry `state`. `effectiveState(pos)` becomes the
   series rule: open if any chain device (or every bus switch) is open,
   otherwise `pos.state ?? 'closed'`. Validation warns (a new rule code) when
   both `pos.state` and device states are set and disagree. The SSH export
   writes each device's own state; `positionState` (ADR 0006) only applies to
   positions without devices.
4. **Glyphs in core's `SymbolRegistry`.** `device:breaker`, `device:disconnector`,
   `device:earthingSwitch`, `device:currentTransformer`,
   `device:voltageTransformer`, `device:surgeArrester` follow the existing
   `external:*` glyphs. They are Office-safe (presentation attributes only),
   themed through `SldTheme`, and have the same keys in both adapters, which
   stay at parity.
5. **Layout: the box grows only when asked.** By default devices are drawn
   inside today's position box, stacked along its axis (the stem order of the
   chain), so existing diagrams keep their geometry and the SVG golden files
   don't move. A `detailedBays` layout option gives each chain device its own
   band and lengthens the stem, for diagrams meant to be read device by device.
6. **What it changes elsewhere.** The DL export places devices at their drawn
   geometry instead of the stem approximation. `fromCim` builds `devices` for a
   bay that doesn't match any template instead of reporting it (`CIM042`
   becomes rare). The box view keeps drawing positions as boxes.

## Consequences

- **The bay stays the unit of editing.** Commands add and remove positions as
  today; new commands edit a position's devices. A position without devices
  behaves exactly as now.
- **Two shapes for a while.** Template-based and device-based positions
  coexist until a format major drops `data.cim.devices`. Both adapters, the
  validator and the CIM package read both.
- **Parity cost.** Every device glyph and the device editing UI land in both
  adapters together, as `packages/README.md` requires.

## Alternatives considered

- **A position per device.** Each device becomes its own grid element wired in
  series. Rejected: it multiplies rows, breaks the "a column is a bay" reading
  of the grid, and moves CIM's `Bay` grouping into a convention.
- **Templates only, forever.** Keep devices implicit and edit them through
  `data.cim`. Rejected for the long term: there's no way to draw a non-standard
  bay, and the import can't keep what it reads. It stays the default until
  this ADR is implemented.
- **Keep `subElements` with more slots.** Rejected: a slot list can't express
  bus switches per bar, branches on nodes or instruments on terminals.

## Open questions

- Is the device model a `Position` field or a separate element kind referenced
  by the position (easier to address from commands, heavier JSON)?
- Glyph sizes inside the default box: the box is 96 × 60 px, and five devices
  plus labels may not fit without `detailedBays`.
- Should breaker-and-a-half diameters (positions sharing devices) be designed
  here, or wait for bus sections?
