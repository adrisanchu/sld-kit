import {
  DEFAULT_LINE_KIND,
  type CompositeLineJson,
  type CompositeLineKind,
  type LineNamePlacement,
  type LineRouting,
  type LineVertexJson
} from '@sld-kit/schema';
import { newId } from '../ids';
import { cloneData } from '../elements/Element';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A line's name plus its placement, as one unit (see `SetLineNameCommand`). Absent `name` = unnamed. */
export interface LineName {
  name?: string;
  placement?: LineNamePlacement;
}

/** The ends of an auto-link {@link CompositeLine.fromLink} materializes (structurally a `CompositeLink`). */
export interface LinkEnds {
  connectionId: string;
  a: { instanceId: string };
  b: { instanceId: string };
  /** What the line becomes; default `line`. A box-view auto-link says when it is a transformer. */
  kind?: CompositeLineKind;
}

/**
 * A manually-drawn line placed in a composite: a first-class sibling of
 * `DiagramInstance`. It is a straight-segment polyline (no curves) whose
 * endpoints may be anchored to children's connection dots. When a line anchors
 * a connection id, the composite auto-link for that id is suppressed — the
 * manual line takes precedence (see `CompositeLayoutEngine`).
 *
 * Mutations are low-level and meant to be called ONLY by commands.
 */
export class CompositeLine {
  constructor(
    public readonly id: string,
    public vertices: LineVertexJson[],
    /** Functional type; drives stroke style + glyph. Default `line` (overhead). */
    public kind: CompositeLineKind = DEFAULT_LINE_KIND,
    /** Drawing style; `undefined` inherits the composite's `defaultRouting`. */
    public routing?: LineRouting,
    /** Opaque consumer metadata — roundtripped, never read (see {@link CompositeLineJson.data}). */
    public data?: unknown,
    /** The line's own name; `undefined` (or empty) = unnamed (see {@link CompositeLineJson.name}). */
    public name?: string,
    /** Name placement; `undefined` = `DEFAULT_LINE_NAME_PLACEMENT` (`@sld-kit/schema`). */
    public namePlacement?: LineNamePlacement
  ) {
    if (!this.name) this.name = undefined;
  }

  /**
   * Materialize an auto-link as a manual line: a straight line anchored at both
   * children's shared feeder, which suppresses (and visually replaces) the
   * auto-link. Its id defaults to the shared connection id — the line's own
   * identity — so naming an auto-link gives it a stable, meaningful id.
   */
  static fromLink(
    link: LinkEnds,
    opts: { id?: string; name?: string; namePlacement?: LineNamePlacement } = {}
  ): CompositeLine {
    return new CompositeLine(
      opts.id ?? link.connectionId,
      [
        { kind: 'anchor', instanceId: link.a.instanceId, connectionId: link.connectionId },
        { kind: 'anchor', instanceId: link.b.instanceId, connectionId: link.connectionId }
      ],
      link.kind ?? DEFAULT_LINE_KIND,
      undefined,
      undefined,
      opts.name,
      opts.namePlacement ? { ...opts.namePlacement } : undefined
    );
  }

  /** The ids of the towers this line is attached to, in route order. */
  towerIds(): string[] {
    return this.vertices.flatMap((v) => (v.kind === 'tower' ? [v.towerId] : []));
  }

  /** Connection ids this line claims via anchor vertices (drives auto-link suppression). */
  anchoredConnectionIds(): Set<string> {
    const ids = new Set<string>();
    for (const v of this.vertices) if (v.kind === 'anchor') ids.add(v.connectionId);
    return ids;
  }

  toJSON(): CompositeLineJson {
    return {
      id: this.id,
      kind: this.kind,
      ...(this.routing !== undefined ? { routing: this.routing } : {}),
      vertices: this.vertices.map((v) =>
        v.kind === 'point'
          ? { kind: 'point', x: round2(v.x), y: round2(v.y) }
          : v.kind === 'rel'
            ? { kind: 'rel', t: round2(v.t), ox: round2(v.ox), oy: round2(v.oy) }
            : v.kind === 'tower'
              ? { kind: 'tower', towerId: v.towerId }
              : { kind: 'anchor', instanceId: v.instanceId, connectionId: v.connectionId }
      ),
      ...(this.data !== undefined ? { data: cloneData(this.data) } : {}),
      ...(this.name ? { name: this.name } : {}),
      ...(this.name && this.namePlacement ? { namePlacement: { ...this.namePlacement } } : {})
    };
  }

  static fromJSON(json: CompositeLineJson): CompositeLine {
    return new CompositeLine(
      json.id ?? newId(),
      json.vertices,
      json.kind ?? DEFAULT_LINE_KIND,
      json.routing,
      cloneData(json.data),
      json.name,
      json.namePlacement ? { ...json.namePlacement } : undefined
    );
  }
}
