import {
  checkComposite,
  COMPOSITE_SCHEMA_VERSION,
  normalizeQuarterTurn,
  validateComposite,
  type CompositeDocumentJson,
  type SldParseError
} from '@sld-kit/schema';
import { CompositeDocument } from './CompositeDocument';
import { CompositeLine } from './CompositeLine';
import { CompositeTower } from './CompositeTower';
import { DiagramInstance } from './DiagramInstance';

const round2 = (n: number) => Math.round(n * 100) / 100;
const normalizeAngle = (a: number) => round2(((a % 360) + 360) % 360);

/**
 * JSON (de)serialization of composites — a sibling of `Serializer`, not an
 * extension of it. Extending `Serializer` was rejected: its migrations map is
 * keyed by version number only, so hosting a second document type there would
 * entangle two independent version timelines and force `fromJSON` to return a
 * union. A sibling with its own version, reusing `SldParseError`, costs less
 * and carries zero risk to the single-diagram path.
 *
 * Dangling `libraryId`s are legal — they render as placeholders.
 */
export class CompositeSerializer {
  static toJSON(doc: CompositeDocument): CompositeDocumentJson {
    return {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { ...doc.meta },
      children: doc.allChildren().map((c) => ({
        id: c.id,
        libraryId: c.libraryId,
        x: round2(c.x),
        y: round2(c.y),
        angleDeg: normalizeAngle(c.angleDeg),
        labelAnchor: c.labelAnchor,
        labelDirection: normalizeQuarterTurn(c.labelDirection),
        ...(Object.keys(c.portDirections).length ? { portDirections: { ...c.portDirections } } : {}),
        ...(c.locked ? { locked: true } : {})
      })),
      lines: doc.allLines().map((l) => l.toJSON()),
      ...(doc.allTowers().length ? { towers: doc.allTowers().map((t) => t.toJSON()) } : {})
    };
  }

  static fromJSON(input: unknown): CompositeDocument {
    const json = this.validate(input);
    const doc = new CompositeDocument(json.meta);
    for (const child of json.children) doc.addChild(DiagramInstance.fromJSON(child));
    for (const tower of json.towers ?? []) doc.addTower(CompositeTower.fromJSON(tower));
    for (const line of json.lines) doc.addLine(CompositeLine.fromJSON(line));
    doc.meta.updatedAt = json.meta.updatedAt;
    return doc;
  }

  /**
   * Validate (and migrate) unknown input into a well-formed composite JSON,
   * throwing the first `SldParseError` on malformed data. Use `check` to
   * collect every problem instead of throwing on the first.
   */
  static validate(input: unknown): CompositeDocumentJson {
    return validateComposite(input);
  }

  /**
   * Non-throwing validation: returns `{ ok, errors }` with the full list of
   * problems (English, user-presentable) — the composite twin of
   * `Serializer.check`, for an import report or an LLM fixing generated JSON
   * in one pass.
   */
  static check(input: unknown): { ok: boolean; errors: SldParseError[] } {
    return checkComposite(input);
  }
}
