# @sld-kit/psse

Opens PSS/E cases as single-line diagrams built with
[`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core): one diagram per
voltage level, and a grid that joins them with their lines and transformers.

```bash
npm install @sld-kit/core @sld-kit/psse
```

```ts
import { fromPsse } from '@sld-kit/psse';
import { readRaw } from '@sld-kit/psse/raw';

// The bytes of a .raw or .rawx file: the content says which.
const read = readRaw(await file.arrayBuffer());
if (!read.case) throw new Error(read.issues[0].code); // e.g. PSSE001: not a PSS/E case

const { documents, grid, issues } = fromPsse(read.case);
```

`documents` has one diagram per voltage level, and `grid` is a composite of all
of them as boxes, placed by what joins them and joined by the case's lines and
transformers.

## What you get

| In the case                                                       | In the diagrams                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| Buses of one name and voltage joined by a zero-impedance branch   | One diagram, with a bar per bus and a coupler between them         |
| Buses joined by a switching device                                | The same                                                           |
| Any other bus                                                     | A diagram of its own                                               |
| A line or transformer                                             | A bay at each end, and a line on the grid                          |
| Transformers around a star bus (1 kV or less)                     | One transformer, of two or three windings                          |
| Loads, generators and shunts                                      | One bay per kind on their bus, with what they add up to            |
| A small bus with only transformers to one bus of a higher voltage | A bay of that bus. `foldLeaves: false` draws it as a diagram       |
| Out of service                                                    | An open bay                                                        |
| Areas, zones, impedances, ratings…                                | `data.psse` on the diagram, bar, bay or line (`psseData` reads it) |

A case has no bays or switches, so the diagrams show what connects to each bus,
not how the substation is built. Your own conventions go in hooks: `nameOf`,
`sameLevel` and `assetFor` (which machines are renewable, for example).

Ids come from bus numbers and circuits, so a later version of a case keeps them.

## What it reads

| Format  | What it is                   | Revisions                                                     |
| ------- | ---------------------------- | ------------------------------------------------------------- |
| `.raw`  | PSS/E's text exchange format | 33, 34 and 35 (31, 32 and later ones are read with a warning) |
| `.rawx` | The same data as JSON        | 35                                                            |

Buses, loads, shunts, machines, lines, transformers, switching devices, areas,
zones and owners are read, plus a `.rawx` file's substations. Sections with
other data (DC lines, FACTS devices…) are listed in `notRead`. Problems come
back as coded issues (`PSSE_ISSUES`), never thrown.

To open a case kept in another format, export it as `.raw` from PSS/E first.

Import only: it doesn't write PSS/E files.

## Documentation

The guides and the API reference are at
[adrisanchu.github.io/sld-kit/docs/psse](https://adrisanchu.github.io/sld-kit/docs/psse/):

- [Quickstart](https://adrisanchu.github.io/sld-kit/docs/psse/getting-started/quickstart/):
  from a small case to a drawing.
- [What gets imported](https://adrisanchu.github.io/sld-kit/docs/psse/guides/what-gets-imported/):
  voltage levels, couplers, transformers, equipment, ids and placement.
- [Your own conventions](https://adrisanchu.github.io/sld-kit/docs/psse/guides/your-own-conventions/):
  the `nameOf`, `sameLevel` and `assetFor` hooks.
- [The `data.psse` namespace](https://adrisanchu.github.io/sld-kit/docs/psse/guides/the-data-psse-namespace/)
  and the [issue codes](https://adrisanchu.github.io/sld-kit/docs/psse/reference/issue-codes/).

Or [try it](https://adrisanchu.github.io/sld-kit/box/) with your own file, which
stays in your browser: open Edit and click the network icon.

## Test cases

`tests/fixtures` holds invented cases, written by a script. To make a larger one:

```bash
node scripts/gen-case.mjs --out <folder> --size 1200
```

## License

MIT

PSS/E is a trademark of its owner. This project is not affiliated with, or
endorsed by, the makers of PSS/E.
