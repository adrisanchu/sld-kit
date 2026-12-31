/**
 * Public API of `@sld-kit/core` — the headless, framework-agnostic engine
 * for single-line diagrams. Nothing in here (or below) imports a UI
 * framework; all styling is injected via `SldTheme`.
 */

// The JSON format (types, vocabularies, validators, rule codes, errors) is
// defined in `@sld-kit/schema` and re-exported whole, so app code imports
// everything from `@sld-kit/core`. Never define a format name here.
export * from '@sld-kit/schema';

export type { Cell, DocumentChange } from './types';
export { newId } from './ids';
export { SLD_LAYOUT, type SldLayoutConfig, type BusBarLabelAnchor } from './layout';
export {
  DEFAULT_THEME,
  positionColors,
  elementFormat,
  resolveFormat,
  touchesOpenPosition,
  SWITCH_OPEN_FORMAT,
  SWITCH_OPEN_CONNECTION_FORMAT,
  firstFormat,
  resolveTheme,
  type SldTheme,
  type PositionTypeColors,
  type ElementFormat,
  type ElementFormatResolver,
  type FormatContext
} from './theme';
export { getElementData } from './data';
export { tallyPositions, type PositionTally, type TallyOptions } from './tally';

export { SldElement } from './elements/Element';
export { BusBar, type BusBarOptions } from './elements/BusBar';
export { Position, effectiveState, type PositionOptions } from './elements/Position';
export { Connection, type ConnectionOptions } from './elements/Connection';
export { element, external, updateExternal } from './elements/endpoints';
export { externalBranch, connectionForExternalId } from './elements/branch';
export { elementFromJson } from './elements/factory';

export { SldDocument } from './SldDocument';
export { Grid, type MovePlan } from './Grid';
export { planPositionWiring, autoWire, type WiringPlan, type AutoWireOptions } from './wiring';
export {
  buildDocument,
  type BuildDocumentSpec,
  type BaySpec,
  type BayPositionSpec,
  type BusBarSpec,
  type FeederSpec,
  type FeederSpecBase,
  type FeederBranchSpec
} from './buildDocument';
export { nextPositionLabel, nextExternalLabel, POSITION_LABEL_PREFIX, EXTERNAL_LABEL_PREFIX } from './naming';
export {
  ImportPlan,
  planImport,
  type ImportStatus,
  type ImportInput,
  type ImportResult,
  type ImportContext,
  type PlannedDocument,
  type SaveOutcome
} from './batchImport';
export { zipFiles, unzipFiles, type ZipEntry, type ZipOptions } from './zip';
export { bundleComposite, type CompositeBundle } from './bundle';

export { type Point, type Rect, rectCenter, rectContains, arrowheadPath } from './layout/geometry';
export { connectionPath } from './layout/paths';
export { detectCrossings } from './layout/crossings';
export {
  LayoutEngine,
  filterDiagramLayout,
  type DiagramLayout,
  type ElementGeometry,
  type BusBarGeometry,
  type BusBarLabelResolver,
  type LayoutEngineOptions,
  type PositionGeometry,
  type ConnectionGeometry
} from './layout/LayoutEngine';

export { type Command, CommandStack, BatchCommand } from './commands/Command';
export {
  AddElementCommand,
  AddPositionCommand,
  DeleteElementsCommand,
  MoveElementCommand,
  UpdateElementCommand,
  RenameElementCommand,
  AddBusBarCommand,
  SnapshotCommand,
  AddLaneCommand,
  RemoveLaneCommand,
  laneRemovalBlocker,
  type LaneKind,
  type LaneRemovalBlocker
} from './commands/commands';

export { Serializer } from './serialization/Serializer';

export { SymbolRegistry, type SymbolDef, type SymbolShape } from './symbols/SymbolRegistry';
export { registerDefaultSymbols, createDefaultSymbolRegistry } from './symbols/defaults';

export { SvgBuilder, type SvgAttrs, type SvgAttrValue } from './export/SvgBuilder';
export { SvgExporter, type SvgExportOptions } from './export/SvgExporter';

