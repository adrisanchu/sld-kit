import {
  DuplicateIdError,
  SldParseError,
  type DocumentMeta,
  type ElementId,
  type ExternalAssetKind,
  type ExternalDirection,
  type PositionType,
  type SwitchState
} from '@sld-kit/schema';
import { SldDocument } from './SldDocument';
import { BusBar } from './elements/BusBar';
import { Position } from './elements/Position';
import { Connection } from './elements/Connection';
import { element, external } from './elements/endpoints';
import { nextPositionLabel, POSITION_LABEL_PREFIX } from './naming';
import { autoWire } from './wiring';
import { cloneData } from './elements/Element';
import { newId } from './ids';

/** Fields every feeder spec shares, whatever its asset. */
export interface FeederSpecBase {
  label: string;
  /** Arrow direction; omit to let the layout derive it (up toward the nearer bar). */
  direction?: ExternalDirection;
  /**
   * Which row gap of the position the feeder taps (the virtual junction node),
   * as on an element endpoint. Omit to let the layout derive it: away from the
   * bars for a bay outside the bar block (bar → position → tie), toward mid-bay
   * for one between bars. Set `'above'` / `'below'` to override, e.g. to pin a
   * breaker-and-a-half tap between two positions of the same column.
   */
  tap?: 'above' | 'below';
  /** Side of the column the feeder's vertical lane runs on (default `'right'`). Ignored for left/right exits. */
  side?: 'left' | 'right';
  /**
   * Explicit connection id; defaults to a fresh `newId()`. Set it to give a
   * feeder a stable, shareable id — e.g. a tie-line that a composite auto-links
   * by matching the same id across two diagrams.
   */
  id?: ElementId;
  /**
   * Opaque consumer metadata for the feeder's connection (see `SldElement.data`):
   * roundtripped, never read. Deep-copied, like a position's `data`.
   */
  data?: unknown;
}

/** The third winding's end of a three-winding feeder. `id` defaults to a fresh `newId()`. */
export interface FeederBranchSpec {
  label: string;
  /** Explicit branch id: an external id like a feeder's, matched across composite children. */
  id?: ElementId;
}

/**
 * The outgoing line a position feeds out of the diagram, if any. A variant on
 * `asset`: a three-winding transformer (`transformer3w`) also takes its third
 * winding's end (`branch`), which TypeScript requires there and rejects on
 * every other asset. `label` stays the main far winding, as on a two-winding
 * transformer. JSON / generated specs are checked the same way at build time.
 */
export type FeederSpec = FeederSpecBase &
  (
    | { asset: Exclude<ExternalAssetKind, 'transformer3w'>; branch?: never }
    | { asset: 'transformer3w'; branch: FeederBranchSpec }
  );

/** One bay position: its functional type + row. `label` is optional (auto-named). */
export interface BayPositionSpec {
  type: PositionType;
  row: number;
  /** Explicit element id; defaults to a fresh `newId()`. Set it to address the position later (e.g. switch state). */
  id?: ElementId;
  /** Opaque consumer metadata (see `SldElement.data`) — roundtripped, never read. */
  data?: unknown;
  /** Switching state; omit for `closed`. */
  state?: SwitchState;
  /** Explicit label; when omitted, auto-named `${prefix}-${n}` for the type. */
  label?: string;
  /** Columns the position spans (default 1). */
  colSpan?: number;
  /**
   * Extra bus bars (by `id` or `label`) this position also wires to, on top of
   * its series neighbours. Series wiring only reaches the nearest element on
   * each side, so a bay drawn on one side of a double busbar (both bars below
   * it) lists both bars here; each farther bar branches off its own lane.
   */
  bars?: string[];
  /** The outgoing line this position feeds, if any. */
  feeder?: FeederSpec;
}

/**
 * A bay is one column: a stack of positions. Each position may feed its own
 * outgoing line, so a column can carry several feeders (e.g. one off the top
 * position toward the top bar and one off the bottom toward the bottom bar).
 */
export interface BaySpec {
  col: number;
  positions: BayPositionSpec[];
}

/** One busbar row. `id` / `data` are optional, like on positions. */
export interface BusBarSpec {
  label: string;
  row: number;
  /** Explicit element id; defaults to a fresh `newId()`. */
  id?: ElementId;
  /** Opaque consumer metadata (e.g. a bus number) — roundtripped, never read. */
  data?: unknown;
}

export interface BuildDocumentSpec {
  meta?: Partial<DocumentMeta>;
  busbars: BusBarSpec[];
  bays: BaySpec[];
  /** Naming-prefix overrides for auto-named positions (per position type). */
  prefixes?: Record<string, string>;
}

