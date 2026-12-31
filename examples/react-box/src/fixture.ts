/**
 * Demo fixture for the grid-level "box" view. Entirely FICTIONAL — invented
 * substation names and integer bus ids; no real network data belongs in this
 * repo.
 *
 * Each box is a real child diagram: a minimal SLD whose external feeders carry
 * stable ids, so the composite's box-lines anchor to them and stay live when a
 * box moves. Zoomed out the child renders as a voltage-coloured box; the
 * box/detail toggle (or an explorer fly-in) reveals the SLD underneath.
 *
 * Most subs are single bus. CHARLIE is a **double bus with a coupler**: feeders
 * hang above BB1 or below BB2 (each on one fixed bar) and a coupler position
 * sits between the bars. Each bar carries its own integer bus id in `data`;
 * switching state is the core's first-class `Position.state` (absent = closed).
 * The coupler starts open, so the bars are two electrical nodes (see
 * `topology.ts`) and the box view shows two boxes (`39770`, `39771`) joined by a
 * muted tie; closed, they'd merge into one box labelled `39770 / 39771`.
 */
import {
  CompositeDocument,
  CompositeLine,
  CompositeTower,
  DiagramInstance,
  MapResolver,
  Serializer,
  buildDocument,
  type CompositeLineKind,
  type CompositeTowerJson,
  type ExternalDirection,
  type LineVertexJson,
  type BaySpec,
  type SldDocument
} from '@sld-kit/core';
import type { SiteTags } from './tags';

/**
 * One bay and the feeder leaving it. They are two elements in the model, each
 * with its own text:
 *  - `label` is the **bay's** short code, the `Position` label drawn inside its
 *    box in the detail SLD (`D2`);
 *  - `name` is the **feeder's** label, the external endpoint's label drawn at
 *    its arrow, and on the hanging tie in box view (`Consumer 2 (350 MW)`). The
 *    substation editor's dialog shows it as "Name". Omitted, the feeder reuses
 *    the bay code, as most feeders here do (a line bay `L1` feeding line `L1`).
 */
interface Feeder {
  id: string;
  /** The bay's short code: its position label in the detail SLD. */
  label: string;
  /** The feeder's own label (its arrow / hanging tie); defaults to `label`. */
  name?: string;
  direction: ExternalDirection;
  /** Type of the bay, and so the asset its feeder leads to (default `line`). */
  type?: 'line' | 'demand' | 'transformer';
  /** Which bar a double-bus bay hangs off (1 = above BB1, 2 = below BB2). Ignored on single bus. */
  bar?: 1 | 2;
  /** Double bus: pin the bay to this column (default: the next free one on its side). */
  col?: number;
}

interface Sub {
  id: string;
  name: string;
  /** One bus id per bar: one entry = single bus, two = double bus with a coupler. */
  buses: number[];
  kv: number;
  x: number;
  y: number;
  feeders: Feeder[];
  /** Fictional tags for the layer filter (`meta.data`). */
  tags: SiteTags;
}

/** Stable position id for the bay feeding `feederId` (feeder ids are unique in the fixture). */
export const bayId = (feederId: string) => `pos-${feederId}`;

/** Stable id of a double-bus sub's coupler position. */
export const COUPLER_ID = 'coupler';

/**
 * A substation whose feeders are the box's connection terminals. Single bus:
 * one bar (row 0) with a bay per feeder below it. Double bus: BB1 (row 1) and
 * BB2 (row 3) with the coupler between them (row 2); bar-1 bays sit above BB1
 * (row 0), bar-2 bays below BB2 (row 4), so each bay wires to exactly one bar.
 */
function buildSub(sub: Sub): SldDocument {
  const meta = { id: sub.id, name: sub.name, substation: sub.name, voltageKv: sub.kv, data: sub.tags };
  const bay = (f: Feeder, col: number, row: number): BaySpec => ({
    col,
    positions: [
      {
        id: bayId(f.id),
        type: f.type ?? 'line',
        label: f.label,
        row,
        feeder: {
          asset: f.type ?? 'line',
          label: f.name ?? f.label,
          direction: f.direction,
          id: f.id
        }
      }
    ]
  });

  if (sub.buses.length === 1) {
    return buildDocument({
      meta,
      busbars: [{ id: 'bb', label: 'BB', row: 0, data: { busId: sub.buses[0] } }],
      bays: sub.feeders.map((f, i) => bay(f, i, 1))
    });
  }

  const top = sub.feeders.filter((f) => (f.bar ?? 1) === 1);
  const bottom = sub.feeders.filter((f) => f.bar === 2);
  // Bottom bays fill the columns right of the coupler, unless pinned to one.
  let next = top.length + 1;
  const bottomCol = (f: Feeder) => f.col ?? next++;
  return buildDocument({
    meta,
    busbars: [
      { id: 'bb-1', label: 'BB1', row: 1, data: { busId: sub.buses[0] } },
      { id: 'bb-2', label: 'BB2', row: 3, data: { busId: sub.buses[1] } }
    ],
    bays: [
      ...top.map((f, i) => bay(f, i, 0)),
      // The coupler starts OPEN: the bars run split, so CHARLIE shows as two boxes
      // (39770 tied to ALPHA, 39771 to DELTA + the demand) joined by a muted tie.
      { col: top.length, positions: [{ id: COUPLER_ID, type: 'coupler', label: 'BC', row: 2, state: 'open' }] },
      ...bottom.map((f) => bay(f, bottomCol(f), 4))
    ]
  });
}

