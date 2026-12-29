# @sld-kit/psse

Opens PSS/E cases as single-line diagrams built with
[`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core): one diagram per
voltage level, and a grid that joins them with their lines and transformers.

> [!WARNING]
> Under construction (#159). The package reads cases. Turning them into diagrams
> comes next.

```ts
import { readRaw } from '@sld-kit/psse/raw';

// The bytes of a .raw or .rawx file: the content says which.
const { case: grid, issues } = readRaw(await file.arrayBuffer());

for (const issue of issues) console.warn(issue.code, issue.params); // e.g. PSSE010: the file is cut short
if (grid) console.log(grid.buses.length, grid.branches.length, grid.transformers.length);
```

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

## Test cases

`tests/fixtures` holds invented cases, written by a script. To make a larger one:

```bash
node scripts/gen-case.mjs --out <folder> --size 1200
```

## License

MIT

PSS/E is a trademark of its owner. This project is not affiliated with, or
endorsed by, the makers of PSS/E.
