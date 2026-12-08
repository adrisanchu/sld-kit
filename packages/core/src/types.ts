/**
 * Core-only shared types. The persisted JSON shapes live in `@sld-kit/schema`
 * (re-exported below until the 0.25.0 cut-over removes them from core).
 */
import type { ElementId } from '@sld-kit/schema';

export {
  DEFAULT_POSITION_TYPES,
  EXTERNAL_ASSET_KINDS,
  EXTERNAL_POSITION_TYPES,
  LABEL_ANCHORS,
  type ElementId,
  type PositionType,
  type ExternalAssetKind,
  type ExternalBranch,
  type ExternalDirection,
  type LabelAnchor,
  type Endpoint,
  type ExternalEndpoint,
  type ElementKind,
  type SwitchState,
  type SubElementJson,
  type BusBarJson,
  type PositionJson,
  type ConnectionJson,
  type ElementJson,
  type GeoLocation,
  type DocumentMeta,
  type GridDims,
  type SldDocumentJson
} from '@sld-kit/schema';

/** A slot in the diagram matrix. Row 0 is the topmost row. */
export interface Cell {
  row: number;
  col: number;
}

/** Change notifications emitted by SldDocument mutations. */
export type DocumentChange =
  { type: 'elements'; ids: ElementId[] } | { type: 'grid' } | { type: 'meta' } | { type: 'replace' };
