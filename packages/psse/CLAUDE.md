# @sld-kit/psse — PSS/E cases as diagrams

Reads PSS/E cases and turns them into sld-kit documents and a composite grid. **Peer on `@sld-kit/core` only**, no runtime deps; ESM-only, Node ≥ 20. Design: `design/adr/0008-psse-package.md`. Work in progress: #159.

```bash
pnpm --filter @sld-kit/psse test           # vitest
pnpm --filter @sld-kit/psse build          # tsup → dist
pnpm --filter @sld-kit/psse verify:pack    # build + publint + attw (esm-only profile)
pnpm --filter @sld-kit/psse gen:fixtures   # rewrite tests/fixtures (after changing scripts/gen-case.mjs)
```

Build core (and schema) first if `@sld-kit/core` can't be resolved.

## Invariants

- **One model, any format.** A reader turns bytes into a `PsseCase` (`src/model/case.ts`); nothing after it knows the format. A section a reader doesn't read goes in `notRead`: an empty list always means the case has none.
- **Text formats only: `.raw` and `.rawx`,** the ones PSS/E exports for exchange. Don't add a reader for a closed format.
- **The reader has its own subpath.** The index never imports it.
- **Core stays untouched.** PSS/E names and types live here; `data.psse` is this package's namespace, and core never reads it.
- **Invented data only.** Fixtures, tests, docs and examples come from `scripts/gen-case.mjs`, or are made up in the test. Never commit a case from anywhere else, nor names or values taken from one. `.gitignore` blocks PSS/E files outside `tests/fixtures`.
- **The fixtures are the generator's output** (`tests/fixtures.test.ts` compares the bytes).
- **No utility policy.** Bus number ranges, circuit codes and naming habits belong to the consumer, passed in through hooks.
- **Codes, not text.** Issues carry a stable code; apps label them.
