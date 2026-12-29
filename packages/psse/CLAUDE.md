# @sld-kit/psse — PSS/E cases as diagrams

Reads PSS/E cases and turns them into sld-kit documents and a composite grid. **Peer on `@sld-kit/core` only**, no runtime deps; ESM-only, Node ≥ 20. Design: `design/adr/0008-psse-package.md`. Work in progress: #159.

```bash
pnpm --filter @sld-kit/psse test           # vitest
pnpm --filter @sld-kit/psse build          # tsup → dist
pnpm --filter @sld-kit/psse verify:pack    # build + publint + attw (esm-only profile)
PSSE_CASES=<folder> pnpm --filter @sld-kit/psse test local   # check cases saved by PSS/E (prints counts only)
pnpm --filter @sld-kit/psse gen:fixtures   # rewrite tests/fixtures (after changing scripts/gen-case.mjs)
```

Build core (and schema) first if `@sld-kit/core` can't be resolved.

## Invariants

- **One model, any format.** `readRaw` turns bytes into a `PsseCase` (`src/model/case.ts`); nothing after it knows the format. Data the reader leaves out goes in `notRead`: an empty list always means the case has none.
- **Records first, meaning after.** `read/raw.ts` cuts either format into rows named by `.rawx` field; `read/build.ts` is the only place that interprets them (defaults, statuses, unknown buses). A fix there reaches both formats.
- **Column names win.** From revision 34 PSS/E writes them in `@!` lines: `read/columns.ts` uses them when they name every column we expect, else the positions known per revision. Only revision 35 has been checked on files saved by PSS/E; 33 and 34 follow published descriptions.
- **Text formats only: `.raw` and `.rawx`,** the ones PSS/E exports for exchange. Don't add a reader for a closed format.
- **The reader has its own subpath.** The index never imports it.
- **Group first, draw after.** `src/network/group.ts` turns the bus-branch case into levels and connections (couplers, star buses, leaves) and knows nothing about diagrams; `src/translate/fromPsse.ts` draws them. It places and wires elements itself instead of using `buildDocument`, whose column wiring would join bays to bars that aren't theirs.
- **Nothing is lost silently.** Every record of a case ends up in a diagram, a grid line or an issue: `tests/conserved.ts` counts them, on the fixtures and on local cases. A new kind of record must be counted there.
- **Ids are bus numbers and circuits** (`psse/<bus>`, `br/<low>-<high>-<circuit>`, `star/<bus>`), never file order. Changing how one is made breaks whoever compares two versions of a case.
- **Core stays untouched.** PSS/E names and types live here; `data.psse` is this package's namespace, and core never reads it.
- **Invented data only.** Fixtures, tests, docs and examples come from `scripts/gen-case.mjs`, or are made up in the test. Never commit a case from anywhere else, nor names or values taken from one. `.gitignore` blocks PSS/E files outside `tests/fixtures`.
- **The fixtures are the generator's output** (`tests/fixtures.test.ts` compares the bytes).
- **No utility policy.** Bus number ranges, circuit codes and naming habits belong to the consumer, passed in through hooks.
- **Codes, not text.** Issues carry a stable code; apps label them.
