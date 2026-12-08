/**
 * Public API of `@sld-kit/schema`: the SLD JSON format. Types, validators,
 * error classes and (next to `dist/`) the JSON Schema files every
 * implementation, in any language, can check a document against.
 * Zero runtime dependencies.
 */

// ── Single diagram ───────────────────────────────────────────────────────────
export * from './diagram/types';
export {
  SLD_SCHEMA_VERSION,
  validateDiagram,
  checkDiagram,
  registerDiagramMigration,
  type Migration
} from './diagram/validate';

// ── Composite ("diagram of diagrams") ────────────────────────────────────────
export * from './composite/types';
export { COMPOSITE_SCHEMA_VERSION, validateComposite, checkComposite } from './composite/validate';

// ── Shared ───────────────────────────────────────────────────────────────────
export { SldParseError, DuplicateIdError, jsonPointer, type CheckResult, type SldParseErrorDetails } from './errors';
export {
  DIAGRAM_RULES,
  COMPOSITE_RULES,
  type ValidationRule,
  type DiagramRuleCode,
  type CompositeRuleCode
} from './rules';
export { detectDocumentKind, type DocumentKind } from './kind';
