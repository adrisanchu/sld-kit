/**
 * The `data.cim` namespace: what this package reads from (and later writes to)
 * an element's opaque `data` channel. Core reserves the `cim` key and never
 * reads it (see ADR 0004); everything here is optional, so a diagram with no
 * `data.cim` at all still exports, with defaults.
 */

/** A scalar CIM attribute value, as written to RDF/XML. */
export type CimScalar = string | number | boolean;

/**
 * An extra name for an object, exported as a CIM `Name` of the given
 * `NameType` (for example a reference-designation code under IEC 81346).
 */
export interface CimName {
  /** The `NameType.name` the name belongs to. */
  type: string;
  /** The `Name.name` value. */
  name: string;
}

/** Overrides for one device a bay template creates, keyed by its template role. */
export interface CimDeviceData {
  /** Pinned mRID; otherwise derived from the bay's mRID and the role. */
  mRID?: string;
  /** `IdentifiedObject.name`; otherwise derived from the bay label and the role. */
  name?: string;
  /** Extra names (see {@link CimName}). */
  names?: CimName[];
  /** Class attributes, keyed `Class.attribute` (e.g. `Switch.ratedCurrent`). */
  attrs?: Record<string, CimScalar>;
}

/** The shape of `element.data.cim` (and `meta.data.cim`). */
export interface CimData {
  /** Pinned mRID; otherwise the element id is used. */
  mRID?: string;
  /** CIM class override (e.g. `SynchronousMachine` for a feeder). */
  cls?: string;
  /** Extra names (see {@link CimName}). */
  names?: CimName[];
  /** Class attributes, keyed `Class.attribute`. */
  attrs?: Record<string, CimScalar>;
  /** Per-device overrides for a bay, keyed by template role (e.g. `breaker`). */
  devices?: Record<string, CimDeviceData>;
}

/**
 * Read `data.cim` from an element, a document meta block, or their JSON forms.
 * Like core's `getElementData`, this is a narrowing read, not a validation:
 * it returns `undefined` when `data` is not an object with a `cim` object.
 */
export function cimData(target: { data?: unknown }): CimData | undefined {
  const data = target.data;
  if (!data || typeof data !== 'object') return undefined;
  const cim = (data as { cim?: unknown }).cim;
  return cim && typeof cim === 'object' && !Array.isArray(cim) ? (cim as CimData) : undefined;
}
