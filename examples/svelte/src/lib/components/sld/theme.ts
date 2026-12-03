/**
 * App-owned presentation maps for single-line diagrams. `@sld-kit/core` is
 * headless and `@sld-kit/svelte` ships English defaults for every visible
 * string, so a consumer injects its own copy + tokens here and passes them to
 * each component via its `labels` prop. This example keeps them in English;
 * swap the strings below to localise the editor.
 */
import {
  resolveViewStyle,
  type SldViewStyle,
  type SldToolbarLabels,
  type MatrixCreatorLabels,
  type ExportFlyoutLabels,
  type ExternalAssetPopoverLabels,
  type LaneOverlayLabels,
  type LaneActionChipLabels,
  type CompositeToolbarLabels,
  type AssetLegendLabels,
  type AssetLegendCategory
} from '@sld-kit/svelte';
import { SLD_LAYOUT, type SldLayoutConfig, type ElementFormat } from '@sld-kit/core';

/**
 * Maps a document's voltage (kV) to a CSS class from `app.css` used in the
 * "by-voltage" color mode. Each band snaps to its nearest standard level:
 * ≥ 300 kV → 400 (red), 200–< 300 → 220 (green), 100–< 200 → 132 (blue),
 * 50–< 100 → 66 (magenta), everything else gray. Same palette in every example.
 */
export function voltageToken(kv?: number): string {
  if (kv == null) return 'sld-volt-unknown';
  if (kv >= 300) return 'sld-volt-400';
  if (kv >= 200) return 'sld-volt-220';
  if (kv >= 100) return 'sld-volt-132';
  if (kv >= 50) return 'sld-volt-66';
  return 'sld-volt-unknown';
}

/**
 * Tighter layout used when position labels are hidden: with no name to read
 * inside a box, columns and boxes can shrink so a whole site fits at a glance.
 */
export const COMPACT_LAYOUT: SldLayoutConfig = {
  ...SLD_LAYOUT,
  cellWidth: 64,
  positionBoxWidth: 44,
  positionBoxHeight: 36,
  cellGapX: 16,
  cellHeight: 64
};

/**
 * CSS class per position type, used by the live Svelte views. The classes are
 * styled in `src/app.css` with CSS variables (`--sld-pos-*`) so dark mode
 * works; the SVG exporter never uses these — it bakes literal colours from the
 * package's `DEFAULT_THEME`.
 */
export const POSITION_TYPE_TOKENS: Record<string, string> = {
  line: 'sld-pos-line',
  transformer: 'sld-pos-transformer',
  central: 'sld-pos-central',
  renewable: 'sld-pos-renewable',
  reserve: 'sld-pos-reserve',
  storage: 'sld-pos-storage',
  demand: 'sld-pos-demand',
  reactor: 'sld-pos-reactor',
  machine: 'sld-pos-machine',
  coupler: 'sld-pos-coupler'
};

/**
 * The orthogonal "commissioning" axis: *from where / when* an asset
 * enters the system, layered on top of the per-type fill as stroke width +
 * fill opacity. Categories are open strings stored in `data.sld.commissioning`;
 * an absent/`existing` category renders exactly as today (no entry → no overlay).
 *
 * `commissioningResolver` (in `./commissioning`) maps a category to one of these
 * and is passed to both the SVG export (`theme.resolveElementFormat`) and the
 * live views (`formatResolver`), so screen and export match.
 */
export const COMMISSIONING_FORMATS: Record<string, ElementFormat> = {
  // Committed by an older decree — real but recently added: a dashed border.
  'decree-x': { strokeWidth: 2, dashArray: '6 3' },
  // Planned / future — ghosted fill and a finer dotted-dash so it reads as "not yet".
  future: { strokeWidth: 2, fillOpacity: 0.45, dashArray: '2 3' }
};

/**
 * Numeric presentation config for the live views (stroke widths, opacities,
 * selection halo, composite handle sizes). One place to tune the look; the
 * defaults reproduce the package look, so override only what you need — e.g.
 * `resolveViewStyle({ connection: { strokeWidth: 2.5 } })`.
 */
export const SLD_VIEW_STYLE: SldViewStyle = resolveViewStyle();

/** Dropdown options for the commissioning category (empty = clear / untagged). */
export const COMMISSIONING_CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Untagged' },
  { value: 'existing', label: 'Existing' },
  { value: 'decree-x', label: 'New — decree X' },
  { value: 'future', label: 'Future / planned' }
];

/** Human-readable labels for position types — UI + tooltips. */
export const POSITION_TYPE_LABELS: Record<string, string> = {
  line: 'Line position',
  transformer: 'Transformer position',
  central: 'Central position',
  renewable: 'Renewable position',
  reserve: 'Reserve position',
  storage: 'Storage position',
  demand: 'Demand position',
  reactor: 'Reactor position',
  machine: 'Machine position',
  coupler: 'Coupler position'
};

