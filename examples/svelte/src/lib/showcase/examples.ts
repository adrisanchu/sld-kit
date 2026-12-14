/**
 * Curated set of runnable snippets for the API showcase (`/showcase`).
 *
 * Each entry pairs a short description with a self-contained `@sld-kit/core`
 * snippet that `export`s a `doc` (and optionally `exportOptions`). The snippets
 * are seeded into the editor and executed live by `runExample`, so they double as
 * copy-pasteable documentation of the public API. They mirror the demo fixtures
 * (South 400 / West 400) but are trimmed to read well on their own.
 *
 * The `cim` example is a diagram file instead of code: the visitor edits JSON,
 * and `runCimExample` turns it into the SVG and the CGMES files. The
 * `cim-import` one goes the other way: the visitor edits a CGMES EQ file (the
 * export of the same diagram), and `runCimImport` turns it back into JSON + SVG.
 */
import { buildDocument, Serializer, type SldDocumentJson } from '@sld-kit/core';
import { toCim } from '@sld-kit/cim';
import { toCgmesXml } from '@sld-kit/cim/rdf';

export interface ShowcaseExample {
  id: string;
  label: string;
  description: string;
  /** What the visitor edits: builder code (default), a diagram file (CIM export) or a CGMES file (CIM import). */
  kind?: 'code' | 'cim' | 'cim-import';
  /** The editor pane's file name. */
  file: string;
  code: string;
}

/** JSON with one element per line, as the docs show diagram files. */
function diagramFile(json: SldDocumentJson): string {
  const inline = (v: unknown): string =>
    Array.isArray(v)
      ? `[${v.map(inline).join(', ')}]`
      : v && typeof v === 'object'
        ? `{ ${Object.entries(v)
            .map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`)
            .join(', ')} }`
        : JSON.stringify(v);
  const lines = Object.entries(json).map(([key, value]) =>
    Array.isArray(value)
      ? `  ${JSON.stringify(key)}: [\n${value.map((v) => `    ${inline(v)}`).join(',\n')}\n  ]`
      : `  ${JSON.stringify(key)}: ${inline(value)}`
  );
  return `{\n${lines.join(',\n')}\n}\n`;
}

// A double-busbar 400 kV level: a line bay, a coupler and a transformer bay.
// Built (and so validated) by core; timestamps dropped to keep it short.
const cimDiagram = (() => {
  const json = Serializer.toJSON(
    buildDocument({
      meta: { id: 'example-400', name: 'Example 400 kV', substation: 'Example', voltageKv: 400 },
      busbars: [
        { id: 'bb1', label: 'BB1', row: 0 },
        { id: 'bb2', label: 'BB2', row: 2 }
      ],
      bays: [
        {
          col: 0,
          positions: [
            {
              id: 'l1',
              type: 'line',
              label: 'L1',
              row: 1,
              feeder: { id: 'line-north-1', asset: 'line', label: 'NORTH 1' }
            }
          ]
        },
        { col: 1, positions: [{ id: 'c1', type: 'coupler', label: 'C1', row: 1 }] },
        {
          col: 2,
          positions: [
            {
              id: 't1',
              type: 'transformer',
              label: 'T1',
              row: 1,
              feeder: { id: 'tr-1', asset: 'transformer', label: 'TR1' }
            }
          ]
        }
      ]
    })
  );
  const { id, name, substation, voltageKv } = json.meta;
  return diagramFile({ ...json, meta: { id, name, substation, voltageKv } } as SldDocumentJson);
})();

/** The CIM import seed: the CIM export of the same diagram, with a fixed creation time. */
export const CIM_SEED_CREATED = '2026-01-01T00:00:00Z';
const cimEq = toCgmesXml(toCim(JSON.parse(cimDiagram) as SldDocumentJson).graph, { created: CIM_SEED_CREATED });

const declarative = `import { buildDocument } from '@sld-kit/core';

