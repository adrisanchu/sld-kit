import { EXTERNAL_ASSET_KINDS } from './types';
import type { ElementJson, Endpoint, GeoLocation, SldDocumentJson } from './types';
import { SldParseError, jsonPointer, type CheckResult } from '../errors';
import type { DiagramRuleCode } from '../rules';

/** The single-diagram format version this package reads and writes. */
export const SLD_SCHEMA_VERSION = 2;

const EXTERNAL_ASSETS: readonly string[] = EXTERNAL_ASSET_KINDS;

/** Upgrades a diagram's JSON by one version (see {@link registerDiagramMigration}). */
export type Migration = (json: Record<string, unknown>) => Record<string, unknown>;

const migrations = new Map<number, Migration>();

/**
 * Register a migration keyed by its FROM version: validation upgrades older
 * documents step by step before checking them. The registry is process-wide.
 */
export function registerDiagramMigration(fromVersion: number, migrate: Migration): void {
  migrations.set(fromVersion, migrate);
}

/**
 * Validate (and migrate) unknown input into a well-formed diagram JSON
 * (defaults filled, opaque `data` passed through), throwing the first
 * {@link SldParseError} on malformed data. Use {@link checkDiagram} to collect
 * every problem instead.
 */
export function validateDiagram(input: unknown): SldDocumentJson {
  const { errors, doc } = parseDocument(input);
  if (!doc) throw errors[0];
  return doc;
}

/**
 * Non-throwing validation: `{ ok, errors }` with the full list of problems
 * (English, user-presentable). Ideal for a fix-then-recheck loop — an editor
 * surfacing every issue at once, or an LLM self-correcting generated JSON.
 */
export function checkDiagram(input: unknown): CheckResult {
  const { errors } = parseDocument(input);
  return { ok: errors.length === 0, errors };
}

/**
 * Validate (and migrate) unknown input, collecting every problem instead of
 * throwing on the first. Returns the list of errors and, when there are none,
 * the normalized document JSON (defaults filled, opaque `data` passed through).
 *
 * Errors are pushed in the same order the throw-on-first path used, so
 * `errors[0]` is exactly what `fromJSON` would have thrown. Some failures are
 * fatal (nothing more can be checked) and stop collection early; the rest
 * accumulate so a caller — or an LLM — sees the whole list in one pass.
 */