/** Strings for the `@sld-kit/svelte` editor toolbar. */
export const SLD_TOOLBAR_LABELS: SldToolbarLabels = {
  fit: 'Fit to view (Shift+1)',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  export: 'Export',
  editMode: 'Edit mode (Ctrl+E)',
  exitEditMode: 'Exit edit mode (Ctrl+E)',
  select: 'Select (V)',
  matrix: 'Create grid',
  addBusBar: 'Add bus bar (B)',
  addPosition: 'Add position (P)',
  addConnection: 'Add connection (C)',
  delete: 'Delete selection (Del)',
  undo: 'Undo (Ctrl+Z)',
  redo: 'Redo (Ctrl+Shift+Z)',
  escKey: 'Esc',
  colorMode: 'Color by voltage',
  labelMode: (mode) =>
    mode === 'all'
      ? 'Labels: all (click to hide names)'
      : mode === 'topology'
        ? 'Labels: bus bars & lines (click to hide all)'
        : 'Labels: hidden (click to show all)',
  hintBusBar: 'Add bus bar: click a row edge',
  hintConnection: 'Connection: click source then target (or click the margin from a position for an external asset)',
  hintPosition: (typeLabel) => `Add position (${typeLabel}): click an empty cell`
};

export const SLD_MATRIX_LABELS: MatrixCreatorLabels = {
  heading: 'New grid (rows × columns)'
};

export const SLD_EXPORT_LABELS: ExportFlyoutLabels = {
  json: 'Export JSON',
  svg: 'Export SVG'
};

export const SLD_EXTERNAL_ASSET_LABELS: ExternalAssetPopoverLabels = {
  heading: 'External asset',
  placeholder: 'Label (optional, e.g. FEEDER A)',
  branchPlaceholder: 'Third winding label (optional)',
  cancel: 'Cancel',
  confirm: 'Add',
  kinds: {
    line: 'Line',
    transformer: 'Transformer',
    transformer3w: 'Three-winding transformer',
    renewable: 'Renewable',
    storage: 'Storage',
    demand: 'Demand',
    reactor: 'Reactor',
    machine: 'Synchronous machine'
  }
};

export const SLD_LANE_OVERLAY_LABELS: LaneOverlayLabels = {
  columnTitle: (i) => `Column ${i}`,
  rowTitle: (i) => `Row ${i}`,
  addColumn: 'Add column',
  addRow: 'Add row'
};

export const SLD_LANE_ACTION_CHIP_LABELS: LaneActionChipLabels = {
  columnTitle: (i) => `Column ${i}`,
  rowTitle: (i) => `Row ${i}`,
  empty: 'Empty',
  positions: (n) => `${n} ${n !== 1 ? 'positions' : 'position'}`,
  busBar: '1 bus bar',
  delete: 'Delete'
};

export const SLD_COMPOSITE_TOOLBAR_LABELS: CompositeToolbarLabels = {
  fit: 'Fit to view (Shift+1)',
  export: 'Export',
  select: 'Select',
  import: 'Import diagram',
  drawLine: 'Draw line (double-click to finish)',
  delete: 'Delete selected (Del)',
  editLabel: 'Diagram name position',
  editLineName: 'Line name',
  undo: 'Undo (Ctrl+Z)',
  redo: 'Redo (Ctrl+Shift+Z)',
  colorMode: 'Color by voltage',
  labelMode: (mode) =>
    mode === 'all'
      ? 'Labels: all (click to hide names)'
      : mode === 'topology'
        ? 'Labels: bus bars & lines (click to hide all)'
        : 'Labels: hidden (click to show all)',
  legend: 'Asset legend'
};

/**
 * Asset-legend columns: the commissioning categories in picker order (minus the
 * "Untagged" clear option, which `commissioningCategory` counts as existing),
 * each with the same format the canvas draws, so the swatches act as a key.
 */
export const SLD_LEGEND_CATEGORIES: AssetLegendCategory[] = COMMISSIONING_CATEGORY_OPTIONS.filter((o) => o.value).map(
  (o) => ({ key: o.value, label: o.label, format: COMMISSIONING_FORMATS[o.value] })
);

/** Short row names for the asset legend (`POSITION_TYPE_LABELS` reads "Line position"). */
export const SLD_LEGEND_TYPE_LABELS: Record<string, string> = {
  line: 'Line',
  transformer: 'Transformer',
  central: 'Central',
  renewable: 'Renewable',
  reserve: 'Reserve',
  storage: 'Storage',
  demand: 'Demand',
  reactor: 'Reactor',
  machine: 'Machine',
  coupler: 'Coupler'
};

export const SLD_ASSET_LEGEND_LABELS: AssetLegendLabels = {
  heading: 'Assets',
  total: 'Total',
  count: 'Count',
  empty: 'No positions yet',
  uncategorised: 'Other',
  close: 'Close legend',
  unresolved: (n) => `${n} ${n !== 1 ? 'diagrams' : 'diagram'} not found — not counted`
};

/** Fallback text for an unresolved composite child. */
export const SLD_CHILD_NOT_FOUND = 'Diagram not found';
