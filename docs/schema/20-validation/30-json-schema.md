---
title: JSON Schema
description: Validate SLD files from Python, Go or any language with the published draft-07 JSON Schema files, and learn what they check.
---

The format ships as two **JSON Schema** files (draft-07), so any language with a JSON Schema validator can check a file without sld-kit's code:

| Document  | `$id`                                                           | In the npm package                         |
| --------- | --------------------------------------------------------------- | ------------------------------------------ |
| Diagram   | `https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json`   | `@sld-kit/schema/diagram.v2.schema.json`   |
| Composite | `https://adrisanchu.github.io/sld-kit/schema/composite/v2.json` | `@sld-kit/schema/composite.v2.schema.json` |

Each `$id` is a real URL: the file is served there.

## In your editor

Name the schema in the file and any editor that reads JSON Schema (VS Code, JetBrains IDEs, Zed…) autocompletes and checks it:

```json
{
  "$schema": "https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json",
  "version": 2,
  "meta": { "id": "example-400", "name": "Example 400 kV" },
  "grid": { "rows": 2, "cols": 1 },
  "elements": []
}
```

Readers ignore the extra property. In VS Code, the [SLD Kit extension](/docs/schema/getting-started/vs-code-extension/) adds the semantic rules and a live preview.

## Python

```python
/// file: validate.py
import json, urllib.request
from jsonschema import Draft7Validator

schema = json.load(urllib.request.urlopen("https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json"))
doc = json.load(open("my-diagram.json"))

for error in Draft7Validator(schema).iter_errors(doc):
    print("/".join(map(str, error.absolute_path)), error.message)
```

## JavaScript

Inside JavaScript, [`checkDiagram`](@schema#checkDiagram) is usually the better tool: it checks every rule, not only the structural ones. The schema files still help with editors and generic tooling:

```ts
import Ajv from 'ajv';
import schema from '@sld-kit/schema/diagram.v2.schema.json' with { type: 'json' };

const validate = new Ajv().compile(schema);
validate(doc) || console.log(validate.errors);
```

## What the schema checks

The schemas check **structure**: types, enums, required fields, string and array lengths. A file that passes may still break a semantic rule (a duplicate id, a connection to a missing element, a position on a bus-bar row). The [rule catalogue](/docs/schema/validation/rules/) marks which rules each covers.

They are lenient where readers are:

- `colSpan`, `subElements` and the `meta` timestamps may be omitted, as readers fill them in;
- unknown properties are allowed, so a file written by a newer minor version still validates.

The files are **generated from the TypeScript types**, so they can't drift from the reference implementation.
