/**
 * Where each value we keep sits in a `.raw` record, by revision. Fields are
 * named as in `.rawx`, whose tables name their own columns, so one builder
 * (`build.ts`) serves both formats.
 */

/** The tables read, named as in `.rawx`. */
export type TableName =
  | 'bus'
  | 'load'
  | 'fixshunt'
  | 'generator'
  | 'acline'
  | 'sysswd'
  | 'transformer'
  | 'area'
  | 'zone'
  | 'owner'
  | 'swshunt'
  | 'sub'
  | 'subnode';

/** The record layouts known. Revisions 31 and 32 read as 33, later ones as 35. */
export type Layout = 33 | 34 | 35;

export function layoutOf(revision: number): Layout {
  return revision <= 33 ? 33 : revision === 34 ? 34 : 35;
}

/**
 * A field, the names its column goes by in the `@!` lines, and its position
 * (0-based) in revisions 33, 34 and 35. `null`: that revision doesn't have it.
 */
type Column = readonly [
  field: string,
  labels: readonly string[],
  at33: number | null,
  at34: number | null,
  at35: number | null
];

/** A field that never moved. */
const fixed = (field: string, labels: string[], at: number): Column => [field, labels, at, at, at];

/** Ratings: three, named A to C, in revision 33; twelve from 34 on. */
const ratings = (prefix: string, label: string, at33: number, at34: number): Column[] =>
  Array.from({ length: 12 }, (_, k) => [
    `${prefix}${k + 1}`,
    [`${label}${k + 1}`],
    k < 3 ? at33 + k : null,
    at34 + k,
    at34 + k
  ]);

const winding = (w: number): Column[] => ratings(`wdg${w}rate`, `RATE${w}-`, 3, 3);

/** The columns of each `.raw` record, one list per line it takes. */
export const RAW_COLUMNS: Readonly<Record<Exclude<TableName, 'sub' | 'subnode'>, readonly (readonly Column[])[]>> = {
  bus: [
    [
      fixed('ibus', ['I'], 0),
      fixed('name', ['NAME'], 1),
      fixed('baskv', ['BASKV'], 2),
      fixed('ide', ['IDE'], 3),
      fixed('area', ['AREA'], 4),
      fixed('zone', ['ZONE'], 5),
      fixed('owner', ['OWNER'], 6),
      fixed('vm', ['VM'], 7),
      fixed('va', ['VA'], 8)
    ]
  ],
  load: [
    [
      fixed('ibus', ['I'], 0),
      fixed('loadid', ['ID'], 1),
      fixed('stat', ['STAT', 'STATUS'], 2),
      fixed('pl', ['PL'], 5),
      fixed('ql', ['QL'], 6)
    ]
  ],
  fixshunt: [
    [
      fixed('ibus', ['I'], 0),
      fixed('shntid', ['ID'], 1),
      fixed('stat', ['STATUS', 'STAT'], 2),
      fixed('gl', ['GL'], 3),
      fixed('bl', ['BL'], 4)
    ]
  ],
  generator: [
    [
      fixed('ibus', ['I'], 0),
      fixed('machid', ['ID'], 1),
      fixed('pg', ['PG'], 2),
      fixed('qg', ['QG'], 3),
      fixed('qt', ['QT'], 4),
      fixed('qb', ['QB'], 5),
      ['mbase', ['MBASE'], 8, 8, 9],
      ['stat', ['STAT'], 14, 14, 15],
      ['pt', ['PT'], 16, 16, 17],
      ['pb', ['PB'], 17, 17, 18],
      ['wmod', ['WMOD'], 26, 26, 28]
    ]
  ],
  acline: [
    [
      fixed('ibus', ['I'], 0),
      fixed('jbus', ['J'], 1),
      fixed('ckt', ['CKT'], 2),
      fixed('rpu', ['R'], 3),
      fixed('xpu', ['X'], 4),
      fixed('bpu', ['B'], 5),
      ['name', ['NAME'], null, 6, 6],
      ...ratings('rate', 'RATE', 6, 7),
      ['stat', ['STAT', 'ST'], 13, 23, 23],
      ['len', ['LEN'], 15, 25, 25]
    ]
  ],
  sysswd: [
    [
      fixed('ibus', ['I'], 0),
      fixed('jbus', ['J'], 1),
      fixed('ckt', ['CKT'], 2),
      fixed('stat', ['STAT'], 16),
      fixed('name', ['NAME'], 20)
    ]
  ],
  transformer: [
    [
      fixed('ibus', ['I'], 0),
      fixed('jbus', ['J'], 1),
      fixed('kbus', ['K'], 2),
      fixed('ckt', ['CKT'], 3),
      fixed('name', ['NAME'], 10),
      fixed('stat', ['STAT'], 11)
    ],
    [fixed('r1_2', ['R1-2'], 0), fixed('x1_2', ['X1-2'], 1)],
    winding(1),
    winding(2),
    winding(3)
  ],
  area: [[fixed('iarea', ['I'], 0), fixed('arname', ['ARNAME'], 4)]],
  zone: [[fixed('izone', ['I'], 0), fixed('zoname', ['ZONAME'], 1)]],
  owner: [[fixed('iowner', ['I'], 0), fixed('owname', ['OWNAME'], 1)]],
  swshunt: [
    [
      fixed('ibus', ['I'], 0),
      ['shntid', ['ID'], null, null, 1],
      ['stat', ['STAT', 'ST'], 3, 3, 4],
      ['binit', ['BINIT'], 9, 9, 11]
    ]
  ]
};

/** Where to find each field in one line of a record. */
export type Positions = readonly (readonly [field: string, at: number])[];

/**
 * The positions of a record's fields, line by line. From revision 34 on, PSS/E
 * writes the column names above each section (`@!` lines): when they name every
 * column we expect, they win over the known positions, so a revision that only
 * moves columns still reads right.
 */
export function positionsOf(
  table: keyof typeof RAW_COLUMNS,
  layout: Layout,
  headers: readonly (readonly string[])[]
): Positions[] {
  return RAW_COLUMNS[table].map((columns, line) => {
    const known = columns.flatMap(([field, labels, at33, at34, at35]) => {
      const at = layout === 33 ? at33 : layout === 34 ? at34 : at35;
      return at === null ? [] : [{ field, labels, at }];
    });
    const header = headers[line] ?? [];
    const named = known.map(({ field, labels }) => [field, header.findIndex((h) => labels.includes(h))] as const);
    return named.every(([, at]) => at >= 0) ? named : known.map(({ field, at }) => [field, at] as const);
  });
}

/** Every field read from a table: what the `.rawx` reader keeps of its rows. */
export const RAWX_FIELDS: Readonly<Record<TableName, readonly string[]>> = {
  ...(Object.fromEntries(
    Object.entries(RAW_COLUMNS).map(([table, lines]) => [table, lines.flatMap((l) => l.map(([field]) => field))])
  ) as Record<keyof typeof RAW_COLUMNS, string[]>),
  sub: ['isub', 'name', 'lati', 'long'],
  subnode: ['isub', 'ibus']
};
