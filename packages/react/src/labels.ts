import type { ExternalAssetKind, FilterScopeId } from '@sld-kit/core';

/**
 * Injectable presentation strings and token maps for the SLD components.
 *
 * The library ships English defaults; every visible string is overridable via
 * a component's `labels` prop so consumers can localize without forking. The
 * `positionTokens` map is the class-per-type contract from the (headless)
 * theming model — the library only emits the class names; the consumer's CSS
 * (`.sld-pos-*` classes setting the `--sld-pos` custom property) supplies the
 * actual colors.
 *
 * Note the React adapter treats `--sld-pos` as a **complete CSS color**
 * (`var(--sld-pos)`), not the HSL triplet the Svelte/Tailwind-v3 adapter
 * expects — see `packages/README.md`, "One intentional styling divergence".
 */

/** CSS class applied per position type. */
export type PositionTokens = Record<string, string>;

export const DEFAULT_POSITION_TOKENS: PositionTokens = {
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

/** Human-readable label per position type (used in tooltips + the type picker). */
export const DEFAULT_POSITION_TYPE_LABELS: Record<string, string> = {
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

export interface SldToolbarLabels {
  fit: string;
  zoomIn: string;
  zoomOut: string;
  export: string;
  editMode: string;
  exitEditMode: string;
  select: string;
  matrix: string;
  addBusBar: string;
  addPosition: string;
  addConnection: string;
  delete: string;
  undo: string;
  redo: string;
  escKey: string;
  /** Color-mode toggle (by type ↔ by voltage). */
  colorMode: string;
  /** Label-visibility cycle button; receives the active mode. */
  labelMode: (mode: 'all' | 'topology' | 'none') => string;
  hintBusBar: string;
  hintConnection: string;
  /** Receives the active position type's label. */
  hintPosition: (typeLabel: string) => string;
}

export const DEFAULT_TOOLBAR_LABELS: SldToolbarLabels = {
  fit: 'Zoom to fit (Shift+1)',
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
  hintConnection: 'Connection: click source then target (or the margin from a position for an external asset)',
  hintPosition: (typeLabel) => `Add position (${typeLabel}): click an empty slot`
};

export interface PositionTypeFlyoutLabels {
  title: string;
  /** Label per position type shown in the picker. */
  types: Record<string, string>;
}

export const DEFAULT_POSITION_TYPE_FLYOUT_LABELS: PositionTypeFlyoutLabels = {
  title: 'Position type',
  types: DEFAULT_POSITION_TYPE_LABELS
};

export interface MatrixCreatorLabels {
  heading: string;
}

export const DEFAULT_MATRIX_LABELS: MatrixCreatorLabels = {
  heading: 'New grid (rows × columns)'
};

export interface ExportFlyoutLabels {
  json: string;
  svg: string;
}

export const DEFAULT_EXPORT_LABELS: ExportFlyoutLabels = {
  json: 'Export JSON',
  svg: 'Export SVG'
};

export interface ExternalAssetPopoverLabels {
  heading: string;
  placeholder: string;
  cancel: string;
  confirm: string;
  kinds: Record<ExternalAssetKind, string>;
  /** Placeholder of the third winding's label input (three-winding transformers only). */
  branchPlaceholder?: string;
}

export const DEFAULT_EXTERNAL_ASSET_LABELS: ExternalAssetPopoverLabels = {
  heading: 'External asset',
  placeholder: 'Label (optional)',
  cancel: 'Cancel',
  confirm: 'Add',
  branchPlaceholder: 'Third winding label (optional)',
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

export interface LaneOverlayLabels {
  /** Tooltip for column `index1` (1-based). */
  columnTitle: (index1: number) => string;
  /** Tooltip for row `index1` (1-based). */
  rowTitle: (index1: number) => string;
  addColumn: string;
  addRow: string;
}

export const DEFAULT_LANE_OVERLAY_LABELS: LaneOverlayLabels = {
  columnTitle: (i) => `Column ${i}`,
  rowTitle: (i) => `Row ${i}`,
  addColumn: 'Add column',
  addRow: 'Add row'
};

export interface LaneActionChipLabels {
  columnTitle: (index1: number) => string;
  rowTitle: (index1: number) => string;
  empty: string;
  /** Pluralized position count, e.g. "3 positions" / "1 position". */
  positions: (count: number) => string;
  busBar: string;
  delete: string;
}

export const DEFAULT_LANE_ACTION_CHIP_LABELS: LaneActionChipLabels = {
  columnTitle: (i) => `Column ${i}`,
  rowTitle: (i) => `Row ${i}`,
  empty: 'Empty',
  positions: (n) => `${n} ${n !== 1 ? 'positions' : 'position'}`,
  busBar: '1 bus bar',
  delete: 'Delete'
};

export interface CompositeToolbarLabels {
  fit: string;
  export: string;
  select: string;
  import: string;
  /** Draw-line tool toggle. */
  drawLine: string;
  delete: string;
  /** Opens the selected diagram's name-placement dialog (enabled with a child selected). */
  editLabel: string;
  /**
   * Same button with a line or auto-link selected: opens the line's name dialog.
   * Optional so existing full label maps stay valid (English default).
   */
  editLineName?: string;
  undo: string;
  redo: string;
  /** Color-mode toggle (by type ↔ by voltage). */
  colorMode: string;
  /** Label-visibility cycle button; receives the active mode. */
  labelMode: (mode: 'all' | 'topology' | 'none') => string;
  /**
   * Asset-legend toggle. Optional: the button only shows when the editor passes
   * `onToggleLegend`, so apps without a legend can leave it out (English default).
   */
  legend?: string;
  /**
   * Tower-mode toggle. Optional, like the keys below: the button only shows
   * when the editor passes `onTowerMode` (English default).
   */
  tower?: string;
  /** Hint bar while placing towers, with no tower selected. */
  hintTower?: string;
  /** Hint bar while placing towers, with a tower selected; receives its name. */
  hintTowerAttach?: (towerName: string) => string;
  /** Key shown on the hint bar's close button. */
  escKey?: string;
}

export const DEFAULT_COMPOSITE_TOOLBAR_LABELS: Required<CompositeToolbarLabels> = {
  fit: 'Zoom to fit (Shift+1)',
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
  legend: 'Asset legend',
  tower: 'Towers',
  hintTower: 'Click a line to place a tower · click a tower to select it',
  hintTowerAttach: (name) => `Click a line to attach it to ${name} · drag the tower to re-route`,
  escKey: 'Esc'
};

/**
 * Strings for `CompositeSearch` / `SearchPanel` (find a child, fly to it).
 * Every key is overridable through the `labels` prop.
 */
export interface CompositeSearchLabels {
  /** The search button's title (and accessible name). */
  button: string;
  /** The input's placeholder. */
  placeholder: string;
  /** Shown under the input before anything is typed. */
  hint: string;
  /** Shown when nothing matches. */
  noResults: string;
  /** Marker on a hit that a filter currently hides. */
  hidden: string;
  /** Announced to screen readers as the results change. */
  results: (count: number) => string;
}

export const DEFAULT_COMPOSITE_SEARCH_LABELS: CompositeSearchLabels = {
  button: 'Search (/)',
  placeholder: 'Search by name or id…',
  hint: 'Type to find a diagram, then pick it to fly there.',
  noResults: 'No matches',
  hidden: 'Hidden by a filter: picking it shows it again',
  results: (n) => `${n} ${n === 1 ? 'result' : 'results'}`
};

/** Strings for `CompositeFilter` / `FilterPanel` (hide children by property). */
export interface CompositeFilterLabels {
  /** The filter button's title (and accessible name). */
  button: string;
  /** The panel's heading. */
  heading: string;
  /** How many children show, e.g. "Showing 42 of 99". */
  showing: (shown: number, total: number) => string;
  /** Clears every facet. */
  clearAll: string;
  /** Clears one facet. */
  clearFacet: string;
  /** The option for children with no value (`FACET_NONE`). */
  none: string;
  /** Shown when no facet has anything to choose between. */
  empty: string;
  /** The button badge's accessible text. */
  active: (count: number) => string;
  /** Each scope's heading, when the panel filters several kinds of entity (`scopes`). */
  scopes: Record<FilterScopeId, string>;
  /** Picks every value of a facet. */
  selectAll: string;
  /** Unpicks every value of a facet. */
  deselectAll: string;
  /** Picks the values a facet's search matches. */
  selectMatching: string;
  /** Unpicks the values a facet's search matches. */
  deselectMatching: string;
  /** A facet's search box placeholder, e.g. "Search 12 values…" (`count` values). */
  search: (count: number) => string;
  /** A facet's search box accessible name, e.g. "Search voltage". */
  searchFacet: (facet: string) => string;
  /** Shown when a facet's search matches nothing. */
  noMatch: string;
}

export const DEFAULT_COMPOSITE_FILTER_LABELS: CompositeFilterLabels = {
  button: 'Filter',
  heading: 'Show only',
  showing: (shown, total) => (shown === total ? `All ${total} shown` : `Showing ${shown} of ${total}`),
  clearAll: 'Clear all',
  clearFacet: 'Clear',
  none: '(none)',
  empty: 'Nothing to filter by yet.',
  active: (n) => `${n} ${n === 1 ? 'filter' : 'filters'} on`,
  scopes: {
    diagram: 'Diagrams',
    busbar: 'Bus bars',
    position: 'Positions',
    connection: 'Connections',
    line: 'Lines',
    tower: 'Towers'
  },
  selectAll: 'Select all',
  deselectAll: 'Deselect all',
  selectMatching: 'Select matching',
  deselectMatching: 'Deselect matching',
  search: (n) => `Search ${n} values…`,
  searchFacet: (facet) => `Search ${facet}`,
  noMatch: 'No value matches'
};

/** Overrides for {@link CompositeFilterLabels}: any of them, and any scope heading. */
export type CompositeFilterLabelOverrides = Partial<Omit<CompositeFilterLabels, 'scopes'>> & {
  scopes?: Partial<Record<FilterScopeId, string>>;
};

/** The default filter labels with `labels` over them (scope headings merged one by one). */
export function filterLabels(labels?: CompositeFilterLabelOverrides): CompositeFilterLabels {
  return {
    ...DEFAULT_COMPOSITE_FILTER_LABELS,
    ...labels,
    scopes: { ...DEFAULT_COMPOSITE_FILTER_LABELS.scopes, ...labels?.scopes }
  };
}

/** Strings for `AssetLegend` (the position-count card). */
export interface AssetLegendLabels {
  heading: string;
  /** Header of the totals row / column. */
  total: string;
  /** Header of the count column when there is no category axis. */
  count: string;
  /** Shown when there is nothing to count. */
  empty: string;
  /** Column label for positions the consumer's `category` callback left untagged. */
  uncategorised: string;
  close: string;
  /** Footnote for unresolved composite children, which are not counted. */
  unresolved: (count: number) => string;
}

export const DEFAULT_ASSET_LEGEND_LABELS: AssetLegendLabels = {
  heading: 'Assets',
  total: 'Total',
  count: 'Count',
  empty: 'No positions yet',
  uncategorised: 'Other',
  close: 'Close',
  unresolved: (n) => `${n} ${n !== 1 ? 'diagrams' : 'diagram'} not found — not counted`
};

/** Short per-type names for the legend rows (the type string is the fallback). */
export const DEFAULT_ASSET_LEGEND_TYPE_LABELS: Record<string, string> = {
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

/** Fallback text for a composite child whose diagram can't be resolved. */
export const DEFAULT_CHILD_NOT_FOUND = 'Diagram not found';
