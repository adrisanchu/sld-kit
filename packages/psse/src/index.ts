/**
 * Public API of `@sld-kit/psse`: PSS/E cases as single-line diagrams. The
 * reader (`@sld-kit/psse/raw`) turns a file into a {@link PsseCase};
 * {@link fromPsse} turns the case into diagrams.
 * Design: ADR 0008.
 */

// ── The case ─────────────────────────────────────────────────────────────────
export {
  emptyCase,
  type PsseBranch,
  type PsseBus,
  type PsseCase,
  type PsseFixedShunt,
  type PsseFormat,
  type PsseGenerator,
  type PsseGroup,
  type PsseLoad,
  type PsseSection,
  type PsseSubstation,
  type PsseSwitchedShunt,
  type PsseSwitchingDevice,
  type PsseTransformer,
  type PsseWinding
} from './model/case';

// ── Issues ───────────────────────────────────────────────────────────────────
export { PSSE_ISSUES, type PsseIssue, type PsseIssueCode, type PsseIssueInfo } from './issues';

// ── Diagrams ─────────────────────────────────────────────────────────────────
export { fromPsse, type FromPsseOptions, type PsseEquipment, type PsseImport } from './translate/fromPsse';
export type { PsseJoint } from './network/group';

// ── The `data.psse` namespace ────────────────────────────────────────────────
export {
  psseData,
  type PsseBarData,
  type PsseBranchData,
  type PsseData,
  type PsseDiagramData,
  type PsseEquipmentData,
  type PsseSwitchingDeviceData,
  type PsseTransformerData
} from './data';
