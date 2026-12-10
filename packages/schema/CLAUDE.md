# @sld-kit/schema — the file format

The JSON format as its own package, so other languages (Python first) can adopt it: types, validation, rule codes, JSON Schema files, conformance fixtures. **Zero runtime deps, ESM-only, Node ≥ 20.** Core depends on it and re-exports all of it; nothing format-related is ever _defined_ in core.

```bash
pnpm --filter @sld-kit/schema test          # codes, conformance suite, JSON Schema (Ajv), drift
pnpm --filter @sld-kit/schema gen:schema    # regenerate schema/*.schema.json after changing a type
pnpm --filter @sld-kit/schema verify:pack   # build + publint + attw
```

## Rules of the format

- **Validation** is hand-rolled structural checking (`src/diagram/validate.ts`, `src/composite/validate.ts`) with a migration registry keyed by _from_ version (`registerDiagramMigration`). Diagrams are **version 2** (v1 upgrades transparently); composites are **version 2**, on their own timeline.
- **Errors.** `SldParseError` carries an English, user-presentable message (unchanged across releases: tests and apps match on it), a stable `code` (`D###` / `C###`) and a JSON Pointer `path`. Every `fail()` in a validator must pass a code from the catalogue in `src/rules.ts` (TypeScript rejects an unknown one).
- **Rules.** `DIAGRAM_RULES` / `COMPOSITE_RULES` list every check. `structural: true` = the JSON Schema files also enforce it; `false` = semantic (needs the whole document). Tests hold the flag honest both ways: Ajv must reject structural breakage and accept semantic-only breakage.
- **JSON Schema** (`schema/*.v2.schema.json`) is **generated** from the types by `scripts/build-schema.ts`; constraints come from JSDoc tags on the types (`@minLength 1`, `@asType integer`, `@minimum`, `@minItems`). Commit the regenerated files: `schemaDrift.test.ts` fails otherwise. `$id`s point at `https://adrisanchu.github.io/sld-kit/schema/…`, served by the docs site.
- **Open types.** `PositionType` (and `CompositeLineKind`, `LineRouting`) are `(defaults) | (string & {})`: any non-empty string is accepted, the defaults seed autocompletion. (This is why eslint's `no-empty-object-type` is disabled.)
- **The `data` channel.** Elements, `meta` and composite lines carry optional `data?: unknown`: roundtripped (deep-copied) but **never read**. It must be structured-cloneable (no functions, no `Date`; ISO strings).

## Changing the format

- A new **optional field** = type + JSDoc constraints + `gen:schema`. Not a version bump.
- A new **validation rule** = catalogue entry in `src/rules.ts` + `fail(code, path, …)` + an invalid fixture in `conformance/` with its `manifest.json` entry (a test checks every code has one).
- Anything else (a new required field, a rename, a changed meaning) = version bump + migration + new schema files + fixtures.

The conformance suite stays in the repo, not the npm package (`files` is `dist` + `schema`). User-facing docs for all of this live in `docs/schema/`.