// ── The six fictional substations ────────────────────────────────────────────
const SUBS: Sub[] = [
  {
    id: 'lib-alpha',
    name: 'ALPHA',
    buses: [29925],
    kv: 400,
    x: 0,
    y: 0,
    tags: { community: 'Highmoor', commissioning: 'In service' },
    feeders: [
      { id: 'alpha-bravo', label: 'L1', direction: 'right' },
      { id: 'alpha-charlie', label: 'T1', direction: 'down', type: 'transformer' }
    ]
  },
  {
    id: 'lib-bravo',
    name: 'BRAVO',
    buses: [29915],
    kv: 400,
    x: 560,
    y: 0,
    tags: { community: 'Eastmarch', commissioning: 'In service' },
    // Two transformers to a distribution grid that isn't drawn: each hangs from
    // the box, its lead ending in an arrowhead.
    feeders: [
      { id: 'bravo-alpha', label: 'L1', direction: 'left' },
      { id: 'bravo-t1', label: 'T1', name: 'T1 (66 kV)', direction: 'down', type: 'transformer' },
      { id: 'bravo-t2', label: 'T2', name: 'T2 (66 kV)', direction: 'down', type: 'transformer' }
    ]
  },
  {
    // Double bus: T1 (to ALPHA) on BB1; L2 (to DELTA) and two demands on BB2,
    // D3 right below T1. Their long names crowd the box's bottom edge, so the
    // box view staggers the two hanging ties.
    id: 'lib-charlie',
    name: 'CHARLIE',
    buses: [39770, 39771],
    kv: 220,
    x: 0,
    y: 430,
    tags: { community: 'Westholm', commissioning: 'In service' },
    feeders: [
      { id: 'charlie-alpha', label: 'T1', direction: 'up', type: 'transformer', bar: 1 },
      { id: 'charlie-delta', label: 'L2', direction: 'right', bar: 2 },
      { id: 'charlie-foxtrot', label: 'L4', direction: 'right', bar: 2 },
      { id: 'charlie-dem', label: 'D2', name: 'Consumer 2 (350 MW)', direction: 'down', type: 'demand', bar: 2 },
      {
        id: 'charlie-dem3',
        label: 'D3',
        name: 'Consumer 3 (400 MW)',
        direction: 'down',
        type: 'demand',
        bar: 2,
        col: 0
      }
    ]
  },
  {
    id: 'lib-delta',
    name: 'DELTA',
    buses: [39910],
    kv: 220,
    x: 850,
    y: 418,
    tags: { community: 'Westholm', commissioning: 'In service' },
    feeders: [
      { id: 'delta-charlie', label: 'L2', direction: 'left' },
      { id: 'delta-echo', label: 'C1', direction: 'right' }
    ]
  },
  {
    id: 'lib-echo',
    name: 'ECHO',
    buses: [39775],
    kv: 220,
    x: 1360,
    y: 418,
    tags: { community: 'Southreach', commissioning: 'Under construction' },
    // L5 leaves for a region this grid doesn't have: an arrow with its name.
    feeders: [
      { id: 'echo-delta', label: 'C1', direction: 'left' },
      { id: 'echo-north', label: 'L5', name: 'To Northland', direction: 'up' },
      { id: 'echo-foxtrot', label: 'L3', direction: 'down' }
    ]
  },
  {
    id: 'lib-foxtrot',
    name: 'FOXTROT',
    buses: [39831],
    kv: 220,
    x: 1360,
    y: 860,
    tags: { community: 'Southreach', commissioning: 'Planned' },
    feeders: [
      { id: 'foxtrot-echo', label: 'L3', direction: 'up' },
      { id: 'foxtrot-charlie', label: 'L4', direction: 'left' },
      { id: 'foxtrot-dem', label: 'D1', name: 'Consumer 1 (500 MW)', direction: 'down', type: 'demand' }
    ]
  }
];

