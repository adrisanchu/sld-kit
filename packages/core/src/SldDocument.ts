import {
  checkDiagram,
  DuplicateIdError,
  SLD_SCHEMA_VERSION,
  type DocumentMeta,
  type ElementId,
  type ElementJson,
  type GridDims,
  type SldDocumentJson,
  type SldParseError
} from '@sld-kit/schema';
import type { Cell, DocumentChange } from './types';
import { newId } from './ids';
import { SldElement } from './elements/Element';
import { BusBar } from './elements/BusBar';
import { Position } from './elements/Position';
import { Connection } from './elements/Connection';
import { elementFromJson } from './elements/factory';

/**
 * Root aggregate of a diagram: meta + grid dimensions + element map.
 *
 * Mutations are low-level and are meant to be called ONLY by commands
 * (see commands/) so every change is undoable. Each mutation bumps
 * `meta.updatedAt` and notifies subscribers — a renderer bridges those
 * notifications into its own store.
 *
 * Element insertion order is preserved by the Map and defines a stable
 * z-order (the renderer additionally groups by kind).
 */
export class SldDocument {
  meta: DocumentMeta;
  grid: GridDims;
  private elements = new Map<ElementId, SldElement>();
  private listeners = new Set<(change: DocumentChange) => void>();

  constructor(meta: Partial<DocumentMeta> = {}, grid: GridDims = { rows: 0, cols: 0 }) {
    const now = new Date().toISOString();
    this.meta = {
      id: newId(),
      name: 'New diagram',
      createdAt: now,
      updatedAt: now,
      ...meta
    };
    this.grid = { ...grid };
  }

  // ── Queries ────────────────────────────────────────────────────────────────

  getElement(id: ElementId): SldElement | undefined {
    return this.elements.get(id);
  }

  all(): SldElement[] {
    return [...this.elements.values()];
  }

  busBars(): BusBar[] {
    return this.all().filter((e): e is BusBar => e.kind === 'busbar');
  }

  positions(): Position[] {
    return this.all().filter((e): e is Position => e.kind === 'position');
  }

  connections(): Connection[] {
    return this.all().filter((e): e is Connection => e.kind === 'connection');
  }

  /** Connections that reference `id` on either endpoint. */
  connectionsOf(id: ElementId): Connection[] {
    return this.connections().filter((c) => c.elementIds().includes(id));
  }

  isEmpty(): boolean {
    return this.elements.size === 0 && this.grid.rows === 0 && this.grid.cols === 0;
  }

  /**
   * Structural + referential integrity of the live document, as the list of
   * every problem (empty = valid). Runs the same rules as the serializer, but
   * against the in-memory model so callers get feedback without a JSON
   * round-trip. Mutations are intentionally not validated on the fly (an editor
   * passes through transiently-invalid states while dragging); call this when
   * you want to check, e.g. before an export or a save.
   */
  validate(): SldParseError[] {
    return checkDiagram({
      version: SLD_SCHEMA_VERSION,
      meta: this.meta,
      grid: this.grid,
      elements: this.all().map((e) => e.toJSON())
    }).errors;
  }

  // ── Mutations (called by commands) ─────────────────────────────────────────

  /**
   * Add an element. Throws {@link DuplicateIdError} if its id is already taken,
   * leaving the document unchanged (a failed `AddElementCommand` therefore never
   * enters undo history). To change an existing element, use `replaceElement`.
   */
  addElement(el: SldElement): void {
    if (this.elements.has(el.id)) throw new DuplicateIdError([el.id], `Duplicate element id: ${el.id}`);
    this.elements.set(el.id, el);
    this.emit({ type: 'elements', ids: [el.id] });
  }

  /**
   * Remove an element. Removing a bus bar or position cascades to every
   * connection referencing it. Returns everything removed (element first,
   * then its connections) so a delete command can restore the full set on
   * undo. Removing an unknown id returns [].
   */
  removeElement(id: ElementId): SldElement[] {
    const el = this.elements.get(id);
    if (!el) return [];
    const removed: SldElement[] = [el];
    this.elements.delete(id);
    if (el.kind !== 'connection') {
      for (const conn of this.connectionsOf(id)) {
        this.elements.delete(conn.id);
        removed.push(conn);
      }
    }
    this.emit({ type: 'elements', ids: removed.map((e) => e.id) });
    return removed;
  }

  /** Move a position to a new cell, or a bus bar to a new row. */
  moveElement(id: ElementId, cell: Cell): void {
    const el = this.elements.get(id);
    if (!el) return;
    if (el instanceof Position) {
      el.row = cell.row;
      el.col = cell.col;
    } else if (el instanceof BusBar) {
      el.row = cell.row;
    } else {
      return;
    }
    this.emit({ type: 'elements', ids: [id] });
  }

  /**
   * Replace an element in place from its JSON shape (same id, same z-order
   * — Map.set on an existing key preserves insertion order). Used by
   * UpdateElementCommand for undoable arbitrary edits.
   */
  replaceElement(json: ElementJson): void {
    if (!this.elements.has(json.id)) return;
    this.elements.set(json.id, elementFromJson(json));
    this.emit({ type: 'elements', ids: [json.id] });
  }

