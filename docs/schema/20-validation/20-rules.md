---
title: Rules
description: Every check an SLD diagram or composite file must pass, each with a stable code, and which ones the JSON Schema files also enforce.
llms: small
---

Every validation error names one of these rules by its code. Codes never change meaning once published, so a tool can match on them and translate them. An implementation in another language reports the same codes for the same problems; the [conformance suite](/docs/schema/validation/conformance-suite/) shows exactly which.

The last column says whether the [JSON Schema files](/docs/schema/validation/json-schema/) enforce the rule too. Rules marked **No** need the whole document (unique ids, references between elements, positions inside the grid), so a JSON Schema validator alone cannot catch them.

The same catalogue is available in code as [`DIAGRAM_RULES`](@schema#DIAGRAM_RULES) and [`COMPOSITE_RULES`](@schema#COMPOSITE_RULES).

## Diagram rules

> RULES: diagram

## Composite rules

> RULES: composite
