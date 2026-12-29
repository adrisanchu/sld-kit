import type { PsseIssue } from '../issues';
import {
  emptyCase,
  type PsseCase,
  type PsseFormat,
  type PsseGroup,
  type PsseSection,
  type PsseTransformer,
  type PsseWinding
} from '../model/case';
import type { TableName } from './columns';

/** What a read returns. */
export interface PsseRead {
  /** Absent when the file can't be read as a case: `issues` says why. */
  case?: PsseCase;
  issues: PsseIssue[];
}

/** A value as the file has it. */
export type Cell = string | number | null | undefined;
/** A record, by `.rawx` field name. */
export type Row = Readonly<Record<string, Cell>>;

/** A case as its reader leaves it: records by table, not interpreted yet. */
export interface CaseTables {
  format: PsseFormat;
  revision: number;
  baseMva: number;
  frequency?: number;
  title: string[];
  zeroImpedance?: number;
  rows: Partial<Record<TableName, Row[]>>;
  /** Sections with data that isn't in `rows`. */
  notRead: PsseSection[];
}

/** The oldest revision whose bus records we know. */
const OLDEST = 31;
/** The revisions the reader is checked on. */
const CHECKED = [33, 35] as const;

/** Whether a revision can be read at all, and what to report about it. */
export function checkRevision(revision: number | undefined): { readable: boolean; issues: PsseIssue[] } {
  if (revision === undefined) return { readable: false, issues: [{ code: 'PSSE002' }] };
  if (revision < OLDEST) return { readable: false, issues: [{ code: 'PSSE002', params: { revision } }] };
  if (revision < CHECKED[0] || revision > CHECKED[1])
    return { readable: true, issues: [{ code: 'PSSE003', params: { revision } }] };
  return { readable: true, issues: [] };
}

/** A number, or undefined when the cell is empty or isn't one. Fortran's `1.5D-3` counts. */
export function num(cell: Cell): number | undefined {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined;
  if (cell === null || cell === undefined || cell.trim() === '') return undefined;
  const value = Number(cell.replace(/d/i, 'e'));
  return Number.isFinite(value) ? value : undefined;
}

const text = (cell: Cell): string => (cell === null || cell === undefined ? '' : String(cell).trim());

/** `{ key: value }`, or nothing when there is no value: optional fields stay absent. */
const given = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };

/** Every status but 0 is in service; PSS/E's default is 1. */
const inService = (cell: Cell): boolean => (num(cell) ?? 1) !== 0;

/** The ratings a row gives (`rate1`, `rate2`…), without the zeros after the last one. */
function ratingsOf(row: Row, prefix: string): number[] {
  const values = Array.from({ length: 12 }, (_, k) => num(row[`${prefix}${k + 1}`]) ?? 0);
  while (values.length > 0 && values[values.length - 1] === 0) values.pop();
  return values;
}

/**
 * The windings a transformer's `STAT` leaves out of service, by index: 0 all of
 * them, 1 none; with three windings, 2 the second, 3 the third, 4 the first.
 */
function windingsOut(stat: number, windings: number): number[] {
  if (stat === 0) return [0, 1, 2];
  if (windings < 3) return [];
  return stat === 2 ? [1] : stat === 3 ? [2] : stat === 4 ? [0] : [];
}

const SECTION_OF: Partial<Record<TableName, PsseSection>> = {
  load: 'loads',
  fixshunt: 'fixedShunts',
  swshunt: 'switchedShunts',
  generator: 'generators',
  sysswd: 'switchingDevices',
  transformer: 'transformers'
};

