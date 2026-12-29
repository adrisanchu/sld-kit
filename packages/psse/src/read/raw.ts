/**
 * `@sld-kit/psse/raw`: reads PSS/E's exchange formats, `.raw` (text) and
 * `.rawx` (JSON), into a {@link PsseCase}.
 */
import type { PsseSection } from '../model/case';
import { buildCase, checkRevision, num, type Cell, type PsseRead, type Row } from './build';
import { layoutOf, positionsOf, RAW_COLUMNS, RAWX_FIELDS, type Layout, type TableName } from './columns';
import { decode, parseRawx, splitRecord } from './text';

export type { PsseRead } from './build';

/**
 * Read a PSS/E case, `.raw` or `.rawx`: the content says which, not the file
 * name. Pass the file's bytes, so its encoding is worked out too, or its text.
 *
 * Checked on revisions 33 to 35. Problems come back as coded issues, never
 * thrown; `case` is absent when the file isn't a case at all, or is too old.
 */
export function readRaw(input: Uint8Array | ArrayBuffer | string): PsseRead {
  const text = typeof input === 'string' ? input : decode(input);
  // `decode` drops a byte order mark; a string may still have one.
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return /^\s*\{/.test(source) ? readJson(source) : readText(source);
}

// ── .raw ─────────────────────────────────────────────────────────────────────

/** The sections of a `.raw` file, in order. The ones marked came with revision 34. */
const SECTIONS = [
  { name: 'SYSTEM-WIDE', from: 34 },
  { name: 'BUS', table: 'bus' },
  { name: 'LOAD', table: 'load' },
  { name: 'FIXED SHUNT', table: 'fixshunt' },
  { name: 'GENERATOR', table: 'generator' },
  { name: 'BRANCH', table: 'acline' },
  { name: 'SYSTEM SWITCHING DEVICE', table: 'sysswd', from: 34 },
  { name: 'TRANSFORMER', table: 'transformer' },
  { name: 'AREA', table: 'area' },
  { name: 'TWO-TERMINAL DC', notRead: 'dcLines' },
  { name: 'VSC DC LINE', notRead: 'dcLines' },
  { name: 'IMPEDANCE CORRECTION' },
  { name: 'MULTI-TERMINAL DC', notRead: 'dcLines' },
  { name: 'MULTI-SECTION LINE' },
  { name: 'ZONE', table: 'zone' },
  { name: 'INTER-AREA TRANSFER' },
  { name: 'OWNER', table: 'owner' },
  { name: 'FACTS DEVICE', notRead: 'facts' },
  { name: 'SWITCHED SHUNT', table: 'swshunt' },
  { name: 'GNE', notRead: 'gne' },
  { name: 'INDUCTION MACHINE', notRead: 'inductionMachines' },
  { name: 'SUBSTATION', notRead: 'substations', from: 34 }
] as const satisfies readonly {
  name: string;
  table?: keyof typeof RAW_COLUMNS;
  notRead?: PsseSection;
  from?: number;
}[];

type Section = { name: string; table?: keyof typeof RAW_COLUMNS; notRead?: PsseSection; from?: number };

/** The network ends here: a file cut before it lacks lines or transformers. */
const LAST_NEEDED = 'TRANSFORMER';

function readText(source: string): PsseRead {
  const lines = source.split(/\r\n|\r|\n/);
  let at = 0;
  const next = () => {
    while (at < lines.length && lines[at].startsWith('@!')) at++;
    return lines[at++] ?? '';
  };

  // Three lines open the file: the case identification and two of title.
  const [ic, sbase, rev, , , basfrq] = splitRecord(next());
  const baseMva = num(sbase);
  if (num(ic) === undefined || !baseMva || baseMva < 0)
    return { issues: [{ code: 'PSSE001', params: { reason: 'header' } }] };
  const revision = num(rev);
  const { readable, issues } = checkRevision(revision);
  if (!readable || revision === undefined) return { issues };
  const title = [next(), next()];

  const layout = layoutOf(revision);
  const rows: Partial<Record<TableName, Row[]>> = {};
  const notRead: PsseSection[] = [];
  let zeroImpedance: number | undefined;
  const done = new Set<string>();

  const sections = splitSections(lines.slice(at), revision);
  for (const { section, records, headers, closed } of sections) {
    if (closed) done.add(section.name);
    if (section.name === 'SYSTEM-WIDE') zeroImpedance = thresholdOf(records);
    if (section.table)
      rows[section.table] = [...(rows[section.table] ?? []), ...readRecords(section.table, records, layout, headers)];
    else if (section.notRead && records.length > 0) notRead.push(section.notRead);
  }
  const open = sections.find((s) => !s.closed && s.records.length > 0);
  if (open || !done.has(LAST_NEEDED)) {
    const section =
      open?.section.name ?? SECTIONS.find((s: Section) => expected(s, revision) && !done.has(s.name))?.name;
    issues.push({ code: 'PSSE010', params: { section: section ?? LAST_NEEDED } });
  }

  const frequency = num(basfrq);
  return buildCase(
    {
      format: 'raw',
      revision,
      baseMva,
      ...(frequency ? { frequency } : {}),
      title,
      ...(zeroImpedance === undefined ? {} : { zeroImpedance }),
      rows,
      notRead
    },
    issues
  );
}

const expected = (section: Section, revision: number) => revision >= (section.from ?? 0);

interface SectionLines {
  section: Section;
  records: string[];
  /** The column names above the records (`@!` lines), one list per line. */
  headers: string[][];
  /** Whether the section's end was found. */
  closed: boolean;
}

/**
 * Cut the file at the records that end a section: a lone 0, usually with
 * `/ END OF BUS DATA, BEGIN LOAD DATA`. The comment names the section when it
 * is there; otherwise the order of the sections does.
 */
function splitSections(lines: string[], revision: number): SectionLines[] {
  const order = SECTIONS.filter((s: Section) => expected(s, revision)) as readonly Section[];
  // Where ends are labelled, an unlabelled 0 is data: a line with a single 0 in it.
  const labelled = lines.some((line) => /^\s*0\s*\/.*\bEND OF\b/i.test(line));
  const out: SectionLines[] = [];
  let index = 0;
  let records: string[] = [];
  let headers: string[][] = [];

  const close = (section: Section | undefined, closed: boolean) => {
    if (section) out.push({ section, records, headers, closed });
    records = [];
    headers = [];
  };
  for (const line of lines) {
    if (line.startsWith('@!')) {
      // Names are compared without quotes or blanks: `'N A M E'` is NAME.
      headers.push(splitHeader(line.slice(2)));
      continue;
    }
    if (line.trim() === '') continue;
    if (/^\s*Q\s*$/i.test(line)) break;
    if (!/^\s*0\s*(?:\/.*)?$/.test(line) || (labelled && !/\bEND OF\b/i.test(line))) {
      records.push(line);
      continue;
    }
    const named = sectionNamed(/\bEND OF\s+(.+?)\s+DATA\b/i.exec(line)?.[1], order);
    if (named >= 0) index = named;
    close(order[index], true);
    // A substation's data has ends of its own, inside the section.
    if (order[index]?.name !== 'SUBSTATION') index++;
  }
  if (records.length > 0) close(order[index], false);
  return out;
}

function sectionNamed(name: string | undefined, order: readonly Section[]): number {
  if (!name) return -1;
  const wanted = name.toUpperCase().replace(/\s+/g, ' ');
  const exact = order.findIndex((s) => s.name === wanted);
  return exact < 0 && wanted.startsWith('SUBSTATION') ? order.findIndex((s) => s.name === 'SUBSTATION') : exact;
}

const splitHeader = (line: string) => line.split(',').map((label) => label.replace(/['"\s]/g, '').toUpperCase());

/** `THRSHZ` from the system-wide data (`GENERAL, THRSHZ=0.0001, …`). */
function thresholdOf(records: string[]): number | undefined {
  const general = records.find((line) => /^\s*GENERAL\b/i.test(line));
  return num(/\bTHRSHZ\s*=\s*([^\s,/]+)/i.exec(general ?? '')?.[1]);
}

/** The records of a section as rows. A transformer takes four lines, or five with a third winding. */
function readRecords(
  table: keyof typeof RAW_COLUMNS,
  lines: string[],
  layout: Layout,
  headers: readonly (readonly string[])[]
): Row[] {
  const positions = positionsOf(table, layout, headers);
  const out: Row[] = [];
  for (let i = 0; i < lines.length;) {
    const first = splitRecord(lines[i]);
    const row: Record<string, Cell> = {};
    const size = table !== 'transformer' ? 1 : num(first[2]) ? 5 : 4;
    positions.slice(0, size).forEach((fields, k) => {
      const values = k === 0 ? first : splitRecord(lines[i + k] ?? '');
      for (const [field, column] of fields) row[field] = values[column];
    });
    out.push(row);
    i += size;
  }
  return out;
}

// ── .rawx ────────────────────────────────────────────────────────────────────

/** Tables with data no diagram shows yet. */
const RAWX_NOT_READ: Readonly<Record<string, PsseSection>> = {
  twotermdc: 'dcLines',
  vscdc: 'dcLines',
  ntermdc: 'dcLines',
  facts: 'facts',
  gne: 'gne',
  indmach: 'inductionMachines'
};

function readJson(source: string): PsseRead {
  let network: unknown;
  try {
    network = (parseRawx(source) as { network?: unknown } | null)?.network;
  } catch {
    return { issues: [{ code: 'PSSE001', params: { reason: 'json' } }] };
  }
  const table = (name: string, fields: readonly string[]) => tableRows(network, name, fields);
  const [head] = table('caseid', ['sbase', 'rev', 'basfrq', 'title1', 'title2']);
  const baseMva = num(head?.sbase);
  if (!head || !baseMva || baseMva < 0) return { issues: [{ code: 'PSSE001', params: { reason: 'header' } }] };
  const revision = num(head.rev);
  const { readable, issues } = checkRevision(revision);
  if (!readable || revision === undefined) return { issues };

  const rows = Object.fromEntries(
    Object.entries(RAWX_FIELDS).map(([name, fields]) => [name, table(name, fields)])
  ) as Record<TableName, Row[]>;
  const frequency = num(head.basfrq);
  const zeroImpedance = num(table('general', ['thrshz'])[0]?.thrshz);
  return buildCase(
    {
      format: 'rawx',
      revision,
      baseMva,
      ...(frequency ? { frequency } : {}),
      title: [String(head.title1 ?? ''), String(head.title2 ?? '')],
      ...(zeroImpedance === undefined ? {} : { zeroImpedance }),
      rows,
      notRead: Object.entries(RAWX_NOT_READ).flatMap(([name, section]) => (table(name, []).length > 0 ? [section] : []))
    },
    issues
  );
}

/**
 * A `.rawx` table (`{ fields: [...], data: [[...], …] }`) as rows with the
 * wanted fields. A parameter set holds its one record directly in `data`.
 */
function tableRows(network: unknown, name: string, wanted: readonly string[]): Row[] {
  const table = isRecord(network) && Object.hasOwn(network, name) ? network[name] : undefined;
  if (!isRecord(table) || !Array.isArray(table.fields) || !Array.isArray(table.data)) return [];
  const fields = table.fields.map((f) => String(f).toLowerCase());
  const at = wanted.map((field) => [field, fields.indexOf(field)] as const);
  const data: unknown[] = table.data;
  const records = data.length > 0 && !Array.isArray(data[0]) ? [data] : (data as unknown[][]);
  return records.filter(Array.isArray).map((record) => {
    const row: Record<string, Cell> = {};
    for (const [field, column] of at) {
      const cell: unknown = column < 0 ? undefined : record[column];
      row[field] = typeof cell === 'string' || typeof cell === 'number' ? cell : undefined;
    }
    return row;
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