/**
 * The fictional towers of the CHARLIE double circuit (codes `T-1`…`T-5`). T-1
 * and T-4 are pinned (`x`/`y`); the rest ride their lines. `data.cim` carries
 * the CIM attributes the CIM export reads: `constructionKind` is the IEC 61968
 * `TowerConstructionKind`. Tension (strain) towers anchor the conductors where
 * the route turns or ends; suspension towers carry them along straight runs.
 */
const tension = () => ({ cim: { constructionKind: 'tension' } });
const suspension = () => ({ cim: { constructionKind: 'suspension' } });
const TOWERS: CompositeTowerJson[] = [
  { id: 't-1', name: 'T-1', x: 540, y: 466, data: tension() },
  { id: 't-2', name: 'T-2', data: suspension() },
  { id: 't-3', name: 'T-3', data: suspension() },
  { id: 't-4', name: 'T-4', x: 700, y: 466, data: tension() },
  { id: 't-5', name: 'T-5', data: suspension() }
];

const anchor = (instanceId: string, connectionId: string): LineVertexJson => ({
  kind: 'anchor',
  instanceId,
  connectionId
});

// ── Line ratings (numeric labels) ────────────────────────────────────────────
/**
 * A rating reading for one composite line, mimicking a feed from the consumer's
 * electrical model (like the power-flow example's `POWER_FLOW_READINGS`). All
 * values FICTIONAL. Transformers carry an `mva` rating instead of a capacity.
 * Lines with no reading show no label — "exceptions are the norm".
 */
export interface LineRating {
  /** The `CompositeLine` id the reading addresses. */
  id: string;
  /**
   * Seasonal capacity (MW): always four slots in season order, any of which may
   * be empty. In practice either 2 values (winter + summer) or all 4.
   */
  capacity?: SeasonalCapacity;
  mva?: number;
}

/**
 * Four ordered seasonal slots. An empty slot is `undefined` (or `null` once the
 * document has been through JSON, which can't hold `undefined` in arrays).
 */
export type SeasonalCapacity = [
  winter: number | null | undefined,
  spring: number | null | undefined,
  summer: number | null | undefined,
  autumn: number | null | undefined
];

/** Shape folded into `CompositeLine.data` (core never reads it). */
export interface LineRatingData {
  ratings: Omit<LineRating, 'id'>;
}

export const LINE_RATINGS: LineRating[] = [
  { id: 'l-alpha-bravo', capacity: [1500, 1200, 1100, 1300] },
  { id: 'l-alpha-charlie', mva: 600 },
  { id: 'l-charlie-delta', capacity: [575, 510, 370, 455] },
  { id: 'l-delta-echo', capacity: [150, undefined, 100, undefined] } // winter/summer only
  // l-echo-foxtrot: deliberately unlabelled.
];

/** A line's `data` from its rating reading, if it has one (folded in when the line is built). */
export function ratingData(lineId: string, readings: LineRating[] = LINE_RATINGS): LineRatingData | undefined {
  const reading = readings.find((r) => r.id === lineId);
  if (!reading) return undefined;
  return { ratings: { capacity: reading.capacity, mva: reading.mva } };
}

/**
 * Format a seasonal capacity as label rows, like the reference drawings: all
 * four seasons give two rows, `winter/spring` over `summer/autumn`; winter +
 * summer only give one row, `winter/summer`. Empty slots are skipped.
 */
export function formatCapacity([winter, spring, summer, autumn]: SeasonalCapacity): string[] {
  const join = (...vals: (number | null | undefined)[]) => vals.filter((v) => v != null).join('/');
  const seasonal = spring != null || autumn != null;
  const rows = seasonal ? [join(winter, spring), join(summer, autumn)] : [join(winter, summer)];
  return rows.filter((r) => r.length > 0);
}

/**
 * The layout's `lineLabels` resolver: format a line's ratings into label rows
 * (`1200/1500`, `600 MVA`). This is where the consumer decides what a label says.
 */
export function ratingLabels(line: CompositeLine): string[] | null {
  const r = (line.data as LineRatingData | undefined)?.ratings;
  if (!r) {
    const [first] = caseRatings(line);
    return first ? [`${Math.round(first)} MVA`] : null;
  }
  if (r.mva != null) return [`${r.mva} MVA`];
  return r.capacity ? formatCapacity(r.capacity) : null;
}

/**
 * The ratings (MVA) a line brings from a PSS/E case (`data.psse`): its branch's,
 * or its transformer's first winding's. Shown until the line gets its own.
 */
export function caseRatings(line: CompositeLine): number[] {
  const psse = (line.data as { psse?: { ratings?: number[]; windings?: { ratings: number[] }[] } } | undefined)?.psse;
  return (psse?.ratings ?? psse?.windings?.[0]?.ratings ?? []).filter((v) => v > 0);
}

