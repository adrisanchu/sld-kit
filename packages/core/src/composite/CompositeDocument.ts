import {
  DuplicateIdError,
  normalizeQuarterTurn,
  type CompositeLineKind,
  type CompositeMeta,
  type ExternalDirection,
  type LabelAnchor,
  type LineNamePlacement,
  type LineRouting,
  type LineVertexJson,
  type CompositeTowerJson
} from '@sld-kit/schema';
import type { Point } from '../layout/geometry';
import { newId } from '../ids';
import { CompositeLine } from './CompositeLine';
import { CompositeTower } from './CompositeTower';
import { DiagramInstance } from './DiagramInstance';
import type { DocumentResolver } from './DocumentResolver';

export type CompositeChange =
  | { type: 'children'; ids: string[] }
  | { type: 'lines'; ids: string[] }
  | { type: 'towers'; ids: string[] }
  | { type: 'meta' }
  | { type: 'replace' };

/**
 * Root aggregate of a composite ("diagram of diagrams"): meta + an ordered map
 * of child diagram instances + change listeners. Mirrors `SldDocument`:
 * mutations are low-level and meant to be called ONLY by commands, each bumps
 * `meta.updatedAt` and notifies subscribers, and insertion order is the stable
 * z-order.
 */
export class CompositeDocument {
  meta: CompositeMeta;
  private children = new Map<string, DiagramInstance>();
  private lines = new Map<string, CompositeLine>();
  private towers = new Map<string, CompositeTower>();
  private listeners = new Set<(change: CompositeChange) => void>();

  constructor(meta: Partial<CompositeMeta> = {}) {
    const now = new Date().toISOString();
    this.meta = {
      id: newId(),
      name: 'New composite',
      createdAt: now,
      updatedAt: now,
      ...meta
    };
  }

  // ── Queries ────────────────────────────────────────────────────────────────

  getChild(id: string): DiagramInstance | undefined {
    return this.children.get(id);
  }

  /** Insertion order = z-order. */
  allChildren(): DiagramInstance[] {
    return [...this.children.values()];
  }

  getLine(id: string): CompositeLine | undefined {
    return this.lines.get(id);
  }

  /** Insertion order. */
  allLines(): CompositeLine[] {
    return [...this.lines.values()];
  }

  /**
   * Lines with an anchor on a child — or, given `connectionId`, on that one
   * feeder of the child. Insertion order. Use it to find a feeder's free/used
   * state, or every line to cascade when a child or feeder goes away.
   */
  linesAt(instanceId: string, connectionId?: string): CompositeLine[] {
    return this.allLines().filter((ln) =>
      ln.vertices.some(
        (v) =>
          v.kind === 'anchor' &&
          v.instanceId === instanceId &&
          (connectionId === undefined || v.connectionId === connectionId)
      )
    );
  }

  getTower(id: string): CompositeTower | undefined {
    return this.towers.get(id);
  }

  /** Insertion order. */
  allTowers(): CompositeTower[] {
    return [...this.towers.values()];
  }

  /**
   * The lines attached to a tower (a `tower` vertex naming it), in insertion
   * order: one line is a single-circuit tower, two or more a double (or
   * multi) circuit. Derived, like CIM's `Asset.PowerSystemResources`.
   */
  linesThrough(towerId: string): CompositeLine[] {
    return this.allLines().filter((ln) => ln.vertices.some((v) => v.kind === 'tower' && v.towerId === towerId));
  }

  /**
   * A line's towers in route order (its `tower` vertices, first end to last),
   * so "where is T-32 on this line" is an index. Unknown tower ids are skipped.
   */
  towersOf(lineId: string): CompositeTower[] {
    const line = this.lines.get(lineId);
    if (!line) return [];
    return line.vertices.flatMap((v) => {
      const tower = v.kind === 'tower' ? this.towers.get(v.towerId) : undefined;
      return tower ? [tower] : [];
    });
  }

