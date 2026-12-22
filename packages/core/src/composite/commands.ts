import type {
  CompositeLineJson,
  CompositeLineKind,
  CompositeTowerJson,
  DiagramInstanceJson,
  ExternalDirection,
  LineRouting,
  LineVertexJson
} from '@sld-kit/schema';
import type { Command } from '../commands/Command';
import type { SldDocument } from '../SldDocument';
import { CompositeDocument } from './CompositeDocument';
import { CompositeLine, type LineName } from './CompositeLine';
import { CompositeTower } from './CompositeTower';
import type { Point } from '../layout/geometry';
import { DiagramInstance, type LabelPlacement } from './DiagramInstance';

export type { LabelPlacement };

/** Add a placed child to the composite. */
export class AddChildCommand implements Command<CompositeDocument> {
  readonly label = 'Add diagram';

  constructor(private instance: DiagramInstance) {}

  do(doc: CompositeDocument): void {
    doc.addChild(this.instance);
  }

  undo(doc: CompositeDocument): void {
    doc.removeChild(this.instance.id);
  }
}

/**
 * Remove a child. Captures its JSON and its already-resolved document on the
 * first `do`, so undo restores the exact instance without needing a resolver.
 */
export class RemoveChildCommand implements Command<CompositeDocument> {
  readonly label = 'Remove diagram';
  private snapshot: DiagramInstanceJson | null = null;
  private resolved: SldDocument | null = null;
  private resolveAttempted = false;

  constructor(private id: string) {}

  do(doc: CompositeDocument): void {
    const child = doc.getChild(this.id);
    if (!child) return;
    this.snapshot = child.toJSON();
    this.resolved = child.resolved;
    this.resolveAttempted = child.resolveAttempted;
    doc.removeChild(this.id);
  }

  undo(doc: CompositeDocument): void {
    if (!this.snapshot) return;
    const inst = DiagramInstance.fromJSON(this.snapshot);
    inst.resolved = this.resolved;
    inst.resolveAttempted = this.resolveAttempted;
    doc.addChild(inst);
  }
}

/**
 * Covers both move and rotate via before/after transform snapshots; the label
 * distinguishes the two ('Mover esquema' | 'Rotar esquema'). Committed once at
 * pointer-up after the gesture is applied transiently to the instance.
 */
export class TransformChildCommand implements Command<CompositeDocument> {
  constructor(
    readonly label: string,
    private id: string,
    private before: { x: number; y: number; angleDeg: number },
    private after: { x: number; y: number; angleDeg: number }
  ) {}

  do(doc: CompositeDocument): void {
    doc.setChildTransform(this.id, this.after.x, this.after.y, this.after.angleDeg);
  }

  undo(doc: CompositeDocument): void {
    doc.setChildTransform(this.id, this.before.x, this.before.y, this.before.angleDeg);
  }
}

/**
 * Reposition a child's name label (slot + quarter-turn direction) via
 * before/after snapshots — a discrete, single-step edit, undoable like a move.
 */
export class SetChildLabelCommand implements Command<CompositeDocument> {
  readonly label = 'Move diagram name';

  constructor(
    private id: string,
    private before: LabelPlacement,
    private after: LabelPlacement
  ) {}

  do(doc: CompositeDocument): void {
    doc.setChildLabel(this.id, this.after.anchor, this.after.direction);
  }

  undo(doc: CompositeDocument): void {
    doc.setChildLabel(this.id, this.before.anchor, this.before.direction);
  }
}

/** Add a manually-drawn line to the composite. */
export class AddLineCommand implements Command<CompositeDocument> {
  readonly label = 'Add line';

  constructor(private line: CompositeLine) {}

  do(doc: CompositeDocument): void {
    doc.addLine(this.line);
  }

  undo(doc: CompositeDocument): void {
    doc.removeLine(this.line.id);
  }
}

/** Remove a line, snapshotting its JSON on the first `do` so undo restores it exactly. */
export class RemoveLineCommand implements Command<CompositeDocument> {
  readonly label = 'Remove line';
  private snapshot: CompositeLineJson | null = null;

  constructor(private id: string) {}

  do(doc: CompositeDocument): void {
    const line = doc.getLine(this.id);
    if (!line) return;
    this.snapshot = line.toJSON();
    doc.removeLine(this.id);
  }

  undo(doc: CompositeDocument): void {
    if (!this.snapshot) return;
    doc.addLine(CompositeLine.fromJSON(this.snapshot));
  }
}

/**
 * Replace a line's vertices via before/after snapshots — covers adding a bend,
 * moving a vertex, and re-anchoring an endpoint; the label distinguishes them.
 * Committed once at pointer-up after the gesture is applied transiently.
 */
export class UpdateLineCommand implements Command<CompositeDocument> {
  constructor(
    readonly label: string,
    private id: string,
    private before: LineVertexJson[],
    private after: LineVertexJson[]
  ) {}