/** Build the box composite: the six boxes plus lines of every kind between them. */
export function buildBoxComposite(): CompositeDocument {
  const resolver = new MapResolver(new Map(SUBS.map((s) => [s.id, Serializer.toJSON(buildSub(s))])));

  // `defaultRouting: 'orthogonal'` selects the floating-connector auto router
  // (attach per view + computed bends), so lines stay orthogonal and attached
  // regardless of where the boxes sit. Individual lines can override with their
  // own `routing`. `autoFacing: true` demos the flexible archetype: a feeder's
  // exit side is derived from the live box positions, so dragging a box across
  // its peer flips which edge the tie leaves from — live, no code change. The
  // authored feeder directions stay the physical-truth base (a manual pin still
  // wins over auto).
  const composite = new CompositeDocument({
    id: 'box-overview',
    name: 'Example grid — box view',
    boxMode: true,
    defaultRouting: 'orthogonal',
    autoFacing: true
  });

  const BELOW = { along: 'middle', side: 'below', orientation: 'parallel' } as const;

  // Instance id === library id here (each bus placed once), so anchors read clearly.
  for (const s of SUBS) composite.addChild(DiagramInstance.of({ id: s.id, libraryId: s.id, x: s.x, y: s.y }));

  // Overhead lines (solid), a transformer (circles) and a cable (dashed).
  // Stable ids so the rating readings can address each line.
  // Each line carries its rating reading (if any) in `data`, set at construction.
  // A line may also carry its own name, drawn by the core layout (here below the
  // horizontal tie, clear of its rating rows above it).
  const addLine = (id: string, vertices: LineVertexJson[], kind: CompositeLineKind, name?: string) =>
    composite.addLine(new CompositeLine(id, vertices, kind, undefined, ratingData(id), name, name ? BELOW : undefined));
  addLine(
    'l-alpha-bravo',
    [anchor('lib-alpha', 'alpha-bravo'), anchor('lib-bravo', 'bravo-alpha')],
    'line',
    'L-220 kV Alpha-Bravo'
  );
  addLine(
    'l-alpha-charlie',
    [anchor('lib-alpha', 'alpha-charlie'), anchor('lib-charlie', 'charlie-alpha')],
    'transformer'
  );
  // A double circuit: L2 (CHARLIE–DELTA) and L4 (CHARLIE–FOXTROT) share a row
  // of towers out of CHARLIE, then split after T-4. T-1 and T-4 are pinned (the
  // routes pass through them); the others ride the lines, spaced evenly
  // between their pinned neighbours, without bending them. T-5 carries L4 alone.
  for (const t of TOWERS) composite.addTower(CompositeTower.fromJSON(t));
  const via = (...ids: string[]): LineVertexJson[] => ids.map((towerId) => ({ kind: 'tower', towerId }));
  addLine(
    'l-charlie-delta',
    [anchor('lib-charlie', 'charlie-delta'), ...via('t-1', 't-2', 't-3', 't-4'), anchor('lib-delta', 'delta-charlie')],
    'line'
  );
  addLine(
    'l-charlie-foxtrot',
    [
      anchor('lib-charlie', 'charlie-foxtrot'),
      ...via('t-1', 't-2', 't-3', 't-4', 't-5'),
      anchor('lib-foxtrot', 'foxtrot-charlie')
    ],
    'line'
  );
  addLine('l-delta-echo', [anchor('lib-delta', 'delta-echo'), anchor('lib-echo', 'echo-delta')], 'cable');
  addLine('l-echo-foxtrot', [anchor('lib-echo', 'echo-foxtrot'), anchor('lib-foxtrot', 'foxtrot-echo')], 'line');

  // The demands (D1–D3) need no line: in box view the layout draws every
  // feeder to an asset that ends at a child (load, generator, reactor…) leaving
  // its box, with its glyph and label.

  composite.resolveChildren(resolver);

  return composite;
}

/** Voltage bucket: each band snaps to its nearest standard level (kV). */
function voltageBucket(kv: number | undefined): 400 | 220 | 132 | 66 | null {
  if (kv == null) return null;
  if (kv >= 300) return 400;
  if (kv >= 200) return 220;
  if (kv >= 100) return 132;
  if (kv >= 50) return 66;
  return null;
}

/** Voltage bucket → the `sld-volt-*` class the app CSS maps to `--sld-pos`. */
export function voltageClass(kv: number | undefined): string {
  const bucket = voltageBucket(kv);
  return bucket == null ? 'sld-volt-unknown' : `sld-volt-${bucket}`;
}

/** Voltage bucket → a light fill colour (the import dialog's map preview). */
const VOLTAGE_FILLS = { 400: '#fee2e2', 220: '#dcfce7', 132: '#dbeafe', 66: '#fae8ff' } as const;
export function voltageFill(kv: number | undefined): string {
  const bucket = voltageBucket(kv);
  return bucket == null ? '#f1f5f9' : VOLTAGE_FILLS[bucket];
}
