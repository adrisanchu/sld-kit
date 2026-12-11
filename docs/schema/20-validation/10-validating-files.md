---
title: Validating files
description: Check an SLD file in TypeScript or JavaScript and read its errors, each with a stable rule code and a JSON Pointer to the bad value.
llms: small
---

Validation answers one question: can this file be loaded? It runs every check in the [rule catalogue](/docs/schema/validation/rules/) and reports each problem with a **code**, a **path** and a message.

## Every problem at once

[`checkDiagram`](@schema#checkDiagram) never throws. It returns `ok` and the full list of errors, which is what an editor, an import report or an LLM correcting its own output needs:

```ts
import { checkDiagram } from '@sld-kit/schema';

const { ok, errors } = checkDiagram(JSON.parse(text));
for (const e of errors) console.log(e.code, e.path, e.message);
// D090 /elements/2/to/id Connection c1: references missing element ghost
```

Each error is an [`SldParseError`](@schema#SldParseError):

- `code` names the broken rule (`D090`). Codes are stable across releases: match on them, and localise by them.
- `path` is a JSON Pointer to the offending value (`/elements/2/to/id`), so a UI can highlight the exact field. `''` is the whole document.
- `message` is an English, user-presentable sentence.

## Throw on the first problem

[`validateDiagram`](@schema#validateDiagram) throws the first error instead, and returns the **normalised** document when there is none: older versions migrated, read-optional fields filled in (`colSpan`, `subElements`, timestamps), `data` passed through untouched.

```ts
import { validateDiagram, SldParseError } from '@sld-kit/schema';

try {
  const json = validateDiagram(untrusted); // a valid SldDocumentJson
} catch (e) {
  if (e instanceof SldParseError) showError(e.code, e.path, e.message);
}
```

Composites have the same pair: [`checkComposite`](@schema#checkComposite) and [`validateComposite`](@schema#validateComposite). [`detectDocumentKind`](@schema#detectDocumentKind) tells the two kinds apart before you pick one.

> [!TIP] Using `@sld-kit/core`? Its `Serializer.check` / `Serializer.fromJSON` run exactly this validation, then build a live document. Everything on this page is also exported from `@sld-kit/core`.

## Duplicate ids

[`DuplicateIdError`](@schema#DuplicateIdError) extends `SldParseError` and lists the clashing `ids`. Validation reports a duplicate element id as rule `D041`; core throws the same class when code tries to add an element whose id is taken.

## Older versions

Validation upgrades older files step by step before checking them. Version 1 diagrams upgrade to version 2 with no changes, since everything version 2 added is optional. A tool that defines its own migration registers it by the version it upgrades **from**, with [`registerDiagramMigration`](@schema#registerDiagramMigration).
