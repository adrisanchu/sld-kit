/**
 * CGMES constants shared by the writer (`@sld-kit/cim/rdf`) and the reader
 * (`@sld-kit/cim/read`). Re-exported from `/rdf` only.
 */

/** XML namespaces of a CGMES 3.0 instance file, keyed by their usual prefix. */
export const CGMES_NAMESPACES = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  cim: 'http://iec.ch/TC57/CIM100#',
  eu: 'http://iec.ch/TC57/CIM100-European#',
  md: 'http://iec.ch/TC57/61970-552/ModelDescription/1#'
} as const;

/** The CIM16 namespace of CGMES 2.4 files. The reader reads its classes as CIM100 ones. */
export const CIM16_NAMESPACE = 'http://iec.ch/TC57/2013/CIM-schema-cim16#';

/** CGMES 3.0 profile URIs, as written to `md:Model.profile`. */
export const CGMES_PROFILES = {
  EQ: 'http://iec.ch/TC57/ns/CIM/CoreEquipment-EU/3.0',
  SSH: 'http://iec.ch/TC57/ns/CIM/SteadyStateHypothesis-EU/3.0',
  DL: 'http://iec.ch/TC57/ns/CIM/DiagramLayout-EU/3.0'
} as const;

/**
 * The profile URI of the asset file (`AS`, IEC 61968 classes). CGMES has no
 * profile for the asset side, so this is sld-kit's own; pass `profiles` to the
 * writer to use another.
 */
export const ASSET_PROFILE_URI = 'urn:sld-kit:profile:asset:1.0';

/**
 * The classes that are not `IdentifiedObject`s: written without
 * `IdentifiedObject.mRID` / `name`, and read back with `identified: false`.
 */
export const NON_IDENTIFIED_CLASSES: ReadonlySet<string> = new Set(['Name', 'NameType', 'DiagramObjectPoint']);
