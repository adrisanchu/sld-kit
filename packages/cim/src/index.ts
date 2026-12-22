/**
 * Public API of `@sld-kit/cim`: CIM (IEC 61970 / 61968) interchange for
 * single-line diagrams. Translates `@sld-kit/core` documents into a CIM
 * object graph; the RDF/XML serializer lives in `@sld-kit/cim/rdf`.
 * Design: ADR 0004.
 */

// ── The `data.cim` namespace ─────────────────────────────────────────────────
export {
  cimData,
  type CimAssetData,
  type CimData,
  type CimDeviceData,
  type CimTowerData,
  type CimName,
  type CimObjectData,
  type CimScalar
} from './data';

// ── Translation ──────────────────────────────────────────────────────────────
export {
  toCim,
  compositeToCim,
  DEFAULT_FEEDER_CLASSES,
  type ToCimOptions,
  type DiagramLayoutOptions,
  type PositionStateMode,
  type AssetOptions,
  type Commissioning,
  type CimExport,
  type NameContext
} from './translate/toCim';
export {
  DEFAULT_BAY_TEMPLATES,
  defaultBayTemplate,
  resolveBayTemplate,
  type BayTemplate,
  type BayTemplateContext,
  type BayTemplateFn,
  type SwitchClass,
  type TemplateSwitch,
  type TemplateAuxiliary,
  type TemplateEarthing,
  type TerminalAnchor
} from './templates';
export { CIM_ISSUES, type CimIssue, type CimIssueCode, type CimIssueInfo } from './issues';

// ── Import ───────────────────────────────────────────────────────────────────
export { fromCim, DEFAULT_FEEDER_ASSETS, type FromCimOptions, type CimImport } from './import/fromCim';

// ── The CIM graph ────────────────────────────────────────────────────────────
export { CimGraph, type CimCompound, type CimObject, type CimSource } from './model/graph';

// ── Identity ─────────────────────────────────────────────────────────────────
export { assignMrids, type IdentityFn } from './mrid';
export { SLD_KIT_CIM_NAMESPACE, isUuid, uuidv5 } from './identity';
