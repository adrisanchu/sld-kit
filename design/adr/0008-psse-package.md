# ADR 0008 — PSS/E cases open through `@sld-kit/psse`

- **Status:** accepted (2026-12-29)
- **Builds on:** [ADR 0004](./0004-cim-package.md), whose package shape it follows
- **Tracking:** #159

## Context

Planners keep their networks as PSS/E cases, and exchange them as `.raw` (text)
or `.rawx` (the same data as JSON). A case has what a grid of diagrams needs,
namely buses with a voltage, lines, transformers and circuit ids, so it should
open directly in the box view.

A case differs from the CIM models `@sld-kit/cim` reads:

- **It is bus-branch.** There are buses and what joins them, but no bays,
  switches or drawing. A substation is only implied, by names and by the
  branches between its buses.
- **It rarely has coordinates.**

## Decision

1. **A separate package, `@sld-kit/psse`, peer on `@sld-kit/core` only,** next to
   `cim`. ADR 0004 left a shared parsers package to be revisited when a second
   interchange format appeared. It still doesn't fit: the two formats share no
   code or dependency, and few apps need both.
2. **One model between reader and translator.** The reader returns a
   `PsseCase` for either format, and the translator (`fromPsse`) only knows that. What the reader
   doesn't read is listed in the case (`notRead`), so "none in the case" and
   "not read" never look the same.
3. **Text exchange formats only:** `.raw` and `.rawx`, read by
   `@sld-kit/psse/raw`. They are what PSS/E exports for other tools, and what
   other open-source tools read. Closed formats are out: a case kept in one has
   to be exported from PSS/E first.
4. **Import only.** PSS/E stays the owner of the case.
5. **A diagram is a voltage level.** Two buses share a diagram when they have
   the same name and base voltage **and** a zero-impedance branch joins them,
   or when a switching device does. Impedance alone isn't enough, because
   planned lines between substations often carry a tiny placeholder reactance.
6. **Small leaf buses fold into their parent.** A bus that only has
   transformers to one bus of a higher voltage, typically a generator's or a
   load's, becomes a bay there. An option turns it off.
7. **A star bus is a transformer.** Many cases model a transformer as two or three
   two-winding ones around a bus of 1 kV or less. They are drawn as the one
   transformer they stand for. A bus like that with a load or generator on it is a
   real one.
8. **The grid has real lines,** not only the automatic links between shared
   feeder ids: the circuit, ratings and status belong to the line.
9. **Placement from the connections,** as a generic helper in core, since other
   grids without coordinates need it too.
10. **Policy in hooks.** Naming habits, bus number ranges, circuit codes and
    which machines count as renewable belong to the consumer.

## Consequences

- **Core learns nothing about PSS/E.** `data.psse` is this package's namespace.
- **Bays are synthesised,** one per branch end or kind of equipment. The detail
  view shows what connects to a bus, not how the substation is really built.
- **A case can reach CIM.** `fromPsse` returns ordinary documents, so `toCim`
  exports them.
