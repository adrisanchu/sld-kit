import type { CompositeTowerJson, TowerAxis } from '@sld-kit/schema';
import type { Point } from '../layout/geometry';
import { cloneData } from '../elements/Element';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A transmission tower in a composite: an identified asset (`name` is its
 * code, e.g. `T-32`) that lines are attached to through `tower` vertices, in
 * physical order. The tower doesn't list its lines: that is derived
 * (`CompositeDocument.linesThrough`), as CIM derives a `Tower`'s supported
 * segments from `Asset.PowerSystemResources`. See ADR 0007.
 *
 * A tower with a `position` is **pinned**: its lines' routes pass through it.
 * Without one it **rides** its lines and never bends a route.
 *
 * Mutations are low-level and meant to be called ONLY by commands.
 */
export class CompositeTower {
  constructor(
    public readonly id: string,
    /** The tower's code or label; `undefined` (or empty) = unnamed. */
    public name?: string,
    /** Pinned position (world units); `undefined` = rides its lines. */
    public position?: Point,
    /** Corridor direction at a pinned tower; `undefined` = derived. */
    public axis?: TowerAxis,
    /** Line ids across the tower, overriding the automatic order; `undefined` = automatic. */
    public circuitOrder?: string[],
    /** Locked: the pinned position can't be dragged or moved by any layout algorithm. */
    public locked = false,
    /** Opaque consumer metadata — roundtripped, never read (see {@link CompositeTowerJson.data}). */
    public data?: unknown
  ) {
    if (!this.name) this.name = undefined;
    if (!this.circuitOrder?.length) this.circuitOrder = undefined;
  }

  /** Whether the tower has a position, so it shapes its lines' routes. */
  get pinned(): boolean {
    return this.position !== undefined;
  }

  toJSON(): CompositeTowerJson {
    return {
      id: this.id,
      ...(this.name ? { name: this.name } : {}),
      ...(this.position ? { x: round2(this.position.x), y: round2(this.position.y) } : {}),
      ...(this.axis ? { axis: this.axis } : {}),
      ...(this.circuitOrder?.length ? { circuitOrder: [...this.circuitOrder] } : {}),
      ...(this.locked ? { locked: true } : {}),
      ...(this.data !== undefined ? { data: cloneData(this.data) } : {})
    };
  }

  static fromJSON(json: CompositeTowerJson): CompositeTower {
    return new CompositeTower(
      json.id,
      json.name,
      json.x !== undefined && json.y !== undefined ? { x: json.x, y: json.y } : undefined,
      json.axis,
      json.circuitOrder ? [...json.circuitOrder] : undefined,
      json.locked === true,
      cloneData(json.data)
    );
  }
}
