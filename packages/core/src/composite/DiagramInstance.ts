import { SldDocument } from '../SldDocument';
import { Connection } from '../elements/Connection';
import { Serializer, SldParseError } from '../serialization/Serializer';
import { newId } from '../ids';
import { normalizeQuarterTurn, type DiagramInstanceJson, type ExternalDirection, type LabelAnchor } from '@sld-kit/schema';
import type { DocumentResolver } from './DocumentResolver';

// The name label's slot vocabulary and the instance's JSON shape live in
// `@sld-kit/schema`; re-exported here so existing imports keep working.
export { LABEL_ANCHORS, type LabelAnchor } from '@sld-kit/schema';
export { normalizeQuarterTurn, type DiagramInstanceJson };

const DEFAULT_LABEL_ANCHOR: LabelAnchor = 'top-left';

/**
 * Slot + quarter-turn direction of a child's name label. Grouped so it can be
 * passed as one unit (to `DiagramInstance.of` or `SetChildLabelCommand`) since
 * the two fields are always chosen together.
 */
export interface LabelPlacement {
  anchor: LabelAnchor;
  direction: number;
}

/** Options for {@link DiagramInstance.of} — the readable way to place a child. */
export interface DiagramInstanceOptions {
  libraryId: string;
  /** Instance id; defaults to a fresh `newId()`. */
  id?: string;
  /** Placement in composite coordinates (defaults to the origin). */
  x?: number;
  y?: number;
  /** Rotation about the child's center in degrees (default 0). */
  angleDeg?: number;
  /** Name-label slot + direction (defaults to `top-left`, direction 0). */
  label?: LabelPlacement;
  /** Per-feeder exit-direction pins (connectionId → side); defaults to none. */
  portDirections?: Record<string, ExternalDirection>;
  /** Lock the placement (default unlocked). */
  locked?: boolean;
}

/**
 * One placed child inside a composite: a live reference to a library diagram
 * (`libraryId`) plus a rigid transform (x, y, angleDeg).
 *
 * Instances carry their own id — the same library diagram may be placed twice,
 * and commands/selection need a stable per-composite key.
 */
export class DiagramInstance {
  /** Resolved at open time; null = missing/corrupt child → placeholder. */
  resolved: SldDocument | null = null;
  resolveAttempted = false;
  /**
   * The user locked this placement: its stored `x`/`y` is exact in both views
   * and no layout algorithm moves it — the detail spread keeps it fixed (as do
   * future clean-ups unless asked to include locked placements). Position only:
   * its lines still route, and it can still be deleted or expanded. Owned by the
   * composition (two composites can lock the same diagram independently).
   */
  locked = false;

  constructor(
    public readonly id: string,
    public readonly libraryId: string,
    public x: number,
    public y: number,
    public angleDeg: number,
    /** Name-label slot (default `top-left`). */
    public labelAnchor: LabelAnchor = DEFAULT_LABEL_ANCHOR,
    /** Name-label extra rotation in quarter turns (default 0). */
    public labelDirection: number = 0,
    /** Per-feeder exit-direction pins (connectionId → side); composition-owned. */
    public portDirections: Record<string, ExternalDirection> = {}
  ) {}

  /**
   * Readable, option-based way to place a child — mirrors `Position.of` /
   * `BusBar.of` / `Connection.of`. Fills the same defaults as the constructor
   * (fresh id, origin, no rotation, `top-left` label) and lets the label anchor
   * and direction be set at placement time, so a composite can be authored in
   * one pass without a follow-up `SetChildLabelCommand`.
   */
  static of(opts: DiagramInstanceOptions): DiagramInstance {
    const inst = new DiagramInstance(
      opts.id ?? newId(),
      opts.libraryId,
      opts.x ?? 0,
      opts.y ?? 0,
      opts.angleDeg ?? 0,
      opts.label?.anchor ?? DEFAULT_LABEL_ANCHOR,
      normalizeQuarterTurn(opts.label?.direction ?? 0),
      { ...(opts.portDirections ?? {}) }
    );
    inst.locked = opts.locked ?? false;
    return inst;
  }

  /**
   * Resolve the referenced library document once. A missing child, a corrupt
   * one (`SldParseError`), or a child that is itself a composite all degrade to
   * `resolved = null` (placeholder) rather than breaking the composite.
   */
  resolve(resolver: DocumentResolver): void {
    this.resolveAttempted = true;
    const json = resolver.resolve(this.libraryId);
    if (!json || (json as { kind?: string }).kind === 'composite') {
      this.resolved = null;
      return;
    }
    try {
      this.resolved = Serializer.fromJSON(json);
    } catch (err) {
      if (err instanceof SldParseError) {
        this.resolved = null;
        return;
      }
      throw err;
    }
  }

  /**
   * The feeder's authored (physical) exit direction: the `direction` on the
   * resolved child's external endpoint, or `null` when the child left it implicit
   * (the layout derives it from row position — the composite's resolver falls
   * back to the arrow angle). This is the physical-truth base of the `COALESCE`.
   */
  authoredDirection(connectionId: string): ExternalDirection | null {
    const el = this.resolved?.getElement(connectionId);
    if (!(el instanceof Connection)) return null;
    const ext = el.from.kind === 'external' ? el.from : el.to.kind === 'external' ? el.to : null;
    return ext?.direction ?? null;
  }

  /**
   * The effective exit direction for a feeder: a `COALESCE` chain, most-specific
   * first — a manual pin the composition stores, then an optional facing side the
   * engine injects (auto-facing policy; unused until it's on), then the authored
   * physical direction. `null` means all three are absent (implicit authored), so
   * the resolver falls back to the layout-derived arrow angle.
   */
  effectiveDirection(
    connectionId: string,
    opts: { facing?: ExternalDirection | null } = {}
  ): ExternalDirection | null {
    return this.portDirections[connectionId] ?? opts.facing ?? this.authoredDirection(connectionId);
  }

  toJSON(): DiagramInstanceJson {
    const hasPins = Object.keys(this.portDirections).length > 0;
    return {
      id: this.id,
      libraryId: this.libraryId,
      x: this.x,
      y: this.y,
      angleDeg: this.angleDeg,
      labelAnchor: this.labelAnchor,
      labelDirection: this.labelDirection,
      ...(hasPins ? { portDirections: { ...this.portDirections } } : {}),
      ...(this.locked ? { locked: true } : {})
    };
  }

  static fromJSON(json: DiagramInstanceJson): DiagramInstance {
    const inst = new DiagramInstance(
      json.id ?? newId(),
      json.libraryId,
      json.x,
      json.y,
      json.angleDeg,
      json.labelAnchor ?? DEFAULT_LABEL_ANCHOR,
      normalizeQuarterTurn(json.labelDirection ?? 0),
      { ...(json.portDirections ?? {}) }
    );
    inst.locked = json.locked === true;
    return inst;
  }
}
