---
title: Conformance suite
description: Valid and invalid SLD files, each tagged with the rule codes it must produce, that prove an implementation in any language behaves the same.
---

The conformance suite is a folder of files that pins down how an implementation of the format must behave. It lives in the repository, at [`packages/schema/conformance`](https://github.com/adrisanchu/sld-kit/tree/main/packages/schema/conformance): 7 valid files and 65 invalid ones, one per rule.

`manifest.json` lists every file:

```json
{
  "file": "diagram/invalid/D090-endpoint-references-missing-element.json",
  "kind": "diagram",
  "valid": false,
  "codes": ["D090"]
}
```

An implementation conforms when:

- every **valid** file loads with no errors;
- every **invalid** file reports exactly its `codes`, in order;
- its JSON Schema validator, if it uses one, rejects every invalid file that breaks a rule marked structural.

Each invalid file breaks a single rule, and its name starts with that rule's code. A few also trip a follow-on rule (an endpoint with no id also points at no element), which the manifest lists too. The `description` field holds the reference implementation's English messages; other implementations may word theirs differently.

The reference TypeScript implementation runs the suite in its own tests, and checks the JSON Schema files against it with a plain draft-07 validator. Python's `jsonschema` agrees with it on every file.
