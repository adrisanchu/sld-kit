# @sld-kit/schema

The **SLD JSON format**: how a single-line (electrical) diagram is stored and
shared as a `.json` file. This package is the contract every sld-kit tool reads
and writes, and it is usable from any language:

- **JSON Schema files** (draft-07) for the two document kinds, a diagram and a
  composite;
- a **rule catalogue** with stable codes (`D090`, `C022`, …) for the checks a
  JSON Schema cannot express;
- a [**conformance suite**](https://github.com/adrisanchu/sld-kit/tree/main/packages/schema/conformance) of valid and invalid files, each tagged
  with the codes it must produce (in the repository, not the npm package);
- a zero-dependency **TypeScript implementation**: types, validators and error
  classes. [`@sld-kit/core`](../core) builds on it.

```bash
npm install @sld-kit/schema
```

## The format in one minute

A diagram stores **no pixel coordinates**. Bus bars occupy whole rows of a grid,
positions (bays) sit in `(row, col)` slots, and connections join elements **by
id**. A connection end may instead be an **external** asset (a line or
transformer leaving the diagram). Any element, and the document, may carry an
opaque `data` value that tools pass through untouched.

```json
{
  "version": 2,
  "meta": { "id": "example-400", "name": "Example 400 kV" },
  "grid": { "rows": 2, "cols": 1 },
  "elements": [
    { "id": "bb1", "kind": "busbar", "label": "BB1", "row": 0 },
    { "id": "p1", "kind": "position", "label": "L1", "type": "line", "row": 1, "col": 0 },
    {
      "id": "c1",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "p1" },
      "to": { "kind": "element", "id": "bb1" }
    },
    {
      "id": "f1",
      "kind": "connection",
      "label": "",
      "from": { "kind": "element", "id": "p1" },
      "to": { "kind": "external", "asset": "line", "label": "FEEDER A", "direction": "down" }
    }
  ]
}
```

A **composite** (`"kind": "composite"`) places several diagrams on one canvas by
reference (`libraryId` = a diagram's `meta.id`). Children whose external
connections share an id are linked automatically.

## Generating files with an LLM

Point the model at
[`llms-small.txt`](https://adrisanchu.github.io/sld-kit/llms-small.txt): the
format, every rule and worked examples in one file, sized for a prompt. Then
validate what it writes and send the errors (code, JSON Pointer, message) back
to it. The [guide](https://adrisanchu.github.io/sld-kit/docs/schema/getting-started/generating-with-an-llm/)
shows the loop in JavaScript and Python, and
[`llms.txt`](https://adrisanchu.github.io/sld-kit/llms.txt) indexes the whole
documentation as markdown.

## JSON Schema files

| Document  | Schema `$id`                                                    | In the package                             |
| --------- | --------------------------------------------------------------- | ------------------------------------------ |
| Diagram   | `https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json`   | `@sld-kit/schema/diagram.v2.schema.json`   |
| Composite | `https://adrisanchu.github.io/sld-kit/schema/composite/v2.json` | `@sld-kit/schema/composite.v2.schema.json` |

The schemas are **generated from the TypeScript types**, so they cannot drift
from the reference implementation. They are lenient where readers are:
`colSpan`, `subElements` and the `meta` timestamps may be omitted (defaults
apply), and unknown properties are allowed.

### Python

```python
import json, urllib.request
from jsonschema import Draft7Validator

schema = json.load(urllib.request.urlopen("https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json"))
doc = json.load(open("my-diagram.json"))

for error in Draft7Validator(schema).iter_errors(doc):
    print("/".join(map(str, error.absolute_path)), error.message)
```

### What JSON Schema cannot check

Some rules need the whole document: unique ids, connection ends that name an
existing element, positions inside the grid and off bus-bar rows, a branch only
on a three-winding transformer. Each one has a code, and `structural: false`, in
the rule catalogue (`DIAGRAM_RULES` / `COMPOSITE_RULES`, also published on the
[rules page](https://adrisanchu.github.io/sld-kit/docs/schema/validation/rules/)). An
implementation in another language reports the same codes for the same
problems; the [conformance suite](https://github.com/adrisanchu/sld-kit/tree/main/packages/schema/conformance) shows exactly which.

## TypeScript

```ts
import { checkDiagram, validateDiagram, type SldDocumentJson } from '@sld-kit/schema';

// Every problem at once: ideal for an editor, or an LLM fixing its own output.
const { ok, errors } = checkDiagram(untrusted);
for (const e of errors) console.log(e.code, e.path, e.message);
// D090 /elements/2/to/id Connection c1: references missing element ghost

// Or throw the first problem, and get the normalized JSON back (defaults filled).
const json: SldDocumentJson = validateDiagram(untrusted);
```

- `validateDiagram` / `checkDiagram` and `validateComposite` / `checkComposite`
  validate plain JSON and migrate older versions (`registerDiagramMigration`).
- `SldParseError` carries `code` (a catalogue code) and `path` (a JSON Pointer
  to the offending value). Messages are English; localize by `code`.
  `DuplicateIdError` extends it and lists the clashing `ids`.
- `detectDocumentKind(json)` tells a diagram from a composite.
- The types (`SldDocumentJson`, `CompositeDocumentJson`, `ElementJson`, …) and
  vocabularies (`DEFAULT_POSITION_TYPES`, `EXTERNAL_ASSET_KINDS`, …) are the
  format itself.

To build, edit, lay out or export diagrams in JavaScript, use
[`@sld-kit/core`](../core), which reads and writes this format and re-exports
this whole package: if you use core, import everything from core.

## Versioning

The format version (`version` in each file) is independent of this package's
version. Diagrams and composites are both at **v2**; v1 diagrams upgrade on
load. Adding an optional field is not a format change; anything else bumps the
format version and ships a migration and conformance fixtures.

## Contributing

After changing a type in `src/*/types.ts`, run
`pnpm --filter @sld-kit/schema gen:schema` and commit the regenerated
`schema/*.json` (a test fails otherwise). A new validation rule needs a catalogue
entry in `src/rules.ts` and an invalid fixture in `conformance/`.

## License

MIT © Adrian Sanchez R