// Describe a substation declaratively: bounding bus bars + columns of bays.
// The grid size, series-wiring, auto-naming and validation all follow.
export const doc = buildDocument({
  meta: { name: 'West 400 kV', substation: 'West', voltageKv: 400 },
  busbars: [
    { label: 'BB1', row: 0 },
    { label: 'BB2', row: 4 }
  ],
  bays: [
    {
      col: 0,
      positions: [
        { type: 'line', label: 'L1', row: 1, feeder: { asset: 'line', label: 'SOUTH 1' } },
        { type: 'central', label: 'C1', row: 2 }
      ]
    },
    {
      col: 1,
      positions: [
        { type: 'storage', label: 'S1', row: 1, feeder: { asset: 'storage', label: 'STORAGE W1' } },
        { type: 'central', label: 'C2', row: 2 },
        { type: 'demand', label: 'D1', row: 3, feeder: { asset: 'demand', label: 'CONSUMER W1' } }
      ]
    },
    {
      col: 2,
      positions: [
        { type: 'central', label: 'C3', row: 2 },
        { type: 'line', label: 'L3', row: 3, feeder: { asset: 'line', label: 'SOUTH 2' } }
      ]
    }
  ]
});
`;

const explicit = `import { SldDocument, BusBar, Position, autoWire } from '@sld-kit/core';

// Full control: place the bus bars and positions by hand on the row/col grid.
// Factories (.of) mint ids for you and take readable named options.
const doc = new SldDocument({ name: 'My substation', substation: 'North', voltageKv: 220 });

doc.addElement(BusBar.of({ label: 'BB1', row: 0 }));
doc.addElement(BusBar.of({ label: 'BB2', row: 2 }));

doc.addElement(Position.of({ type: 'line', label: 'L1', row: 1, col: 0 }));
doc.addElement(Position.of({ type: 'transformer', label: 'T1', row: 1, col: 1 }));
doc.addElement(Position.of({ type: 'renewable', label: 'R1', row: 1, col: 2 }));

// autoWire sizes the grid to fit, then series-wires every bay to its column.
autoWire(doc);

export { doc };
`;

const theming = `import { buildDocument } from '@sld-kit/core';

export const doc = buildDocument({
  meta: { name: 'Themed 400 kV', voltageKv: 400 },
  busbars: [
    { label: 'BB1', row: 0 },
    { label: 'BB2', row: 2 }
  ],
  bays: [
    {
      col: 0,
      positions: [{ type: 'line', label: 'L1', row: 1, feeder: { asset: 'line', label: 'FEEDER A' } }]
    },
    {
      col: 1,
      positions: [{ type: 'renewable', label: 'R1', row: 1, feeder: { asset: 'renewable', label: 'SOLAR' } }]
    }
  ]
});

// Restyling is a config change at export time — not a data migration.
// Anything you don't override keeps DEFAULT_THEME's colours.
export const exportOptions = {
  theme: {
    positionTypes: {
      line: { fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e' },
      renewable: { fill: '#dcfce7', stroke: '#16a34a', text: '#14532d' }
    },
    structure: { busbar: '#111827' }
  }
};
`;

export const SHOWCASE_EXAMPLES: ShowcaseExample[] = [
  {
    id: 'declarative',
    label: 'Declarative builder',
    description:
      'Describe bus bars and columns of bays; `buildDocument` handles the grid, series-wiring, auto-naming and validation.',
    file: 'builder.ts',
    code: declarative
  },
  {
    id: 'explicit',
    label: 'Explicit + autoWire',
    description:
      'Place every element by hand with the `.of` factories, then let `autoWire` size the grid and wire each bay to its column.',
    file: 'builder.ts',
    code: explicit
  },
  {
    id: 'theming',
    label: 'Theming',
    description:
      'The persisted model carries no colours. Pass a partial `theme` at export time to restyle any position type or structural stroke.',
    file: 'builder.ts',
    code: theming
  },
  {
    id: 'cim',
    label: 'CIM export',
    kind: 'cim',
    description:
      'Edit a diagram file: `@sld-kit/cim` exports it as CGMES 3.0 files: the equipment (EQ), every bay expanded into its devices, its switching state (SSH) and its diagram layout (DL), with coded issues for what it cannot map.',
    file: 'example-400.json',
    code: cimDiagram
  },
  {
    id: 'cim-import',
    label: 'CIM import',
    kind: 'cim-import',
    description:
      'Edit a CGMES equipment (EQ) file: `@sld-kit/cim` reads it back into a diagram, recognising each bay from its devices, and lists what it could not keep. It starts as the export of the CIM export tab, so it comes back as the same diagram.',
    file: 'example-400.eq.xml',
    code: cimEq
  }
];