// ── Composite ("diagram of diagrams") ────────────────────────────────────────
export { Transform2D } from './layout/Transform2D';
export { type DocumentResolver, MapResolver } from './composite/DocumentResolver';
export { DiagramInstance, type DiagramInstanceOptions, type LabelPlacement } from './composite/DiagramInstance';
export { CompositeLine, type LineName, type LinkEnds } from './composite/CompositeLine';
export { CompositeTower } from './composite/CompositeTower';
export {
  removeTowerCommand,
  addTowerOnLineCommand,
  attachLineToTowerCommand,
  detachLineFromTowerCommand,
  pinTowerCommand,
  nextTowerName,
  towerClickOnLine,
  type TowerClickBlock,
  type TowerClickResult,
  type TowerClickOptions
} from './composite/towers';
export { orthogonalizePolyline, routePolyline, isOrthogonalRouting } from './composite/routing';
export { chordFrame, lineChordFrame, relativeBends, type ChordFrame, type RelCoord } from './composite/lineFrame';
// Floating-connector box router (promoted from the react-box example).
export { Port, SIDE_VECTORS, sideAxis, sideFromAngle, rotateSide, facingSide, type BoxSide } from './composite/ports';
export {
  joinLegs,
  OrthogonalRouter,
  type OrthogonalRouterOptions,
  type RouteOptions,
  type RouteNode
} from './composite/OrthogonalRouter';
export { type TowerLayout, type TowerNameLayout } from './composite/towerLayout';
export { PortResolver, feederKey, type PortResolverOptions } from './composite/PortResolver';
export {
  segmentAngleDeg,
  simplify,
  arcMidpoint,
  pointAtFraction,
  roomyPointAtFraction,
  segmentMidpoints,
  segmentAt,
  readableAngle,
  VERTICAL_READING_TOLERANCE
} from './composite/polyline';
export {
  STUB_LENGTH,
  ALIGN_TOLERANCE,
  OBSTACLE_CLEARANCE,
  BEND_PENALTY,
  CURVE_RADIUS,
  MIN_JOG,
  BOX_SIZE,
  LINE_LABEL_FONT_SIZE,
  LINE_LABEL_LINE_HEIGHT,
  LINE_NAME_FONT_SIZE,
  LINE_NAME_OFFSET,
  LINE_NAME_ALONG_FRACTION,
  LINE_NAME_MAX_LINE_FRACTION,
  LINE_NAME_MIN_SCALE,
  DEMAND_LEAD_LENGTH,
  HANGING_ASSETS,
  HANGING_STAGGER_STEP,
  HANGING_STAGGER_ROWS,
  HANGING_TAIL_LENGTH,
  TEXT_GROWTH_MAX_SIZE,
  CABLE_DASH_ARRAY,
  TRANSFORMER_SYMBOL,
  TRANSFORMER3W_SYMBOL,
  DEMAND_SYMBOL,
  PARALLEL_LANE_SPACING,
  LEADER_STROKE_WIDTH,
  LEADER_OPACITY,
  LEADER_DOT_RADIUS,
  DETAIL_SPREAD_GAP,
  TOWER_CIRCLE_RADIUS,
  TOWER_BAR_OVERHANG,
  TOWER_BAR_MIN_TICK,
  TOWER_STROKE_WIDTH,
  TOWER_NAME_FONT_SIZE,
  TOWER_NAME_GAP
} from './composite/layout-constants';
export { CompositeDocument, type CompositeChange } from './composite/CompositeDocument';
export {
  CompositeLayoutEngine,
  DEFAULT_MAX_DETAIL_CHILDREN,
  BOX_CHILD_LAYOUT,
  labelFlipDeg,
  linkConnections,
  lineConnections,
  linkFormat,
  hangerFormat,
  linkNodeDots,
  lineFormat,
  resolveNameLabelLayout,
  PLACEHOLDER_FRAME,
  NAME_LABEL_PAD,
  NAME_LABEL_FONT_SIZE,
  type ChildLayout,
  type CompositeLayoutOptions,
  type CompositeLayoutRequest,
  type NameLabelLayout,
  type CompositeLink,
  type CompositeLineLayout,
  type LineHandles,
  type HangingTieLayout,
  type LineLabelLayout,
  type LineLabelResolver,
  placeLineLabel,
  placeLineName,
  lineNameLayout,
  lineLabelLayout,
  hangingLabelLayout,
  textGrowthCaps,
  readableTexts,
  readableTextSize,
  type TextGrowthCaps,
  type ReadableTexts,
  type HangingTieLabel,
  lineNameFitSize,
  fittedLineNameSize,
  readableLineNameSize,
  type LineNameLayout,
  type TextLeader,
  type LineGlyph,
  type ExternalConnectionTip,
  type CompositeLayout
} from './composite/CompositeLayoutEngine';
export { type TextSlot } from './composite/labelCollisions';
export { CompositeSerializer } from './composite/CompositeSerializer';
export { CompositeSvgExporter, type CompositeSvgExportOptions } from './composite/CompositeSvgExporter';
export {
  BOX_SECTION_GAP,
  layoutSectionBoxes,
  sectionWorldCorners,
  type BoxSection,
  type BoxSectionSplit,
  type BoxSectionsResolver,
  type SectionBox,
  type SectionTie
} from './composite/sections';
export { tallyComposite, type CompositeTally } from './composite/tally';
export { tidyCommand, TIDY_BOX_GAP, type TidyOptions } from './composite/tidy';
export { childrenInRect, removeChildrenCommand, type ChildrenInRectOptions } from './composite/select';
export {
  searchChildren,
  matchRange,
  normalizeSearchText,
  defaultSearchFields,
  type SearchHit,
  type SearchChildrenOptions
} from './composite/search';
export {
  filterLayout,
  facetOptions,
  dataFacets,
  visibleChildIds,
  passingItems,
  passesFacets,
  facetsHiding,
  isFilterActive,
  activeFilterCount,
  toggleFacetValue,
  pickFacetValues,
  clearFacets,
  keepKnownFacets,
  DEFAULT_COMPOSITE_FACETS,
  FACET_NONE,
  type CompositeFacet,
  type Facet,
  type FilterSelection,
  type FacetOption,
  type FacetOptions,
  type DataFacetsOptions
} from './composite/filter';
export {
  FILTER_SCOPES,
  DEFAULT_POSITION_FACETS,
  DEFAULT_LINE_FACETS,
  discoverFilterScopes,
  scopeFacetList,
  scopedFacetOptions,
  filterVisibility,
  applyFilter,
  isFilterHiding,
  type FilterScopeId,
  type FilterScopes,
  type ElementItem,
  type DiscoverFilterScopesOptions,
  type ScopeFacetOptions,
  type FilterVisibility
} from './composite/scopedFilter';
export {
  childrenInView,
  declutterTexts,
  DEFAULT_DECLUTTER,
  type DeclutterThresholds,
  type DeclutteredTexts,
  openableInView,
  DEFAULT_OPEN_IN_VIEW
} from './composite/declutter';
export {
  removeOverlaps,
  findOverlaps,
  resolveDrop,
  projectLocations,
  arrangeByAnchors,
  type OverlapItem,
  type OverlapPair,
  type FindOverlapsOptions,
  type ResolveDropOptions,
  type RemoveOverlapsOptions,
  type ArrangeItem,
  type ArrangeOptions
} from './composite/arrange';
export { arrangeByLinks, type ArrangeByLinksOptions, type ItemLink, type LinkedItem } from './composite/arrangeLinks';
export {
  AddChildCommand,
  RemoveChildCommand,
  TransformChildCommand,
  SetChildLabelCommand,
  AddLineCommand,
  RemoveLineCommand,
  UpdateLineCommand,
  UpdateLineKindCommand,
  SetLineDataCommand,
  SetLineNameCommand,
  SetBoxModeCommand,
  SetPortDirectionCommand,
  SetChildrenLockedCommand,
  ChildDocumentCommand,
  SetAutoFacingCommand,
  SetDefaultRoutingCommand,
  AddTowerCommand,
  RemoveTowerCommand,
  MoveTowersCommand,
  UpdateTowerCommand
} from './composite/commands';