  isEmpty(): boolean {
    return this.children.size === 0 && this.lines.size === 0 && this.towers.size === 0;
  }

  // ── Open-time resolution ─────────────────────────────────────────────────

  /**
   * Resolve every child against the library. Resolution happens once, at open
   * time — that is what "live reference" means: no cross-document reactivity
   * while the composite is open, fresh content on the next open.
   */
  resolveChildren(resolver: DocumentResolver): void {
    for (const child of this.children.values()) child.resolve(resolver);
  }

  // ── Mutations (called by commands) ─────────────────────────────────────────

  /** Add a child. Throws {@link DuplicateIdError} if its id is taken, leaving the composite unchanged. */
  addChild(inst: DiagramInstance): void {
    if (this.children.has(inst.id)) {
      throw new DuplicateIdError([inst.id], `Duplicate child id: ${inst.id}`, { code: 'C022' });
    }
    this.children.set(inst.id, inst);
    this.emit({ type: 'children', ids: [inst.id] });
  }

  removeChild(id: string): DiagramInstance | null {
    const child = this.children.get(id);
    if (!child) return null;
    this.children.delete(id);
    this.emit({ type: 'children', ids: [id] });
    return child;
  }

  /** Single mutation behind both move and rotate; the label distinguishes them. */
  setChildTransform(id: string, x: number, y: number, angleDeg: number): void {
    const child = this.children.get(id);
    if (!child) return;
    child.x = x;
    child.y = y;
    child.angleDeg = ((angleDeg % 360) + 360) % 360;
    this.emit({ type: 'children', ids: [id] });
  }

  /** Reposition/re-orient a child's name label (slot + quarter-turn direction). */
  setChildLabel(id: string, anchor: LabelAnchor, direction: number): void {
    const child = this.children.get(id);
    if (!child) return;
    child.labelAnchor = anchor;
    child.labelDirection = normalizeQuarterTurn(direction);
    this.emit({ type: 'children', ids: [id] });
  }

  /** Lock or unlock a child's placement (see `DiagramInstance.locked`). */
  setChildLocked(id: string, locked: boolean): void {
    const child = this.children.get(id);
    if (!child || child.locked === locked) return;
    child.locked = locked;
    this.emit({ type: 'children', ids: [id] });
  }

  /**
   * Pin (or clear, with `undefined`) a feeder's exit-direction override on a
   * child. A composition-owned presentation choice, mirroring `setChildLabel` —
   * the highest-precedence input to the effective-direction `COALESCE`.
   */
  setPortDirection(instanceId: string, connectionId: string, dir: ExternalDirection | undefined): void {
    const child = this.children.get(instanceId);
    if (!child) return;
    child.portDirections = dir
      ? { ...child.portDirections, [connectionId]: dir }
      : Object.fromEntries(Object.entries(child.portDirections).filter(([id]) => id !== connectionId));
    this.emit({ type: 'children', ids: [instanceId] });
  }

  /**
   * Signal that a child's *resolved document* changed (e.g. a bay toggled
   * open), so composite subscribers re-layout. A child's content isn't part of
   * the composite model, so its edits don't notify on their own. Low-level:
   * called by {@link ChildDocumentCommand}.
   */
  touchChild(instanceId: string): void {
    if (!this.children.has(instanceId)) return;
    this.emit({ type: 'children', ids: [instanceId] });
  }

  /** Add a line. Throws {@link DuplicateIdError} if its id is taken, leaving the composite unchanged. */
  addLine(line: CompositeLine): void {
    if (this.lines.has(line.id)) {
      throw new DuplicateIdError([line.id], `Duplicate line id: ${line.id}`, { code: 'C042' });
    }
    this.lines.set(line.id, line);
    this.emit({ type: 'lines', ids: [line.id] });
  }

