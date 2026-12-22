import { LABEL_ANCHORS, type ExternalDirection, type LabelAnchor } from '../diagram/types';
import { SldParseError, jsonPointer, type CheckResult } from '../errors';
import type { CompositeRuleCode } from '../rules';
import {
  DEFAULT_LINE_KIND,
  LINE_NAME_ALONGS,
  LINE_NAME_ORIENTATIONS,
  LINE_NAME_SIDES,
  normalizeQuarterTurn,
  type CompositeDocumentJson,
  type CompositeLineJson,
  type CompositeTowerJson,
  type DiagramInstanceJson,
  type LineNamePlacement,
  type LineVertexJson
} from './types';

// Additive schema. v2 introduced line `kind` and `meta.boxMode`, and also carries
// per-instance `portDirections` (feeder exit-direction pins) and
// `meta.autoFacing` — both optional with defaults (missing `portDirections` →
// none, missing `autoFacing` → strict) and per-instance `locked` (missing →
// unlocked), so no version bump or structural
// migration is required. v1 documents load transparently (missing `kind` →
// `line`, missing `boxMode` → detailed). Line `name`/`namePlacement` are
// optional too (missing → unnamed / default placement), and so are `towers`
// and the `tower` line vertex (missing → none).
/** The composite format version this package reads and writes. */
export const COMPOSITE_SCHEMA_VERSION = 2;

/** The four valid feeder exit directions, for pin validation. */
const EXTERNAL_DIRECTIONS = ['up', 'down', 'left', 'right'] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;
const normalizeAngle = (a: number) => round2(((a % 360) + 360) % 360);

/**
 * Validate (and migrate) unknown input into a well-formed composite JSON,
 * throwing the first {@link SldParseError} on malformed data. Use
 * {@link checkComposite} to collect every problem instead.
 *
 * Dangling `libraryId`s are legal — they render as placeholders.
 */
export function validateComposite(input: unknown): CompositeDocumentJson {
  const { errors, doc } = parseComposite(input);
  if (!doc) throw errors[0];
  return doc;
}

/**
 * Non-throwing validation: `{ ok, errors }` with the full list of problems
 * (English, user-presentable) — the composite twin of `checkDiagram`, for an
 * import report or an LLM fixing generated JSON in one pass.
 */
export function checkComposite(input: unknown): CheckResult {
  const { errors } = parseComposite(input);
  return { ok: errors.length === 0, errors };
}

type Fail = (code: CompositeRuleCode, path: string, message: string) => void;

/**
 * Validate (and migrate) unknown input, collecting every problem instead of
 * throwing on the first; mirrors the diagram parser. Returns the errors and,
 * when there are none, the normalized composite JSON.
 *
 * Errors are pushed in the order the throw-on-first path used, so `errors[0]`
 * is exactly what `validateComposite` throws. A few failures are fatal (nothing
 * more can be checked) and stop collection early; the rest accumulate.
 */
function parseComposite(input: unknown): { errors: SldParseError[]; doc?: CompositeDocumentJson } {
  const errors: SldParseError[] = [];
  const fail: Fail = (code, path, msg) => errors.push(new SldParseError(msg, { code, path }));

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    fail('C001', '', 'Composite is not a valid JSON object');
    return { errors };
  }
  const json = input as Record<string, unknown>;

  // Accept the current schema and any older one; reject only versions newer
  // than we understand (forward compat we can't honor). There are no versions
  // below the current one yet — when past versions actually diverge in shape,
  // per-version migrations slot in here.
  if (typeof json.version !== 'number' || !Number.isInteger(json.version)) {
    fail('C002', '/version', 'Missing composite schema version number');
    return { errors };
  }
  if (json.version > COMPOSITE_SCHEMA_VERSION) {
    fail('C003', '/version', `Unsupported composite version ${json.version} (maximum: ${COMPOSITE_SCHEMA_VERSION})`);
    return { errors };
  }

  if (json.kind !== 'composite') {
    fail('C004', '/kind', 'Document is not a composite');
    return { errors };
  }

  const meta = json.meta as Record<string, unknown> | undefined;
  if (!meta || typeof meta !== 'object') {
    fail('C010', '/meta', 'Missing meta block');
  } else {
    if (typeof meta.id !== 'string' || !meta.id) fail('C011', '/meta/id', 'Invalid meta.id');
    if (typeof meta.name !== 'string') fail('C012', '/meta/name', 'Invalid meta.name');
  }

  if (!Array.isArray(json.children)) {
    fail('C020', '/children', 'Missing child list');
    return { errors };
  }
  const children = parseChildren(json.children as Record<string, unknown>[], fail);
  const towers = parseTowers(json.towers, fail);
  const lines = parseLines(json.lines, towers.ids, fail);

  if (errors.length > 0 || !meta) return { errors };

  const now = new Date().toISOString();
  return {
    errors,
    doc: {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: {
        id: meta.id as string,
        name: meta.name as string,
        createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : now,
        updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : now,
        ...(typeof meta.boxMode === 'boolean' ? { boxMode: meta.boxMode } : {}),
        ...(typeof meta.autoFacing === 'boolean' ? { autoFacing: meta.autoFacing } : {}),
        ...(typeof meta.defaultRouting === 'string' && meta.defaultRouting
          ? { defaultRouting: meta.defaultRouting }
          : {})
      },
      children,
      lines,
      ...(towers.list.length ? { towers: towers.list } : {})
    }
  };
}