  do(doc: CompositeDocument): void {
    doc.setLineVertices(this.id, this.after);
  }

  undo(doc: CompositeDocument): void {
    doc.setLineVertices(this.id, this.before);
  }
}

/** Change a line's functional type (overhead ↔ cable ↔ transformer ↔ demand). */
export class UpdateLineKindCommand implements Command<CompositeDocument> {
  readonly label = 'Change line type';

  constructor(
    private id: string,
    private before: CompositeLineKind,
    private after: CompositeLineKind
  ) {}

  do(doc: CompositeDocument): void {
    doc.setLineKind(this.id, this.after);
  }

  undo(doc: CompositeDocument): void {
    doc.setLineKind(this.id, this.before);
  }
}

/**
 * Replace a line's opaque `data` via before/after snapshots (e.g. updated
 * ratings from the consumer's model). `undefined` clears it. Undoable.
 */
export class SetLineDataCommand implements Command<CompositeDocument> {
  readonly label = 'Update line data';

  constructor(
    private id: string,
    private before: unknown,
    private after: unknown
  ) {}

  do(doc: CompositeDocument): void {
    doc.setLineData(this.id, this.after);
  }

  undo(doc: CompositeDocument): void {
    doc.setLineData(this.id, this.before);
  }
}

/**
 * Rename a line and/or move its name label (slot + orientation) via
 * before/after snapshots — a discrete edit, undoable like a child's
 * `SetChildLabelCommand`. An absent `name` clears it. To name an *auto-link*,
 * materialize it instead: `new AddLineCommand(CompositeLine.fromLink(link, { name }))`.
 */
export class SetLineNameCommand implements Command<CompositeDocument> {
  readonly label = 'Rename line';

  constructor(
    private id: string,
    private before: LineName,
    private after: LineName
  ) {}

  do(doc: CompositeDocument): void {
    doc.setLineName(this.id, this.after.name, this.after.placement);
  }

  undo(doc: CompositeDocument): void {
    doc.setLineName(this.id, this.before.name, this.before.placement);
  }
}

/**
 * Lock (or unlock) the placement of one or more children — a locked child keeps
 * its exact position: no layout algorithm moves it. Takes a list of ids (ready
 * for multi-select); each child's previous state is recorded on the first `do`,
 * so undo restores a mixed selection exactly. Unknown ids are skipped.
 */
export class SetChildrenLockedCommand implements Command<CompositeDocument> {
  readonly label: string;
  private before: Map<string, boolean> | null = null;
  private readonly ids: string[];

  constructor(
    ids: Iterable<string>,
    private locked: boolean
  ) {
    this.ids = [...ids];
    this.label = locked ? 'Lock position' : 'Unlock position';
  }

  do(doc: CompositeDocument): void {
    this.before ??= new Map(
      this.ids.flatMap((id) => {
        const child = doc.getChild(id);
        return child ? [[id, child.locked] as const] : [];
      })
    );
    for (const id of this.before.keys()) doc.setChildLocked(id, this.locked);
  }

  undo(doc: CompositeDocument): void {
    for (const [id, locked] of this.before ?? []) doc.setChildLocked(id, locked);
  }
}

/**
 * Pin (or clear) a feeder's exit direction on a child, via before/after
 * snapshots — a deliberate per-instance override that beats the auto-facing
 * policy and the child's authored direction. `undefined` clears the pin (back to
 * auto/authored). Undoable like any discrete edit.
 */
export class SetPortDirectionCommand implements Command<CompositeDocument> {
  constructor(
    readonly label: string,
    private instanceId: string,
    private connectionId: string,
    private before: ExternalDirection | undefined,
    private after: ExternalDirection | undefined
  ) {}

  do(doc: CompositeDocument): void {
    doc.setPortDirection(this.instanceId, this.connectionId, this.after);
  }

  undo(doc: CompositeDocument): void {
    doc.setPortDirection(this.instanceId, this.connectionId, this.before);
  }
}

/** Toggle the composite between the box (grid-level) view and the detailed view. */
export class SetBoxModeCommand implements Command<CompositeDocument> {
  readonly label = 'Toggle box view';

  constructor(
    private before: boolean,
    private after: boolean
  ) {}

  do(doc: CompositeDocument): void {
    doc.updateMeta({ boxMode: this.after });
  }

  undo(doc: CompositeDocument): void {
    doc.updateMeta({ boxMode: this.before });
  }
}

/**
 * Toggle the composite's auto-facing policy (strict ↔ flexible). Derived facing
 * sides aren't persisted, so this only flips the policy flag; the layout
 * re-derives every feeder's side on the next pass.
 */
export class SetAutoFacingCommand implements Command<CompositeDocument> {
  readonly label = 'Toggle auto-facing';

  constructor(
    private before: boolean,
    private after: boolean
  ) {}

  do(doc: CompositeDocument): void {
    doc.updateMeta({ autoFacing: this.after });
  }

