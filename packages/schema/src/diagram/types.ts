/**
 * The single-diagram JSON format: the shapes a `.json` diagram file holds.
 *
 * Every type here is part of the persisted format (validated by
 * `validateDiagram`, described by `diagram.v2.schema.json`), so changing one is
 * a format change and must go through a version bump + migration.
 */

/**
 * A stable element id, unique within its document (UUIDs recommended). Elements
 * reference each other only by id, never by geometry.
 * @minLength 1
 */
export type ElementId = string;

/**
 * The position types shipped as defaults. They seed IDE autocompletion, the
 * default theme / naming-prefix maps and the adapters' type pickers, but
 * `PositionType` is open (see below): consumers may use any string to model
 * domain-specific bay types. The ones listed in {@link EXTERNAL_POSITION_TYPES}
 * double as `ExternalAssetKind`s — such a bay auto-spawns the matching external
 * glyph.
 */
export const DEFAULT_POSITION_TYPES = [
  'line',
  'transformer',
  'central',
  'renewable',
  'reserve',
  'storage',
  'demand',
  'reactor',
  'machine',
  'coupler'
] as const;

/**
 * Functional type of a position (posición) — drives its export color and
 * auto-naming prefix. Open string: the `DEFAULT_POSITION_TYPES` are suggested
 * in autocompletion, but any non-empty string is accepted. Unknown types render
 * with the theme's fallback palette and auto-name from the type string itself.
 * The `(string & {})` intersection keeps the literal suggestions while widening
 * the type to every string.
 * @minLength 1
 */
export type PositionType = (typeof DEFAULT_POSITION_TYPES)[number] | (string & {});

/**
 * Every kind of asset an external connection arrow can point to, in display
 * order. The single source for UI pickers (the adapters' external-asset
 * popover, an app's properties dialog) and for the validator, so a new kind
 * can't be forgotten in one of them.
 *
 * `reactor` is a shunt reactor (inductor coil glyph) and `machine` a
 * synchronous machine (circle with "SM": generator, condenser or motor).
 *
 * `transformer3w` is a three-winding transformer (three circles). Its endpoint
 * carries a second end, `branch`, for the third winding (see {@link Endpoint});
 * it is never auto-spawned, since that end needs its own label.
 */
export const EXTERNAL_ASSET_KINDS = [
  'line',
  'transformer',
  'transformer3w',
  'renewable',
  'storage',
  'demand',
  'reactor',
  'machine'
] as const;

/** Kind of asset an external connection arrow points to (see {@link EXTERNAL_ASSET_KINDS}). */
export type ExternalAssetKind = (typeof EXTERNAL_ASSET_KINDS)[number];

/**
 * Position types that carry an external asset arrow, mapped 1:1 to the
 * `ExternalAssetKind` of the same name: inserting such a bay auto-spawns the
 * matching external (see `AddPositionCommand`). `transformer3w` is absent — its
 * third winding needs its own label, so it is never auto-spawned.
 */
export const EXTERNAL_POSITION_TYPES = [
  'line',
  'transformer',
  'renewable',
  'storage',
  'demand',
  'reactor',
  'machine'
] as const satisfies readonly ExternalAssetKind[];

/**
 * The extra end of a three-winding transformer: the third winding, drawn as a
 * stub off the glyph with its own arrow and label. Its `id` is an external id
 * like a feeder connection's: unique in the document, and matched across
 * composite children to auto-link (so a 33 kV tertiary can tie to a 33 kV
 * diagram while the main end ties to the 220 kV one).
 */
export interface ExternalBranch {
  id: ElementId;
  label: string;
}

/** Which direction an external arrow leaves the diagram. */
export type ExternalDirection = 'up' | 'down' | 'left' | 'right';

/**
 * One of eight discrete label slots, named `{vertical}-{horizontal}` relative
 * to the labelled element's *own* frame (top = its top edge). Shared label
 * vocabulary across the library: a composite child's name label snaps to any of
 * them (so it rides with the child's rotation — "top-left" stays the diagram's
 * own top-left corner whatever its `angleDeg`), and a bus bar's label uses a
 * subset (see `BusBarLabelAnchor`). (`center-center` is intentionally omitted —
 * a label over the element's body.)
 */
export type LabelAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export const LABEL_ANCHORS: readonly LabelAnchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
] as const;

/**
 * One end of a Connection.
 *
 * External assets (a transmission line leaving the diagram, the low-voltage
 * side of a transformer, …) are endpoints rather than standalone elements:
 * they occupy no slot and always hang off exactly one position's stem.
 * `direction` is optional — when omitted the layout derives it from the
 * position's row relative to the bus bars.
 *
 * `tap` (element endpoints) and `side` (external endpoints) are the v2
 * additions for virtual-node routing:
 *  - `tap` marks which row gap of the position the external arrow attaches
 *    to — the virtual junction node, between two positions, instead of the
 *    box edge. Only meaningful when the element is a `Position` and the
 *    connection's other endpoint is `external`; ignored on internal
 *    connections. When absent ("Automatic") the layout derives it: a bay
 *    outside the bar block taps on the side away from the bars (bar →
 *    position → tie); a bay between bars taps opposite the arrow's
 *    direction, i.e. toward mid-bay.
 *  - `side` picks which side of the column the external's vertical lane runs
 *    on. Default `'right'`. Ignored (and greyed in the dialog) when `direction`
 *    is `'left'` or `'right'` — the direction itself says where the line goes.
 *
 * `branch` is required on a `transformer3w` external and rejected on any
 * other: the third winding's end (see {@link ExternalBranch}). The endpoint's
 * own `label` stays the main far winding ("220 kV"), exactly like a
 * two-winding transformer.
 */
