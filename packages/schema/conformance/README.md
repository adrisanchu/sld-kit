# SLD format conformance suite

Files that pin down how an implementation of the SLD JSON format must behave,
in any language. `manifest.json` lists every file:

```json
{
  "file": "diagram/invalid/D090-endpoint-references-missing-element.json",
  "kind": "diagram",
  "valid": false,
  "codes": ["D090"]
}
```

- **Valid** files (`*/valid/`) must load with no errors.
- **Invalid** files (`*/invalid/`) must report exactly `codes`, in order. Each
  one breaks a single rule (the file name starts with its code); a few also
  trip a follow-on rule, which is listed too.
- The codes come from the rule catalogue (`DIAGRAM_RULES` / `COMPOSITE_RULES`).
  Rules with `structural: true` are also enforced by the JSON Schema files, so a
  schema validator must reject those files as well; files that break only
  semantic rules are schema-valid.

`description` is informative (it holds the reference implementation's English
messages); implementations may word their messages differently.

The reference TypeScript implementation runs this suite in
`tests/conformance.test.ts`, and checks the JSON Schema files against it with a
plain draft-07 validator in `tests/jsonSchema.test.ts`.

## Adding a case

Add the file, then its manifest entry. Every catalogue rule must have at least
one invalid file; the tests fail otherwise.