function parseDocument(input: unknown): { errors: SldParseError[]; doc?: SldDocumentJson } {
  const errors: SldParseError[] = [];
  const fail: Fail = (code, path, msg) => errors.push(new SldParseError(msg, { code, path }));

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    fail('D001', '', 'Document is not a valid JSON object');
    return { errors };
  }
  let json = input as Record<string, unknown>;

  if (typeof json.version !== 'number' || !Number.isInteger(json.version)) {
    fail('D002', '/version', 'Missing schema version number');
    return { errors };
  }
  if (json.version > SLD_SCHEMA_VERSION) {
    fail('D003', '/version', `Unsupported schema version ${json.version} (maximum: ${SLD_SCHEMA_VERSION})`);
    return { errors };
  }
  while ((json.version as number) < SLD_SCHEMA_VERSION) {
    const migrate = migrations.get(json.version as number);
    if (!migrate) {
      fail('D004', '/version', `No migration available from version ${json.version}`);
      return { errors };
    }
    json = migrate(json);
  }

  const meta = json.meta as Record<string, unknown> | undefined;
  const metaOk = !!meta && typeof meta === 'object';
  if (!metaOk) {
    fail('D010', '/meta', 'Missing meta block');
  } else {
    if (typeof meta.id !== 'string' || !meta.id) fail('D011', '/meta/id', 'Invalid meta.id');
    if (typeof meta.name !== 'string') fail('D012', '/meta/name', 'Invalid meta.name');
  }

  const grid = json.grid as Record<string, unknown> | undefined;
  const rows = grid?.rows;
  const cols = grid?.cols;
  let gridOk = false;
  if (!grid || typeof grid !== 'object') {
    fail('D020', '/grid', 'Missing grid block');
  } else if (!isNonNegativeInt(rows) || !isNonNegativeInt(cols)) {
    fail('D021', '/grid', 'Invalid grid dimensions');
  } else {
    gridOk = true;
  }

  if (!Array.isArray(json.elements)) {
    fail('D030', '/elements', 'Missing element list');
    return { errors };
  }
  const elements = json.elements as Record<string, unknown>[];

  const ids = new Set<string>();
  const busBarRows = new Set<number>();
  for (const [i, el] of elements.entries()) {
    const at = (...rest: (string | number)[]) => jsonPointer('elements', i, ...rest);
    if (typeof el?.id !== 'string' || !el.id) {
      fail('D040', at('id'), 'Element without id');
      continue;
    }
    if (ids.has(el.id)) fail('D041', at('id'), `Duplicate id: ${el.id}`);
    ids.add(el.id);
    if (typeof el.label !== 'string') fail('D042', at('label'), `Element ${el.id}: invalid label`);

    switch (el.kind) {
      case 'busbar':
        if (!isNonNegativeInt(el.row) || (gridOk && (el.row as number) >= (rows as number))) {
          fail('D050', at('row'), `Bus bar ${el.id}: row out of range`);
        } else {
          busBarRows.add(el.row as number);
        }
        break;
      case 'position': {
        // PositionType is an open string: accept any non-empty string. The
        // theme and naming maps supply defaults; unknown types fall back.
        if (typeof el.type !== 'string' || !el.type) {
          fail('D060', at('type'), `Position ${el.id}: missing type`);
        }
        if (!isNonNegativeInt(el.row) || (gridOk && (el.row as number) >= (rows as number))) {
          fail('D061', at('row'), `Position ${el.id}: row out of range`);
        }
        const colSpan = el.colSpan ?? 1;
        if (
          !isNonNegativeInt(el.col) ||
          !isPositiveInt(colSpan) ||
          (gridOk && (el.col as number) + (colSpan as number) > (cols as number))
        ) {
          fail('D062', at('col'), `Position ${el.id}: column out of range`);
        }
        if (el.subElements !== undefined && !Array.isArray(el.subElements)) {
          fail('D063', at('subElements'), `Position ${el.id}: invalid subElements`);
        }
        if (el.state !== undefined && el.state !== 'open' && el.state !== 'closed') {
          fail('D064', at('state'), `Position ${el.id}: invalid state (expected "open" or "closed")`);
        }
        break;
      }
      case 'connection':
        validateEndpoint(el.from, el.id, 'from', at('from'), fail);
        validateEndpoint(el.to, el.id, 'to', at('to'), fail);
        break;
      default:
        fail('D043', at('kind'), `Element ${el.id}: unknown kind "${el.kind}"`);
    }
  }

  // Referential + structural integrity across elements.
  for (const [i, el] of elements.entries()) {
    if (el.kind === 'position' && typeof el.row === 'number' && busBarRows.has(el.row)) {
      fail('D065', jsonPointer('elements', i, 'row'), `Position ${el.id}: shares a row with a bus bar`);
    }
    if (el.kind === 'connection') {
      for (const side of ['from', 'to'] as const) {
        const ep = el[side] as Endpoint | undefined;
        if (ep?.kind === 'element') {
          if (!ids.has(ep.id)) {
            fail(
              'D090',
              jsonPointer('elements', i, side, 'id'),
              `Connection ${el.id}: references missing element ${ep.id}`
            );
          } else {
            const target = elements.find((e) => e.id === ep.id);
            if (target?.kind === 'connection') {
              fail(
                'D091',
                jsonPointer('elements', i, side, 'id'),
                `Connection ${el.id}: cannot connect to another connection`
              );
            }
          }
        }
      }
    }
  }

  // Branch ids are external ids like connection ids: unique in the document.
  const branchIds = new Set<string>();
  for (const [i, el] of elements.entries()) {
    if (el.kind !== 'connection') continue;
    for (const side of ['from', 'to'] as const) {
      const ep = el[side] as { kind?: unknown; branch?: { id?: unknown } } | undefined;
      const id = ep?.kind === 'external' ? ep.branch?.id : undefined;
      if (typeof id !== 'string' || !id) continue;
      if (ids.has(id) || branchIds.has(id)) {
        fail(
          'D092',
          jsonPointer('elements', i, side, 'branch', 'id'),
          `Connection ${el.id}: branch id "${id}" is already used`
        );
      }
      branchIds.add(id);
    }
  }

  if (errors.length) return { errors };

  const m = meta as Record<string, unknown>;
  const now = new Date().toISOString();
  const doc: SldDocumentJson = {
    version: SLD_SCHEMA_VERSION,
    meta: {
      id: m.id as string,
      name: m.name as string,
      substation: typeof m.substation === 'string' ? m.substation : undefined,
      voltageKv: typeof m.voltageKv === 'number' ? m.voltageKv : undefined,
      // Dropped (like a malformed voltageKv) unless both coordinates are in range.
      ...(isGeoLocation(m.location) ? { location: { lat: m.location.lat, lng: m.location.lng } } : {}),
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : now,
      updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : now,
      // Opaque document-level metadata, passed through untouched.
      ...(m.data !== undefined ? { data: m.data } : {})
    },
    grid: { rows: rows as number, cols: cols as number },
    // Element `data` survives via the spread below (positions) or the direct
    // cast (bars/connections) — it is never inspected.
    elements: elements.map((el) =>
      el.kind === 'position'
        ? ({ colSpan: 1, subElements: [], ...el } as unknown as ElementJson)
        : (el as unknown as ElementJson)
    )
  };
  return { errors, doc };
}

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1;
}