  undo(doc: CompositeDocument): void {
    doc.updateMeta({ autoFacing: this.before });
  }
}

/**
 * Set the composite's default line routing (`meta.defaultRouting`), e.g. to
 * flip auto lines between sharp `orthogonal` and rounded `curved` bends.
 * `undefined` clears it (back to `straight`). Per-line overrides are untouched.
 */
export class SetDefaultRoutingCommand implements Command<CompositeDocument> {
  readonly label = 'Set line routing';

  constructor(
    private before: LineRouting | undefined,
    private after: LineRouting | undefined
  ) {}

  do(doc: CompositeDocument): void {
    doc.updateMeta({ defaultRouting: this.after });
  }

  undo(doc: CompositeDocument): void {
    doc.updateMeta({ defaultRouting: this.before });
  }
}

/**
 * Run a single-diagram command (e.g. an `UpdateElementCommand` toggling a bay's
 * `Position.state`) against one child's resolved document, as ONE step of the
 * composite's history — so a composite editor keeps a single undo/redo stack
 * while editing a child's internals. Notifies the composite (`touchChild`) so
 * views re-layout. No-op when the child is missing or unresolved.
 *
 * Note: instances placed from the same `libraryId` share one resolved document,
 * so an edit shows on all of them.
 */
export class ChildDocumentCommand implements Command<CompositeDocument> {
  readonly label: string;

  constructor(
    private instanceId: string,
    private inner: Command<SldDocument>
  ) {
    this.label = inner.label;
  }

  do(doc: CompositeDocument): void {
    const child = doc.getChild(this.instanceId)?.resolved;
    if (!child) return;
    this.inner.do(child);
    doc.touchChild(this.instanceId);
  }

  undo(doc: CompositeDocument): void {
    const child = doc.getChild(this.instanceId)?.resolved;
    if (!child) return;
    this.inner.undo(child);
    doc.touchChild(this.instanceId);
  }
}

/**
 * Add a transmission tower. Attaching lines to it is a separate step
 * (`attachLineToTowerCommand`); batch them for one undo step.
 */
export class AddTowerCommand implements Command<CompositeDocument> {
  readonly label = 'Add tower';
  private readonly json: CompositeTowerJson;

  constructor(tower: CompositeTower) {
    this.json = tower.toJSON();
  }

  do(doc: CompositeDocument): void {
    doc.addTower(CompositeTower.fromJSON(this.json));
  }

  undo(doc: CompositeDocument): void {
    doc.removeTower(this.json.id);
  }
}

/**
 * Remove a tower on its own. Lines still attached to it would then name a
 * missing tower: use `removeTowerCommand`, which detaches them in the same step.
 */
export class RemoveTowerCommand implements Command<CompositeDocument> {
  readonly label = 'Delete tower';
  private snapshot: CompositeTowerJson | null = null;

  constructor(private id: string) {}

  do(doc: CompositeDocument): void {
    const tower = doc.getTower(this.id);
    if (!tower) return;
    this.snapshot = tower.toJSON();
    doc.removeTower(this.id);
  }

  undo(doc: CompositeDocument): void {
    if (this.snapshot) doc.addTower(CompositeTower.fromJSON(this.snapshot));
  }
}

/**
 * Move one or more towers, via before/after positions (a drag commits once, at
 * pointer-up). A pinned tower moves; a riding one is pinned where it's dropped
 * when its move says so (`before: null`, see the constructor), and is skipped
 * otherwise.
 */
export class MoveTowersCommand implements Command<CompositeDocument> {
  readonly label: string;

  /** `before: null` moves a riding tower: it is pinned at `after`, and riding again on undo. */
  constructor(private moves: { id: string; before: Point | null; after: Point }[]) {
    this.label = moves.length > 1 ? `Move ${moves.length} towers` : 'Move tower';
  }

  do(doc: CompositeDocument): void {
    for (const m of this.moves) {
      const tower = doc.getTower(m.id);
      if (tower && (tower.pinned || m.before === null)) doc.setTowerPosition(m.id, m.after);
    }
  }

  undo(doc: CompositeDocument): void {
    for (const m of this.moves) {
      if (!doc.getTower(m.id)?.pinned) continue;
      doc.setTowerPosition(m.id, m.before ?? undefined);
    }
  }
}

/**
 * Change a tower's own fields (name, pin, axis, circuit order, lock, `data`)
 * via before/after snapshots of the same tower: pinning gives it a position,
 * unpinning drops it, "swap circuits" sets `circuitOrder`. Its lines are
 * untouched. The label says which edit it was.
 */
export class UpdateTowerCommand implements Command<CompositeDocument> {
  constructor(
    readonly label: string,
    private before: CompositeTowerJson,
    private after: CompositeTowerJson
  ) {}

  do(doc: CompositeDocument): void {
    doc.setTower(this.after);
  }

  undo(doc: CompositeDocument): void {
    doc.setTower(this.before);
  }
}
