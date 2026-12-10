/** Where a validation problem is and which rule it breaks. */
export interface SldParseErrorDetails {
  /** The broken rule's code (see `DIAGRAM_RULES` / `COMPOSITE_RULES`). */
  code?: string;
  /** JSON Pointer (RFC 6901) to the offending value, e.g. `/elements/3/to/id`; `''` is the whole document. */
  path?: string;
}

/**
 * Thrown by `validateDiagram` / `validateComposite` (and core's serializers) on
 * malformed input, and collected (not thrown) by `checkDiagram` /
 * `checkComposite`. Messages are English and user-presentable; localize by
 * `code`, and point at the bad value with `path`. Both are set on every
 * validation error; errors raised outside validation may leave them unset.
 */
export class SldParseError extends Error {
  // `declare`: no own property unless set, so errors raised outside
  // validation stay exactly as before (no `code: undefined` key).
  /** The broken rule's code, e.g. `D090`; stable across releases. */
  declare readonly code?: string;
  /** JSON Pointer to the offending value, e.g. `/elements/3/to/id`. */
  declare readonly path?: string;

  constructor(message: string, details: SldParseErrorDetails = {}) {
    super(message);
    this.name = 'SldParseError';
    if (details.code !== undefined) this.code = details.code;
    if (details.path !== undefined) this.path = details.path;
  }
}

/**
 * Thrown when an id is already taken: by core's `buildDocument` (every
 * duplicate in the spec, reported at once) and at runtime by
 * `SldDocument.addElement` / `CompositeDocument.addChild` / `addLine`, which
 * reject the offending item and leave the document unchanged. Extends
 * `SldParseError`, so existing handlers keep catching it; check
 * `instanceof DuplicateIdError` to handle it specifically, and read `ids` for
 * the clashing id(s). Its `code` defaults to `D041` (unique element ids).
 */
export class DuplicateIdError extends SldParseError {
  constructor(
    readonly ids: string[],
    message = `Duplicate id: ${ids.join(', ')}`,
    details: SldParseErrorDetails = {}
  ) {
    super(message, { code: 'D041', ...details });
    this.name = 'DuplicateIdError';
  }
}

/** Result of a non-throwing check: `ok` when `errors` is empty. */
export interface CheckResult {
  ok: boolean;
  errors: SldParseError[];
}

/** Build a JSON Pointer (RFC 6901) from path segments, escaping `~` and `/`. */
export function jsonPointer(...segments: (string | number)[]): string {
  return segments.map((s) => '/' + String(s).replace(/~/g, '~0').replace(/\//g, '~1')).join('');
}