type Fail = (code: DiagramRuleCode, path: string, message: string) => void;

function validateEndpoint(ep: unknown, connId: string, side: 'from' | 'to', base: string, fail: Fail): void {
  const e = ep as Partial<Endpoint> | undefined;
  if (!e || typeof e !== 'object') {
    fail('D070', base, `Connection ${connId}: invalid ${side} endpoint`);
    return;
  }
  if (e.kind === 'element') {
    if (typeof (e as { id?: unknown }).id !== 'string') {
      fail('D071', `${base}/id`, `Connection ${connId}: ${side} endpoint without id`);
    }
    const tap = (e as { tap?: unknown }).tap;
    if (tap !== undefined && tap !== 'above' && tap !== 'below') {
      fail('D072', `${base}/tap`, `Connection ${connId}: invalid connection point (tap)`);
    }
    return;
  }
  if (e.kind === 'external') {
    const ext = e as { asset?: unknown; label?: unknown; direction?: unknown; side?: unknown; branch?: unknown };
    if (!EXTERNAL_ASSETS.includes(ext.asset as string)) {
      fail('D073', `${base}/asset`, `Connection ${connId}: unknown external asset "${ext.asset}"`);
    }
    if (typeof ext.label !== 'string') {
      fail('D074', `${base}/label`, `Connection ${connId}: invalid external label`);
    }
    if (ext.direction !== undefined && !['up', 'down', 'left', 'right'].includes(ext.direction as string)) {
      fail('D075', `${base}/direction`, `Connection ${connId}: invalid external direction`);
    }
    if (ext.side !== undefined && ext.side !== 'left' && ext.side !== 'right') {
      fail('D076', `${base}/side`, `Connection ${connId}: invalid lane side`);
    }
    if (ext.asset === 'transformer3w') {
      const b = ext.branch as { id?: unknown; label?: unknown } | undefined;
      if (!b || typeof b !== 'object') {
        fail(
          'D077',
          `${base}/branch`,
          `Connection ${connId}: a three-winding transformer needs a branch (its third winding)`
        );
      } else if (typeof b.id !== 'string' || !b.id) {
        fail('D078', `${base}/branch/id`, `Connection ${connId}: branch without id`);
      } else if (typeof b.label !== 'string') {
        fail('D079', `${base}/branch/label`, `Connection ${connId}: invalid branch label`);
      }
    } else if (ext.branch !== undefined) {
      fail(
        'D080',
        `${base}/branch`,
        `Connection ${connId}: only a three-winding transformer (transformer3w) has a branch`
      );
    }
    return;
  }
  fail('D081', `${base}/kind`, `Connection ${connId}: unknown endpoint kind`);
}

// v1 → v2 is a pure widening: `tap` and `side` are both optional and derived
// when absent, so nothing in existing documents needs rewriting. Registering
// the identity migration lets the version bump upgrade v1 files on load.
registerDiagramMigration(1, (json) => ({ ...json, version: 2 }));

function isGeoLocation(v: unknown): v is GeoLocation {
  if (!v || typeof v !== 'object') return false;
  const { lat, lng } = v as Record<string, unknown>;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}
