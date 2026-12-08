import {
  SLD_SCHEMA_VERSION,
  SldParseError,
  DuplicateIdError,
  checkDiagram,
  registerDiagramMigration,
  validateDiagram,
  type Migration,
  type SldDocumentJson
} from '@sld-kit/schema';
import { SldDocument } from '../SldDocument';
import { elementFromJson } from '../elements/factory';

export { SLD_SCHEMA_VERSION, SldParseError, DuplicateIdError };

/**
 * JSON (de)serialization of diagrams. The format itself (its types,
 * validation and migrations) lives in `@sld-kit/schema`; this class turns
 * validated JSON into an `SldDocument` and back.
 *
 * The opaque `data` channel on elements and on `meta` is passed through
 * untouched — never validated, never interpreted (see the `data` docs).
 */
export class Serializer {
  /** Register a migration keyed by its FROM version (see `registerDiagramMigration`). */
  static registerMigration(fromVersion: number, migrate: Migration): void {
    registerDiagramMigration(fromVersion, migrate);
  }

  static toJSON(doc: SldDocument): SldDocumentJson {
    return {
      version: SLD_SCHEMA_VERSION,
      meta: { ...doc.meta, ...(doc.meta.location ? { location: { ...doc.meta.location } } : {}) },
      grid: { ...doc.grid },
      elements: doc.all().map((e) => e.toJSON())
    };
  }

  static fromJSON(input: unknown): SldDocument {
    const json = this.validate(input);
    const doc = new SldDocument(json.meta, json.grid);
    // Direct map construction — no listeners exist yet, so no emissions.
    for (const el of json.elements) doc.addElement(elementFromJson(el));
    // addElement bumped updatedAt; restore the persisted value.
    doc.meta.updatedAt = json.meta.updatedAt;
    return doc;
  }

  /**
   * Validate (and migrate) unknown input into a well-formed document JSON,
   * throwing the first `SldParseError` on malformed data. Use `check` to
   * collect every problem instead of throwing on the first.
   */
  static validate(input: unknown): SldDocumentJson {
    return validateDiagram(input);
  }

  /**
   * Non-throwing validation: returns `{ ok, errors }` with the full list of
   * problems (English, user-presentable). Ideal for a fix-then-recheck loop —
   * an editor surfacing all issues at once, or an LLM self-correcting generated
   * JSON without a round-trip per error.
   */
  static check(input: unknown): { ok: boolean; errors: SldParseError[] } {
    return checkDiagram(input);
  }
}