/** Validate the child list; a child with any problem is reported and left out. */
function parseChildren(rawChildren: Record<string, unknown>[], fail: Fail): DiagramInstanceJson[] {
  const ids = new Set<string>();
  const children: DiagramInstanceJson[] = [];
  for (const [i, child] of rawChildren.entries()) {
    const at = (...rest: (string | number)[]) => jsonPointer('children', i, ...rest);
    if (typeof child?.id !== 'string' || !child.id) {
      fail('C021', at('id'), 'Child without id');
      continue;
    }
    const id = child.id;
    let ok = true;
    const childFail: Fail = (code, path, msg) => {
      ok = false;
      fail(code, path, msg);
    };
    if (ids.has(id)) childFail('C022', at('id'), `Duplicate child id: ${id}`);
    ids.add(id);
    if (typeof child.libraryId !== 'string' || !child.libraryId) {
      childFail('C023', at('libraryId'), `Child ${id}: invalid libraryId`);
    }
    if (!isFinite(child.x) || !isFinite(child.y) || !isFinite(child.angleDeg)) {
      childFail('C024', at(), `Child ${id}: invalid transform`);
    }
    if (child.labelAnchor !== undefined && !LABEL_ANCHORS.includes(child.labelAnchor as LabelAnchor)) {
      childFail('C025', at('labelAnchor'), `Child ${id}: invalid labelAnchor`);
    }
    if (child.labelDirection !== undefined && !isFinite(child.labelDirection)) {
      childFail('C026', at('labelDirection'), `Child ${id}: invalid labelDirection`);
    }
    const portDirections = parsePortDirections(child.portDirections, id, at('portDirections'), childFail);
    if (child.locked !== undefined && typeof child.locked !== 'boolean') {
      childFail('C029', at('locked'), `Child ${id}: invalid locked (expected true or false)`);
    }
    if (!ok) continue;
    children.push({
      id,
      libraryId: child.libraryId as string,
      x: round2(child.x as number),
      y: round2(child.y as number),
      angleDeg: normalizeAngle(child.angleDeg as number),
      labelAnchor: (child.labelAnchor as LabelAnchor | undefined) ?? 'top-left',
      labelDirection: normalizeQuarterTurn((child.labelDirection as number | undefined) ?? 0),
      ...(portDirections ? { portDirections } : {}),
      ...(child.locked === true ? { locked: true } : {})
    });
  }
  return children;
}

/**
 * Validate a child's feeder exit-direction pins: an object mapping connection
 * ids to one of the four {@link ExternalDirection}s. Returns `undefined` when
 * absent or empty (so it's omitted from the roundtrip, like an unset pin).
 */
