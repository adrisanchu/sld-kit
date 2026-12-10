/**
 * Core-only shared types. The persisted JSON shapes (`SldDocumentJson`,
 * `ElementJson`, `Endpoint`, …) are the file format and live in
 * `@sld-kit/schema`.
 */
import type { ElementId } from '@sld-kit/schema';

/** A slot in the diagram matrix. Row 0 is the topmost row. */
export interface Cell {
  row: number;
  col: number;
}

/** Change notifications emitted by SldDocument mutations. */
export type DocumentChange =
  { type: 'elements'; ids: ElementId[] } | { type: 'grid' } | { type: 'meta' } | { type: 'replace' };
