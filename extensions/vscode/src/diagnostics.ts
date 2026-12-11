import { checkComposite, checkDiagram, COMPOSITE_RULES, DIAGRAM_RULES } from '@sld-kit/schema';
import type { Detected } from './detect';
import { pointerRange, type OffsetRange, type ParsedJson } from './json';

/** Our own (non-format) code for a composite child no diagram file was found for. */
export const UNRESOLVED_CHILD = 'sld-kit/unresolved-child';

const RULES_PAGE = 'https://adrisanchu.github.io/sld-kit/docs/schema/validation/rules/';

/** The `D###` / `C###` codes the JSON Schema files also enforce. */
const STRUCTURAL = new Set<string>(
  [...DIAGRAM_RULES, ...COMPOSITE_RULES].filter((r) => r.structural).map((r) => r.code)
);

export interface Problem {
  /** A rule code (`D090`, `C012`…) or {@link UNRESOLVED_CHILD}. */
  code: string;
  message: string;
  /** Where the rule's documentation lives, when it has some. */
  href?: string;
  severity: 'error' | 'warning';
  range: OffsetRange;
}

export interface ProblemOptions {
  /** Composites only: whether a child's `libraryId` names a diagram we can find. Skipped when absent. */
  isResolved?: (libraryId: string) => boolean;
}

/**
 * Validation problems for a recognised SLD file. Text that doesn't parse gets
 * none (VS Code's JSON support already reports syntax errors). When a JSON
 * Schema is applied too (`via` is `schema` or `name`), structural rules are
 * left to it so each problem is reported once.
 */
export function findProblems(parsed: ParsedJson, detected: Detected, options: ProblemOptions = {}): Problem[] {
  if (parsed.value === undefined) return [];
  const result = detected.kind === 'composite' ? checkComposite(parsed.value) : checkDiagram(parsed.value);
  const schemaApplied = detected.via !== 'sniff';

  const problems: Problem[] = [];
  for (const err of result.errors) {
    if (schemaApplied && err.code && STRUCTURAL.has(err.code)) continue;
    problems.push({
      code: err.code ?? 'sld-kit',
      message: err.message,
      href: err.code ? `${RULES_PAGE}#${err.code}` : undefined,
      severity: 'error',
      range: pointerRange(parsed.root, err.path ?? '')
    });
  }

  const { isResolved } = options;
  if (detected.kind === 'composite' && isResolved) {
    const children = (parsed.value as { children?: unknown }).children;
    (Array.isArray(children) ? children : []).forEach((c, i) => {
      const libraryId = (c as { libraryId?: unknown } | null)?.libraryId;
      if (typeof libraryId !== 'string' || isResolved(libraryId)) return;
      problems.push({
        code: UNRESOLVED_CHILD,
        message: `No diagram with meta.id "${libraryId}" found in the composite's diagrams/ folder or the workspace; it renders as a placeholder.`,
        severity: 'warning',
        range: pointerRange(parsed.root, `/children/${i}/libraryId`)
      });
    });
  }
  return problems;
}