function parsePortDirections(
  input: unknown,
  childId: string,
  base: string,
  fail: Fail
): Record<string, ExternalDirection> | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    fail('C027', base, `Child ${childId}: invalid portDirections`);
    return undefined;
  }
  const out: Record<string, ExternalDirection> = {};
  for (const [connectionId, dir] of Object.entries(input as Record<string, unknown>)) {
    if (!EXTERNAL_DIRECTIONS.includes(dir as ExternalDirection)) {
      fail(
        'C028',
        base + jsonPointer(connectionId),
        `Child ${childId}: invalid port direction "${String(dir)}" for ${connectionId}`
      );
      continue;
    }
    out[connectionId] = dir as ExternalDirection;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Validate the manual-line list; a line with any problem is reported and left
 * out. Anchors may reference missing children — like dangling `libraryId`s,
 * they simply don't resolve at layout time.
 */
function parseLines(input: unknown, towerIds: ReadonlySet<string>, fail: Fail): CompositeLineJson[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    fail('C040', '/lines', 'Invalid line list');
    return [];
  }

  const ids = new Set<string>();
  const lines: CompositeLineJson[] = [];
  for (const [i, raw] of (input as Record<string, unknown>[]).entries()) {
    const at = (...rest: (string | number)[]) => jsonPointer('lines', i, ...rest);
    if (typeof raw?.id !== 'string' || !raw.id) {
      fail('C041', at('id'), 'Line without id');
      continue;
    }
    const id = raw.id;
    let ok = true;
    const lineFail: Fail = (code, path, msg) => {
      ok = false;
      fail(code, path, msg);
    };
    if (ids.has(id)) lineFail('C042', at('id'), `Duplicate line id: ${id}`);
    ids.add(id);
    if (raw.kind !== undefined && (typeof raw.kind !== 'string' || !raw.kind)) {
      lineFail('C043', at('kind'), `Line ${id}: invalid kind`);
    }
    if (raw.routing !== undefined && (typeof raw.routing !== 'string' || !raw.routing)) {
      lineFail('C044', at('routing'), `Line ${id}: invalid routing`);
    }
    if (raw.name !== undefined && typeof raw.name !== 'string') {
      lineFail('C045', at('name'), `Line ${id}: invalid name`);
    }
    if (raw.namePlacement !== undefined && !isLineNamePlacement(raw.namePlacement)) {
      lineFail('C046', at('namePlacement'), `Line ${id}: invalid name placement`);
    }
    if (!Array.isArray(raw.vertices) || raw.vertices.length < 2) {
      lineFail('C047', at('vertices'), `Line ${id}: needs at least two vertices`);
      continue;
    }
    const vertices: LineVertexJson[] = [];
    const rawVertices = raw.vertices as Record<string, unknown>[];
    const passed = new Set<string>();
    for (const [j, v] of rawVertices.entries()) {
      if (v?.kind === 'point') {
        if (!isFinite(v.x) || !isFinite(v.y)) lineFail('C048', at('vertices', j), `Line ${id}: invalid point vertex`);
        else vertices.push({ kind: 'point', x: round2(v.x), y: round2(v.y) });
      } else if (v?.kind === 'rel') {
        if (!isFinite(v.t) || !isFinite(v.ox) || !isFinite(v.oy))
          lineFail('C049', at('vertices', j), `Line ${id}: invalid rel vertex`);
        else vertices.push({ kind: 'rel', t: round2(v.t), ox: round2(v.ox), oy: round2(v.oy) });
      } else if (v?.kind === 'anchor') {
        if (
          typeof v.instanceId !== 'string' ||
          !v.instanceId ||
          typeof v.connectionId !== 'string' ||
          !v.connectionId
        ) {
          lineFail('C050', at('vertices', j), `Line ${id}: invalid anchor vertex`);
        } else {
          vertices.push({ kind: 'anchor', instanceId: v.instanceId, connectionId: v.connectionId });
        }
      } else if (v?.kind === 'tower') {
        if (typeof v.towerId !== 'string' || !v.towerId) {
          lineFail('C052', at('vertices', j), `Line ${id}: invalid tower vertex`);
        } else if (j === 0 || j === rawVertices.length - 1) {
          lineFail('C054', at('vertices', j), `Line ${id}: a tower can't be a line end`);
        } else if (!towerIds.has(v.towerId)) {
          lineFail('C053', at('vertices', j, 'towerId'), `Line ${id}: unknown tower ${v.towerId}`);
        } else if (passed.has(v.towerId)) {
          lineFail('C055', at('vertices', j, 'towerId'), `Line ${id}: passes tower ${v.towerId} twice`);
        } else {
          passed.add(v.towerId);
          vertices.push({ kind: 'tower', towerId: v.towerId });
        }
      } else {
        lineFail('C051', at('vertices', j, 'kind'), `Line ${id}: unknown vertex kind`);
      }
    }
    if (!ok) continue;
    lines.push({
      id,
      kind: (raw.kind as string | undefined) ?? DEFAULT_LINE_KIND,
      ...(raw.routing !== undefined ? { routing: raw.routing as string } : {}),
      vertices,
      // Opaque, consumer-owned: passed through untouched, never validated.
      ...(raw.data !== undefined ? { data: raw.data } : {}),
      ...(raw.name ? { name: raw.name as string } : {}),
      ...(raw.name && raw.namePlacement ? { namePlacement: { ...(raw.namePlacement as LineNamePlacement) } } : {})
    });
  }
  return lines;
}

