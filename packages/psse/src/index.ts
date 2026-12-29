/**
 * Public API of `@sld-kit/psse`: PSS/E cases as single-line diagrams. The
 * readers turn a file into a {@link PsseCase}, whatever its format.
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