/** Turn a file's records into a case. What can't be used is counted and reported, never thrown. */
export function buildCase(tables: CaseTables, issues: PsseIssue[]): PsseRead {
  const out = emptyCase(tables.format, tables.revision);
  out.baseMva = tables.baseMva;
  out.title = tables.title.map((line) => line.trim()).filter((line) => line !== '');
  if (tables.frequency !== undefined) out.frequency = tables.frequency;
  if (tables.zeroImpedance !== undefined) out.zeroImpedance = tables.zeroImpedance;
  const rows = (table: TableName): Row[] => tables.rows[table] ?? [];

  const buses = new Set<number>();
  let repeated = 0;
  let unnumbered = 0;
  for (const row of rows('bus')) {
    const number = num(row.ibus);
    if (!number || number < 0) {
      unnumbered++;
      continue;
    }
    if (buses.has(number)) {
      repeated++;
      continue;
    }
    buses.add(number);
    out.buses.push({
      number,
      name: text(row.name),
      baseKv: num(row.baskv) ?? 0,
      ...given('type', num(row.ide)),
      ...given('area', num(row.area)),
      ...given('zone', num(row.zone)),
      ...given('owner', num(row.owner)),
      ...given('vm', num(row.vm)),
      ...given('va', num(row.va))
    });
  }
  if (out.buses.length === 0) return { issues: [...issues, { code: 'PSSE001', params: { reason: 'buses' } }] };
  if (unnumbered > 0) issues.push({ code: 'PSSE011', params: { section: 'buses', count: unnumbered } });
  if (repeated > 0) issues.push({ code: 'PSSE012', params: { count: repeated } });

  /** Add the records of a table whose buses check out; count and report the others. */
  const each = (table: TableName, ends: readonly string[], add: (row: Row, at: number[]) => void) => {
    let bad = 0;
    let unknown = 0;
    for (const row of rows(table)) {
      // A minus sign on a bus number is an old way to mark the metered end.
      const at = ends.map((field) => Math.abs(num(row[field]) ?? 0));
      // Only a transformer's third winding may be missing (0).
      const used = table === 'transformer' && at[2] === 0 ? at.slice(0, 2) : at;
      if (used.includes(0) || new Set(used).size < used.length) bad++;
      else if (!used.every((n) => buses.has(n))) unknown++;
      else add(row, used);
    }
    const section = SECTION_OF[table] ?? 'branches';
    if (bad > 0) issues.push({ code: 'PSSE011', params: { section, count: bad } });
    if (unknown > 0) issues.push({ code: 'PSSE013', params: { section, count: unknown } });
  };

  // PSS/E's default id is 1; revisions before 35 give switched shunts none.
  const id = (cell: Cell) => text(cell) || '1';
  const name = (cell: Cell) => given('name', text(cell) || undefined);

  each('load', ['ibus'], (row, [bus]) =>
    out.loads.push({
      bus,
      id: id(row.loadid),
      inService: inService(row.stat),
      ...given('p', num(row.pl)),
      ...given('q', num(row.ql))
    })
  );
  each('fixshunt', ['ibus'], (row, [bus]) =>
    out.fixedShunts.push({
      bus,
      id: id(row.shntid),
      inService: inService(row.stat),
      ...given('g', num(row.gl)),
      ...given('b', num(row.bl))
    })
  );
  each('swshunt', ['ibus'], (row, [bus]) =>
    out.switchedShunts.push({
      bus,
      id: id(row.shntid),
      inService: inService(row.stat),
      ...given('b', num(row.binit))
    })
  );
  each('generator', ['ibus'], (row, [bus]) =>
    out.generators.push({
      bus,
      id: id(row.machid),
      inService: inService(row.stat),
      ...given('p', num(row.pg)),
      ...given('q', num(row.qg)),
      ...given('pMax', num(row.pt)),
      ...given('pMin', num(row.pb)),
      ...given('qMax', num(row.qt)),
      ...given('qMin', num(row.qb)),
      ...given('baseMva', num(row.mbase)),
      ...given('windMode', num(row.wmod) || undefined)
    })
  );
  each('acline', ['ibus', 'jbus'], (row, [from, to]) =>
    out.branches.push({
      from,
      to,
      circuit: id(row.ckt),
      ...name(row.name),
      inService: inService(row.stat),
      ...given('r', num(row.rpu)),
      ...given('x', num(row.xpu)),
      ...given('b', num(row.bpu)),
      ratings: ratingsOf(row, 'rate'),
      ...given('length', num(row.len) || undefined)
    })
  );
  each('sysswd', ['ibus', 'jbus'], (row, [from, to]) =>
    out.switchingDevices.push({ from, to, circuit: id(row.ckt), ...name(row.name), closed: inService(row.stat) })
  );
  each('transformer', ['ibus', 'jbus', 'kbus'], (row, at) => {
    const off = windingsOut(num(row.stat) ?? 1, at.length);
    const windings = at.map((bus, w): PsseWinding => ({
      bus,
      inService: !off.includes(w),
      // Two windings share one set of ratings, given on the first.
      ratings: ratingsOf(row, at.length === 2 ? 'wdg1rate' : `wdg${w + 1}rate`)
    }));
    const transformer: PsseTransformer = {
      windings,
      circuit: id(row.ckt),
      ...name(row.name),
      ...given('r', num(row.r1_2)),
      ...given('x', num(row.x1_2))
    };
    out.transformers.push(transformer);
  });

  const groups = (table: 'area' | 'zone' | 'owner', number: string, label: string): PsseGroup[] =>
    rows(table).flatMap((row) => {
      const n = num(row[number]);
      return n === undefined ? [] : [{ number: n, name: text(row[label]) }];
    });
  out.areas = groups('area', 'iarea', 'arname');
  out.zones = groups('zone', 'izone', 'zoname');
  out.owners = groups('owner', 'iowner', 'owname');

  for (const row of rows('sub')) {
    const number = num(row.isub);
    if (number === undefined) continue;
    const [latitude, longitude] = [num(row.lati), num(row.long)];
    out.substations.push({
      number,
      name: text(row.name),
      // 0, 0 is PSS/E's default: not given.
      ...(latitude || longitude ? { ...given('latitude', latitude), ...given('longitude', longitude) } : {}),
      buses: [
        ...new Set(
          rows('subnode')
            .filter((node) => num(node.isub) === number)
            .map((node) => num(node.ibus) ?? 0)
            .filter((bus) => buses.has(bus))
        )
      ]
    });
  }

  out.notRead = [...new Set(tables.notRead)].sort();
  for (const section of out.notRead) issues.push({ code: 'PSSE014', params: { section } });
  return { case: out, issues };
}