/**
 * Validate the tower list; a tower with any problem is reported and left out.
 * `ids` holds every tower id seen (valid tower or not), so a line attached to a
 * broken tower reports that tower's problem only, not a dangling reference too.
 */
function parseTowers(input: unknown, fail: Fail): { list: CompositeTowerJson[]; ids: Set<string> } {
  const ids = new Set<string>();
  const list: CompositeTowerJson[] = [];
  if (input === undefined) return { list, ids };
  if (!Array.isArray(input)) {
    fail('C060', '/towers', 'Invalid tower list');
    return { list, ids };
  }
  for (const [i, raw] of (input as Record<string, unknown>[]).entries()) {
    const at = (...rest: (string | number)[]) => jsonPointer('towers', i, ...rest);
    if (typeof raw?.id !== 'string' || !raw.id) {
      fail('C061', at('id'), 'Tower without id');
      continue;
    }
    const id = raw.id;
    let ok = true;
    const towerFail: Fail = (code, path, msg) => {
      ok = false;
      fail(code, path, msg);
    };
    if (ids.has(id)) towerFail('C062', at('id'), `Duplicate tower id: ${id}`);
    ids.add(id);
    const badX = raw.x !== undefined && !isFinite(raw.x);
    const badY = raw.y !== undefined && !isFinite(raw.y);
    if (badX || badY) towerFail('C063', at(badX ? 'x' : 'y'), `Tower ${id}: invalid position`);
    else if ((raw.x === undefined) !== (raw.y === undefined)) {
      towerFail('C064', at(raw.x === undefined ? 'x' : 'y'), `Tower ${id}: give both x and y, or neither`);
    }
    if (raw.name !== undefined && typeof raw.name !== 'string')
      towerFail('C065', at('name'), `Tower ${id}: invalid name`);
    if (raw.axis !== undefined && raw.axis !== 'h' && raw.axis !== 'v') {
      towerFail('C066', at('axis'), `Tower ${id}: invalid axis (expected h or v)`);
    }
    if (
      raw.circuitOrder !== undefined &&
      (!Array.isArray(raw.circuitOrder) || raw.circuitOrder.some((l) => typeof l !== 'string'))
    ) {
      towerFail('C067', at('circuitOrder'), `Tower ${id}: invalid circuitOrder`);
    }
    if (raw.locked !== undefined && typeof raw.locked !== 'boolean') {
      towerFail('C068', at('locked'), `Tower ${id}: invalid locked (expected true or false)`);
    }
    if (!ok) continue;
    const order = (raw.circuitOrder as string[] | undefined)?.filter((l) => l);
    list.push({
      id,
      ...(raw.name ? { name: raw.name as string } : {}),
      ...(isFinite(raw.x) && isFinite(raw.y) ? { x: round2(raw.x), y: round2(raw.y) } : {}),
      ...(raw.axis ? { axis: raw.axis as 'h' | 'v' } : {}),
      ...(order?.length ? { circuitOrder: order } : {}),
      ...(raw.locked === true ? { locked: true } : {}),
      // Opaque, consumer-owned: passed through untouched, never validated.
      ...(raw.data !== undefined ? { data: raw.data } : {})
    });
  }
  return { list, ids };
}

function isLineNamePlacement(v: unknown): v is LineNamePlacement {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return (
    (LINE_NAME_ALONGS as readonly unknown[]).includes(p.along) &&
    (LINE_NAME_SIDES as readonly unknown[]).includes(p.side) &&
    (LINE_NAME_ORIENTATIONS as readonly unknown[]).includes(p.orientation)
  );
}

function isFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