  /**
   * Rename an element's id, repointing every connection endpoint that
   * referenced the old id so the diagram stays internally consistent (a shared
   * id is how the composite editor recognizes the same physical asset across
   * two documents). Z-order is preserved: the renamed element keeps its slot in
   * the insertion sequence.
   *
   * No-ops (returns false) when `from` is unknown, `to` is empty, `from === to`,
   * or `to` is already taken — callers that need to surface a conflict should
   * check `getElement(to)` first, mirroring how MoveElementCommand assumes a
   * valid plan. Being its own inverse (`renameElement(to, from)` undoes it),
   * it needs no snapshot bookkeeping to be undoable.
   */
  renameElement(from: ElementId, to: ElementId): boolean {
    if (!to || from === to || !this.elements.has(from) || this.elements.has(to)) return false;
    // Maps can't rename a key in place without losing order, so rebuild the map
    // in insertion order, swapping the renamed key and repointing references.
    const rebuilt = new Map<ElementId, SldElement>();
    for (const [id, el] of this.elements) {
      const json = el.toJSON();
      if (id === from) json.id = to;
      if (json.kind === 'connection') {
        if (json.from.kind === 'element' && json.from.id === from) json.from = { ...json.from, id: to };
        if (json.to.kind === 'element' && json.to.id === from) json.to = { ...json.to, id: to };
      }
      rebuilt.set(id === from ? to : id, elementFromJson(json));
    }
    this.elements = rebuilt;
    this.emit({ type: 'replace' });
    return true;
  }

  setGrid(rows: number, cols: number): void {
    this.grid = { rows, cols };
    this.emit({ type: 'grid' });
  }

  /**
   * Size the grid to exactly contain the current elements, plus optional
   * `pad` empty lanes on each axis. Lets an author place bars and bays first
   * and let the dimensions follow, instead of committing to `rows`/`cols` up
   * front. `rows` fits the lowest element (`max(row) + 1`, over positions and
   * bars); `cols` fits the widest position (`max(col + colSpan)`). Only ever
   * grows or tightens to fit — it never moves an element. An empty document
   * stays 0×0.
   */
  fitGrid(opts: { pad?: number } = {}): void {
    const pad = opts.pad ?? 0;
    let rows = 0;
    let cols = 0;
    for (const el of this.elements.values()) {
      if (el instanceof Position) {
        rows = Math.max(rows, el.row + 1);
        cols = Math.max(cols, el.col + el.colSpan);
      } else if (el instanceof BusBar) {
        rows = Math.max(rows, el.row + 1);
      }
    }
    this.setGrid(rows > 0 ? rows + pad : 0, cols > 0 ? cols + pad : 0);
  }

  /** Insert an empty row at `at`, shifting every element at row >= at down. */
  insertRow(at: number): void {
    for (const el of this.elements.values()) {
      if ((el instanceof Position || el instanceof BusBar) && el.row >= at) el.row += 1;
    }
    this.grid = { ...this.grid, rows: this.grid.rows + 1 };
    this.emit({ type: 'grid' });
  }

  /** Remove row `at` (caller ensures it is empty), shifting rows above it up. */
  removeRow(at: number): void {
    for (const el of this.elements.values()) {
      if ((el instanceof Position || el instanceof BusBar) && el.row > at) el.row -= 1;
    }
    this.grid = { ...this.grid, rows: Math.max(0, this.grid.rows - 1) };
    this.emit({ type: 'grid' });
  }

  /** Insert an empty column at `at`, shifting positions with col >= at right. */
  insertCol(at: number): void {
    for (const el of this.elements.values()) {
      if (el instanceof Position && el.col >= at) el.col += 1;
    }
    this.grid = { ...this.grid, cols: this.grid.cols + 1 };
    this.emit({ type: 'grid' });
  }

  /** Remove column `at` (caller ensures Grid.isColEmpty(at)), shifting columns above it left. */
  removeCol(at: number): void {
    for (const el of this.elements.values()) {
      if (el instanceof Position && el.col > at) el.col -= 1;
    }
    this.grid = { ...this.grid, cols: Math.max(0, this.grid.cols - 1) };
    this.emit({ type: 'grid' });
  }

  updateMeta(patch: Partial<Omit<DocumentMeta, 'id' | 'createdAt' | 'updatedAt'>>): void {
    this.meta = { ...this.meta, ...patch };
    this.emit({ type: 'meta' });
  }

  /**
   * Replace grid + elements + meta from a JSON document, keeping this
   * document's identity (meta.id, createdAt). Used by SnapshotCommand
   * (matrix re-scaffold, JSON import) so compound operations undo in one
   * step.
   */
  replaceContents(json: SldDocumentJson): void {
    this.meta = { ...json.meta, id: this.meta.id, createdAt: this.meta.createdAt };
    this.grid = { ...json.grid };
    this.elements = new Map(json.elements.map((e) => [e.id, elementFromJson(e)]));
    this.emit({ type: 'replace' });
  }

  // ── Change notification ────────────────────────────────────────────────────

  subscribe(fn: (change: DocumentChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(change: DocumentChange): void {
    this.meta.updatedAt = new Date().toISOString();
    for (const fn of this.listeners) fn(change);
  }
}
