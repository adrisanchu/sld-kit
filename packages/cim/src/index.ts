/**
 * Public API of `@sld-kit/cim`: CIM (IEC 61970 / 61968) interchange for
 * single-line diagrams. Translates `@sld-kit/core` documents into a CIM
 * object graph; the RDF/XML serializer lives in `@sld-kit/cim/rdf`.
 * Design: ADR 0004.
 */

// ── The `data.cim` namespace ─────────────────────────────────────────────────
export { cimData, type CimData, type CimDeviceData, type CimName, type CimScalar } from './data';