/**
 * Build a validated, fully-wired document from a small declarative spec —
 * describe *what you see* (bars, columns of bays, feeders) instead of placing
 * and wiring every element by hand. Composes the lower authoring tiers:
 * auto-names unlabeled positions ([[nextPositionLabel]]), sizes the grid and
 * series-wires every column ([[autoWire]] → `fitGrid`), attaches each position's
 * feeder, then runs `doc.validate()` and throws `SldParseError` if the result
 * is not internally consistent.
 *
 * `id` and `data` are optional everywhere: omit them for a quick first draft
 * (ids are generated, no data), then add them incrementally to enrich the
 * model. Explicit ids are checked up front — every clash in the spec (bars,
 * positions, feeders) is reported in one {@link DuplicateIdError} before
 * anything is built. Each spec's `data` is deep-copied, so elements never share
 * an object.
 *
 * Unlike `AddPositionCommand`, external feeders are **explicit**: a feeder hangs
 * off the specific position it leaves from (`position.feeder`), not implicitly
 * from a position's type — so the spec says exactly what leaves the diagram, and
 * a column can carry several feeders. Anything the spec can't express is still
 * reachable through the explicit element/command API.
 */
export function buildDocument(spec: BuildDocumentSpec): SldDocument {
  assertUniqueIds(spec);
  const doc = new SldDocument(spec.meta); // grid omitted → autoWire's fitGrid sizes it
  const prefixes = spec.prefixes ?? POSITION_LABEL_PREFIX;

  for (const bb of spec.busbars) {
    doc.addElement(BusBar.of({ id: bb.id, label: bb.label, row: bb.row, data: cloneData(bb.data) }));
  }

  // Place every bay's positions, auto-naming the unlabeled ones as we go so the
  // per-type counter (line-1, line-2, …) sees the labels already placed. Keep
  // each position paired with its feeder spec so we can wire it after autoWire.
  const feeders: Array<{ pos: Position; feeder: FeederSpec }> = [];
  const extraBars: Array<{ pos: Position; bars: string[] }> = [];
  for (const bay of spec.bays) {
    for (const p of bay.positions) {
      const pos = Position.of({
        id: p.id,
        data: cloneData(p.data),
        state: p.state,
        label: p.label ?? nextPositionLabel(doc, p.type, prefixes),
        type: p.type,
        row: p.row,
        col: bay.col,
        colSpan: p.colSpan
      });
      doc.addElement(pos);
      if (p.feeder) feeders.push({ pos, feeder: p.feeder });
      if (p.bars?.length) extraBars.push({ pos, bars: p.bars });
    }
  }

  // Series-wire the columns (bar↔bay, bay↔bay). Feeders are added explicitly
  // below, so suppress autoWire's type-driven auto-spawning.
  autoWire(doc, { externals: false });

  // Top up the explicit extra-bar wiring, skipping links autoWire already made.
  for (const { pos, bars } of extraBars) {
    for (const ref of bars) {
      const bar = doc.busBars().find((b) => b.id === ref) ?? doc.busBars().find((b) => b.label === ref);
      if (!bar) throw new SldParseError(`buildDocument: position "${pos.label}" references unknown bus bar "${ref}"`);
      const linked = doc.connectionsOf(pos.id).some((c) => c.elementIds().includes(bar.id));
      if (!linked) doc.addElement(Connection.of({ from: element(pos.id), to: element(bar.id) }));
    }
  }

  for (const { pos, feeder } of feeders) {
    doc.addElement(
      Connection.of({
        id: feeder.id,
        from: element(pos.id, feeder.tap),
        to: external({
          asset: feeder.asset,
          label: feeder.label,
          direction: feeder.direction,
          side: feeder.side,
          ...(feeder.branch ? { branch: { id: feeder.branch.id ?? newId(), label: feeder.branch.label } } : {})
        }),
        data: cloneData(feeder.data)
      })
    );
  }

  const errors = doc.validate();
  if (errors.length > 0) {
    throw new SldParseError(`buildDocument produced an invalid document: ${errors.map((e) => e.message).join('; ')}`);
  }

  return doc;
}

/**
 * Reject a spec whose explicit ids clash, listing every duplicate and where it
 * is (`busbar "BB1"`, `position col 1 row 2`, `feeder "SOUTH 1"`), so a model
 * enriched step by step can be fixed in one pass. Generated ids never clash.
 */
function assertUniqueIds(spec: BuildDocumentSpec): void {
  const seen = new Map<ElementId, string[]>();
  const note = (id: ElementId | undefined, where: string) => {
    if (id === undefined) return;
    seen.set(id, [...(seen.get(id) ?? []), where]);
  };
  for (const bb of spec.busbars) note(bb.id, `busbar "${bb.label}"`);
  for (const bay of spec.bays) {
    for (const p of bay.positions) {
      note(p.id, `position col ${bay.col} row ${p.row}`);
      if (p.feeder) note(p.feeder.id, `feeder "${p.feeder.label}"`);
      if (p.feeder?.branch) note(p.feeder.branch.id, `branch "${p.feeder.branch.label}" of feeder "${p.feeder.label}"`);
    }
  }
  const dups = [...seen].filter(([, where]) => where.length > 1);
  if (dups.length === 0) return;
  throw new DuplicateIdError(
    dups.map(([id]) => id),
    `buildDocument: ${dups.map(([id, where]) => `duplicate id "${id}" (${where.join(', ')})`).join('; ')}`
  );
}
