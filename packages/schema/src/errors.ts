/**
 * Thrown by `validateDiagram` / `validateComposite` (and core's serializers) on
 * malformed input, and collected (not thrown) by `checkDiagram` /
 * `checkComposite`. Messages are English and user-presentable — consumers that
 * need localized copy should catch/wrap at their import boundary.
 */
export class SldParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SldParseError';
  }
}

/**
 * Thrown when an id is already taken: by core's `buildDocument` (every
 * duplicate in the spec, reported at once) and at runtime by
 * `SldDocument.addElement` / `CompositeDocument.addChild` / `addLine`, which
 * reject the offending item and leave the document unchanged. Extends
 * `SldParseError`, so existing handlers keep catching it; check
 * `instanceof DuplicateIdError` to handle it specifically, and read `ids` for
 * the clashing id(s).
 */
export class DuplicateIdError extends SldParseError {
  constructor(
    readonly ids: string[],
    message = `Duplicate id: ${ids.join(', ')}`
  ) {
    super(message);
    this.name = 'DuplicateIdError';
  }
}

/** Result of a non-throwing check: `ok` when `errors` is empty. */
export interface CheckResult {
  ok: boolean;
  errors: SldParseError[];
}
