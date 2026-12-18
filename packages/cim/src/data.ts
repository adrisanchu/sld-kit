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

/**
 * Overrides for one CIM object the translator creates on its own (a device of a
 * bay template, a feeder's `Line`, a document's `Substation` or `BaseVoltage`).
 * Every field is optional; what is absent is derived, as on export.
 */
export interface CimObjectData {
  /** Pinned mRID; otherwise derived from the owner and the role. */
  mRID?: string;
  /** `IdentifiedObject.name`; otherwise derived (for a device, from the bay label and the role). */
  name?: string;
  /** Extra names (see {@link CimName}). */
  names?: CimName[];
  /** Class attributes, keyed `Class.attribute` (e.g. `Switch.ratedCurrent`). */
  attrs?: Record<string, CimScalar>;
  /** Enumeration values, keyed `Class.attribute`, as `Enum.literal`. */
  enums?: Record<string, string>;
}

/**
 * The physical unit installed in a function (IEC 61968): exported as an
 * `Asset` linked to the equipment (`Asset.PowerSystemResources`), with its
 * catalogue model (`ProductAssetModel`, `Manufacturer`) and technical data
 * (an `AssetInfo` class). Replacing the unit replaces these only: the
 * equipment's mRID, containment and connectivity stay.
 */
export interface CimAssetData {
  /** Pinned mRID; otherwise derived from the equipment and the serial number. */
  mRID?: string;
  /** `IdentifiedObject.name`; otherwise the equipment's. */
  name?: string;
  serialNumber?: string;
  lotNumber?: string;
  /** `Asset.type`: a utility-specific classification. */
  type?: string;
  /** `Asset.lifecycleState`, an `AssetLifecycleStateKind` literal (e.g. `inService`). */
  lifecycleState?: string;
  /** `Asset.lifecycleDate`: dates of the unit's life, ISO 8601. */
  lifecycle?: {
    manufacturedDate?: string;
    purchaseDate?: string;
    receivedDate?: string;
    installationDate?: string;
    removalDate?: string;
    retiredDate?: string;
  };
  /** Other `Asset` attributes, keyed `Class.attribute`. */
  attrs?: Record<string, CimScalar>;
  names?: CimName[];
  /** The catalogue model, shared by every unit of the same manufacturer and model number. */
  model?: {
    mRID?: string;
    /** `IdentifiedObject.name`; otherwise the model number. */
    name?: string;
    /** The manufacturer's name (a shared `Manufacturer`). */
    manufacturer?: string;
    modelNumber?: string;
    modelVersion?: string;
    attrs?: Record<string, CimScalar>;
  };
  /** Technical data, as an `AssetInfo` subclass (`SwitchInfo`, `PowerTransformerInfo`…). */
  info?: { cls: string; mRID?: string; name?: string; attrs?: Record<string, CimScalar> };
}

/** Overrides for one device a bay template creates, keyed by its template role. */
export interface CimDeviceData extends CimObjectData {
  /** The unit installed (see {@link CimAssetData}). */
  asset?: CimAssetData;
}

/**
 * `data.cim` on a composite's transmission tower (ADR 0007): exported as an
 * IEC 61968 `Tower` asset that supports the `ACLineSegment` of every line
 * through it (`Asset.PowerSystemResources`).
 */
export interface CimTowerData extends CimObjectData {
  /** `Tower.constructionKind`, a `TowerConstructionKind` literal: `suspension` or `tension`. */
  constructionKind?: 'suspension' | 'tension';
  /** `Structure.height`, in metres. */
  height?: number;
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
  /** Enumeration values, keyed `Class.attribute`, as `Enum.literal` (e.g. `PhaseCode.ABC`). */
  enums?: Record<string, string>;
  /** Per-device overrides for a bay, keyed by template role (e.g. `breaker`). */
  devices?: Record<string, CimDeviceData>;
  /** The unit installed in the element's equipment (a bus bar, a bay, a feeder): see {@link CimAssetData}. */
  asset?: CimAssetData;
  /**
   * On a feeder: overrides for the `Line` that contains a line feeder's
   * `ACLineSegment` (its mRID and name otherwise derive from the feeder).
   */
  line?: CimObjectData;
  /**
   * On `meta`: overrides for the document's `Substation`, which is shared by
   * name (`meta.substation`); the first diagram that sets them wins. `name` is
   * ignored: the substation's name is `meta.substation`.
   */
  substation?: CimObjectData;
  /** On `meta`: overrides for the `BaseVoltage` of `meta.voltageKv`, shared by kV value; the first wins. */
  baseVoltage?: CimObjectData;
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
