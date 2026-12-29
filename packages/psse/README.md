# @sld-kit/psse

Opens PSS/E cases as single-line diagrams built with
[`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core): one diagram per
voltage level, and a grid that joins them with their lines and transformers.

> [!WARNING]
> Under construction (#159). For now the package only holds the case model. The
> reader and the conversion come next.

| Format  | What it is                   | Status  |
| ------- | ---------------------------- | ------- |
| `.raw`  | PSS/E's text exchange format | Planned |
| `.rawx` | The same data as JSON        | Planned |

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