  removeLine(id: string): CompositeLine | null {
    const line = this.lines.get(id);
    if (!line) return null;
    this.lines.delete(id);
    this.emit({ type: 'lines', ids: [id] });
    return line;
  }

  setLineVertices(id: string, vertices: LineVertexJson[]): void {
    const line = this.lines.get(id);
    if (!line) return;
    line.vertices = vertices;
    this.emit({ type: 'lines', ids: [id] });
  }

  setLineKind(id: string, kind: CompositeLineKind): void {
    const line = this.lines.get(id);
    if (!line) return;
    line.kind = kind;
    this.emit({ type: 'lines', ids: [id] });
  }

  /**
   * Replace a line's opaque `data` (deep-copied; `undefined` clears it). Call
   * it only through {@link SetLineDataCommand}.
   */
  setLineData(id: string, data: unknown): void {
    const line = this.lines.get(id);
    if (!line) return;
    line.data = data === undefined ? undefined : structuredClone(data);
    this.emit({ type: 'lines', ids: [id] });
  }

  /**
   * Name (or unname, with `undefined`/empty) a line and set where its name sits.
   * Call it only through {@link SetLineNameCommand}.
   */
  setLineName(id: string, name: string | undefined, placement: LineNamePlacement | undefined): void {
    const line = this.lines.get(id);
    if (!line) return;
    line.name = name || undefined;
    line.namePlacement = placement ? { ...placement } : undefined;
    this.emit({ type: 'lines', ids: [id] });
  }

  setLineRouting(id: string, routing: LineRouting | undefined): void {
    const line = this.lines.get(id);
    if (!line) return;
    line.routing = routing;
    this.emit({ type: 'lines', ids: [id] });
  }

  /** Add a tower. Throws {@link DuplicateIdError} if its id is taken, leaving the composite unchanged. */
  addTower(tower: CompositeTower): void {
    if (this.towers.has(tower.id)) {
      throw new DuplicateIdError([tower.id], `Duplicate tower id: ${tower.id}`, { code: 'C062' });
    }
    this.towers.set(tower.id, tower);
    this.emit({ type: 'towers', ids: [tower.id] });
  }

  /** Remove a tower (its lines' `tower` vertices are the caller's: see `removeTowerCommand`). */
  removeTower(id: string): CompositeTower | null {
    const tower = this.towers.get(id);
    if (!tower) return null;
    this.towers.delete(id);
    this.emit({ type: 'towers', ids: [id] });
    return tower;
  }

  /** Pin a tower at `position`, or unpin it (`undefined`) so it rides its lines. */
  setTowerPosition(id: string, position: Point | undefined): void {
    const tower = this.towers.get(id);
    if (!tower) return;
    tower.position = position ? { x: position.x, y: position.y } : undefined;
    this.emit({ type: 'towers', ids: [id] });
  }

  /**
   * Set every field of a tower from a snapshot of the same tower (its id
   * stays): name, position, axis, circuit order, lock and `data`. The single
   * mutation behind {@link UpdateTowerCommand}.
   */
  setTower(json: CompositeTowerJson): void {
    const tower = this.towers.get(json.id);
    if (!tower) return;
    const next = CompositeTower.fromJSON(json);
    tower.name = next.name;
    tower.position = next.position;
    tower.axis = next.axis;
    tower.circuitOrder = next.circuitOrder;
    tower.locked = next.locked;
    tower.data = next.data;
    this.emit({ type: 'towers', ids: [json.id] });
  }

  updateMeta(patch: Partial<Omit<CompositeMeta, 'id' | 'createdAt' | 'updatedAt'>>): void {
    this.meta = { ...this.meta, ...patch };
    this.emit({ type: 'meta' });
  }

  // ── Change notification ────────────────────────────────────────────────────

  subscribe(fn: (change: CompositeChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(change: CompositeChange): void {
    this.meta.updatedAt = new Date().toISOString();
    for (const fn of this.listeners) fn(change);
  }
}
