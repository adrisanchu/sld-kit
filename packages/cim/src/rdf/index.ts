/**
 * `@sld-kit/cim/rdf`: CGMES 3.0 RDF/XML (CIM/XML, IEC 61970-552).
 */

/** XML namespaces of a CGMES 3.0 instance file, keyed by their usual prefix. */
export const CGMES_NAMESPACES = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  cim: 'http://iec.ch/TC57/CIM100#',
  eu: 'http://iec.ch/TC57/CIM100-European#',
  md: 'http://iec.ch/TC57/61970-552/ModelDescription/1#'
} as const;
