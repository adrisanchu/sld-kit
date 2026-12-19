/**
 * @sld-kit/react — React components for single-line diagrams.
 *
 * A headless pan/zoom canvas, element views and event-dispatching editor
 * chrome on top of `@sld-kit/core`. Components never open dialogs or persist
 * state themselves: they emit semantic callbacks and accept injectable label
 * maps (English defaults) and a `positionTokens` class map, so the consuming
 * app owns theming, localization, dialogs and orchestration.
 *
 * The sibling of `@sld-kit/svelte`; see `packages/README.md` for the component
 * parity table and the porting conventions.
 */

// ── Canvas + element views ────────────────────────────────────────────────
export { SldCanvas, type SldCanvasProps, type SldCanvasHandle, type ElementHover } from './SldCanvas';
export { PositionView, type PositionViewProps } from './elements/PositionView';
export { BusBarView, type BusBarViewProps } from './elements/BusBarView';
export { ConnectionView, type ConnectionViewProps } from './elements/ConnectionView';
export { GhostPreview, type GhostPreviewProps } from './elements/GhostPreview';
export { GridOverlay, type GridOverlayProps } from './elements/GridOverlay';
export { LaneOverlay, type LaneOverlayProps, type Lane } from './elements/LaneOverlay';

// ── Editor chrome (callback-dispatching, no dialogs) ──────────────────────
export { SldToolbar, type SldToolbarProps, type SldTool, type ColorMode, type LabelMode } from './SldToolbar';
export { PositionTypeFlyout, type PositionTypeFlyoutProps } from './PositionTypeFlyout';
export { MatrixCreatorFlyout, type MatrixCreatorFlyoutProps } from './MatrixCreatorFlyout';
export { ExportFlyout, type ExportFlyoutProps } from './ExportFlyout';
export { ExternalAssetPopover, type ExternalAssetPopoverProps } from './ExternalAssetPopover';
export { LaneActionChip, type LaneActionChipProps } from './LaneActionChip';
export { AssetLegend, type AssetLegendProps } from './AssetLegend';
export type { AssetLegendCategory, AssetLegendTally } from './legend';

// ── Composite ("diagram of diagrams") canvas primitives ───────────────────
export {
  CompositeCanvas,
  type CompositeCanvasProps,
  type CompositeCanvasHandle,
  type ChildDecor,
  type ChildDecorView
} from './composite/CompositeCanvas';
export {
  CompositeExplorer,
  type CompositeExplorerProps,
  type CompositeExplorerHandle
} from './composite/CompositeExplorer';
export { CompositeToolbar, type CompositeToolbarProps } from './composite/CompositeToolbar';
export {
  CompositeSearch,
  SearchPanel,
  type CompositeSearchProps,
  type SearchPanelProps
} from './composite/CompositeSearch';
export { LocateBeacon, type LocateBeaconProps } from './composite/LocateBeacon';
export {
  CompositeFilter,
  FilterPanel,
  type CompositeFilterProps,
  type FilterPanelProps
} from './composite/CompositeFilter';
export { ChildDiagramView, type ChildDiagramViewProps } from './composite/ChildDiagramView';
export { SelectionFrame, type SelectionFrameProps } from './composite/SelectionFrame';
export type { ChildHover, FrameCorners } from './composite/frameGeometry';
export { SymbolGlyph, type SymbolGlyphProps } from './composite/SymbolGlyph';
export { orthogonalizePolyline } from './composite/routing';

// ── Flow overlay (generic animated lines; domain-agnostic) ────────────────
export { FlowOverlay, type FlowOverlayProps } from './flow/FlowOverlay';
export { LineLabelOverlay, type LineLabelOverlayProps } from './flow/LineLabelOverlay';
export { worldLines, type WorldLine } from './flow/worldLines';
export { type FlowStyle, type FlowResolver, type LineLabel, type LineLabelResolver } from './flow/flow';

// ── Utilities ─────────────────────────────────────────────────────────────
export { createPanZoom, type PanZoom, type ViewBox, type ContentBounds } from './panzoom';
export { writable, type ReadableStore, type WritableStore } from './store';
export { useStore } from './useStore';
export { useSldDocument, type Subscribable } from './useSldDocument';
export { useCommandStack, type CommandStackLike, type UndoRedoState } from './useCommandStack';
export { downloadText, downloadBlob, slugify } from './download';
export {
  snapshotSvg,
  CHROME_ATTR,
  type SnapshotSvgOptions,
  type ExportSvgOptions,
  type SnapshotBounds,
  type SnapshotColor
} from './snapshot';
export { type FormatResolver } from './format';
export { DEFAULT_VIEW_STYLE, resolveViewStyle, type SldViewStyle } from './style';

// ── Injectable labels + tokens ────────────────────────────────────────────
export {
  DEFAULT_POSITION_TOKENS,
  DEFAULT_POSITION_TYPE_LABELS,
  DEFAULT_TOOLBAR_LABELS,
  DEFAULT_POSITION_TYPE_FLYOUT_LABELS,
  DEFAULT_MATRIX_LABELS,
  DEFAULT_EXPORT_LABELS,
  DEFAULT_EXTERNAL_ASSET_LABELS,
  DEFAULT_LANE_OVERLAY_LABELS,
  DEFAULT_LANE_ACTION_CHIP_LABELS,
  DEFAULT_COMPOSITE_TOOLBAR_LABELS,
  DEFAULT_COMPOSITE_SEARCH_LABELS,
  DEFAULT_COMPOSITE_FILTER_LABELS,
  filterLabels,
  DEFAULT_CHILD_NOT_FOUND,
  DEFAULT_ASSET_LEGEND_LABELS,
  DEFAULT_ASSET_LEGEND_TYPE_LABELS,
  type PositionTokens,
  type SldToolbarLabels,
  type PositionTypeFlyoutLabels,
  type MatrixCreatorLabels,
  type ExportFlyoutLabels,
  type ExternalAssetPopoverLabels,
  type LaneOverlayLabels,
  type LaneActionChipLabels,
  type CompositeToolbarLabels,
  type CompositeSearchLabels,
  type CompositeFilterLabels,
  type CompositeFilterLabelOverrides,
  type AssetLegendLabels
} from './labels';