export type Endpoint =
  | { kind: 'element'; id: ElementId; tap?: 'above' | 'below' }
  | {
      kind: 'external';
      asset: ExternalAssetKind;
      label: string;
      direction?: ExternalDirection;
      side?: 'left' | 'right';
      branch?: ExternalBranch;
    };

/** The external variant of {@link Endpoint}: an arrow leaving the diagram. */
export type ExternalEndpoint = Extract<Endpoint, { kind: 'external' }>;

export type ElementKind = 'busbar' | 'position' | 'connection';

/**
 * Switching state of a position (bay): whether it conducts. Absent means
 * `closed`. First-class (not in `data`) because it is part of the electrical
 * model — it maps to CIM `Switch.open` — and core gives open bays a default
 * look (`SldTheme.switchOpenFormat`). See ADR 0002.
 */
export type SwitchState = 'open' | 'closed';

/**
 * Future sub-element of a position (breaker, disconnector, CT…).
 * Persisted from v1 so adding those later is not a schema change.
 * `symbol` is a SymbolRegistry key; `slot` says where on the position's
 * stem the symbol renders.
 */
export interface SubElementJson {
  id: ElementId;
  symbol: string;
  slot: 'stem-top' | 'stem-bottom';
  props?: Record<string, unknown>;
}

// ── Persisted element shapes ─────────────────────────────────────────────────

/**
 * Opaque, JSON-serializable metadata a consumer may attach to any element or
 * to the document. The library carries it byte-for-byte through every
 * serialization roundtrip but NEVER reads it — it does not affect layout,
 * wiring, naming or export. Typed at the JSON boundary via the `TData`
 * parameter; `unknown` inside the core (see `getElementData` to narrow it).
 * Must be structured-cloneable (no functions, no `Date` — use ISO strings).
 */

/** A bus bar: a thick horizontal line occupying one whole row of the grid. */
export interface BusBarJson<TData = unknown> {
  id: ElementId;
  kind: 'busbar';
  label: string;
  /**
   * The bus bar occupies this entire row (all columns).
   * @asType integer
   * @minimum 0
   */
  row: number;
  /** Opaque consumer metadata, roundtripped untouched. */
  data?: TData;
}

/** A position (bay): a typed box in one grid slot, never on a bus-bar row. */
export interface PositionJson<TData = unknown> {
  id: ElementId;
  kind: 'position';
  label: string;
  type: PositionType;
  /**
   * Grid row, 0 = top.
   * @asType integer
   * @minimum 0
   */
  row: number;
  /**
   * Grid column, 0 = left.
   * @asType integer
   * @minimum 0
   */
  col: number;
  /**
   * Columns the position spans. Optional on read (default 1); writers emit it.
   * @asType integer
   * @minimum 1
   */
  colSpan: number;
  /** Future sub-elements (breakers, disconnectors…). Optional on read (default `[]`); writers emit it. */
  subElements: SubElementJson[];
  /** Switching state; absent = `closed`. Read it through `effectiveState`. */
  state?: SwitchState;
  /** Opaque consumer metadata, roundtripped untouched. */
  data?: TData;
}

/** A connection: an edge between two endpoints (elements by id, or an external asset). */
export interface ConnectionJson<TData = unknown> {
  id: ElementId;
  kind: 'connection';
  label: string;
  from: Endpoint;
  to: Endpoint;
  /** Opaque consumer metadata, roundtripped untouched. */
  data?: TData;
}

export type ElementJson<TData = unknown> = BusBarJson<TData> | PositionJson<TData> | ConnectionJson<TData>;

// ── Document ─────────────────────────────────────────────────────────────────

/** A point on the globe, in decimal degrees (WGS 84): `lat` in [-90, 90], `lng` in [-180, 180]. */
export interface GeoLocation {
  /**
   * @minimum -90
   * @maximum 90
   */
  lat: number;
  /**
   * @minimum -180
   * @maximum 180
   */
  lng: number;
}

export interface DocumentMeta {
  /**
   * The document's id: what composites reference as `libraryId`.
   * @minLength 1
   */
  id: string;
  /** Display name; may be empty. */
  name: string;
  /** Substation this voltage level belongs to (e.g. a substation name). */
  substation?: string;
  /** Voltage level, in kV (e.g. 400). */
  voltageKv?: number;
  /**
   * Where the diagram sits geographically. Never read by the layout of a single
   * diagram; composite tools use it to place children (see `arrangeByAnchors`).
   */
  location?: GeoLocation;
  /** ISO 8601 timestamp. Optional on read (defaults to the load time); writers emit it. */
  createdAt: string;
  /** ISO 8601 timestamp. Optional on read (defaults to the load time); writers emit it. */
  updatedAt: string;
  /** Opaque document-level metadata, roundtripped untouched. */
  data?: unknown;
}

/** The grid every element is placed on: rows × columns, no pixel coordinates. */
export interface GridDims {
  /**
   * @asType integer
   * @minimum 0
   */
  rows: number;
  /**
   * @asType integer
   * @minimum 0
   */
  cols: number;
}

/**
 * A single-line diagram file: a grid of rows × columns holding bus bars,
 * positions and the connections between them. Stores no pixel coordinates.
 */
export interface SldDocumentJson<TData = unknown> {
  /**
   * Format version (currently 2).
   * @asType integer
   */
  version: number;
  meta: DocumentMeta;
  grid: GridDims;
  elements: ElementJson<TData>[];
}
