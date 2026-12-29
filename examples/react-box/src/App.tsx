import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AddChildCommand,
  CommandStack,
  CompositeDocument,
  CompositeLayoutEngine,
  DiagramInstance,
  LayoutEngine,
  BatchCommand,
  AddLineCommand,
  CompositeLine,
  RemoveLineCommand,
  UpdateTowerCommand,
  detachLineFromTowerCommand,
  pinTowerCommand,
  removeTowerCommand,
  Serializer,
  SnapshotCommand,
  ChildDocumentCommand,
  Position,
  UpdateElementCommand,
  effectiveState,
  SWITCH_OPEN_CONNECTION_FORMAT,
  SLD_LAYOUT,
  SetAutoFacingCommand,
  SetBoxModeCommand,
  SetDefaultRoutingCommand,
  SetLineDataCommand,
  SetLineNameCommand,
  DEFAULT_LINE_NAME_PLACEMENT,
  SetPortDirectionCommand,
  SetChildrenLockedCommand,
  tidyCommand,
  findOverlaps,
  removeChildrenCommand,
  resolveDrop,
  applyFilter,
  filterVisibility,
  isFilterHiding,
  scopeFacetList,
  facetsHiding,
  clearFacets,
  keepKnownFacets,
  UpdateLineKindCommand,
  TransformChildCommand,
  newId,
  tallyPositions,
  DEFAULT_MAX_DETAIL_CHILDREN,
  bundleComposite,
  zipFiles,
  type BoxSection,
  type ChildLayout,
  type Command,
  type ElementFormat,
  type SldElement,
  type SldDocument,
  type CompositeLineKind,
  type CompositeTowerJson,
  type TowerAxis,
  type LineName,
  type CompositeLineLayout,
  type ExternalDirection,
  type OverlapItem,
  type Point,
  type Rect,
  type SearchHit,
  openableInView,
  childrenInView,
  DEFAULT_OPEN_IN_VIEW,
  type FilterSelection,
  towerClickOnLine
} from '@sld-kit/core';
import {
  AssetLegend,
  ChildDiagramView,
  CompositeCanvas,
  DEFAULT_COMPOSITE_TOOLBAR_LABELS,
  ExportFlyout,
  LocateBeacon,
  downloadBlob,
  downloadText,
  resolveViewStyle,
  slugify,
  useCommandStack,
  useSldDocument,
  type ChildDecorView,
  type ColorMode,
  type CompositeCanvasHandle,
  type ViewBox,
  type LabelMode
} from '@sld-kit/react';
import {
  ArrowLeft,
  Boxes,
  Download,
  X,
  Layers,
  Lock,
  LockOpen,
  Magnet,
  Maximize,
  Moon,
  Radius,
  Sigma,
  SquarePen,
  Sun,
  Tag,
  Trash2,
  WandSparkles,
  Zap
} from 'lucide-react';
import {
  BoxToolbar,
  Divider,
  MODE_LADDER,
  ToolButton,
  TrayChip,
  TrayDivider,
  type EditTool,
  type Mode
} from './editor/BoxToolbar';
import { HintBar, type Hint } from './editor/HintBar';
import { buildBoxComposite, ratingLabels, voltageClass } from './fixture';
import { barBusIdLabel, boxSplit, openFeeders, sectionLabel } from './topology';
import { BayPicker } from './editor/BayPicker';
import { LinePopover } from './editor/LinePopover';
import { LinkPopover } from './editor/LinkPopover';
import { TowerPopover } from './editor/TowerPopover';
import { useTowerDrag } from './editor/useTowerDrag';
import { TargetPin } from './editor/TargetPin';
import { useBendDrag } from './editor/useBendDrag';
import type { AnchorFn } from './editor/Floating';
import type { LineRatingData } from './fixture';
import { SubstationDialog, type SubstationEditTarget } from './editor/SubstationDialog';
import { ImportDialog } from './editor/ImportDialog';
import { PsseDialog } from './editor/PsseDialog';
import { boltDecor } from './editor/BoltDecor';
import { dropDecor, mergeDecor, type DropPreview } from './editor/DropDecor';
import { SearchPopover } from './editor/SearchPopover';
import { FilterPopover } from './editor/FilterPopover';
import { scopesMemo } from './tags';
import { TidyPrompt } from './editor/TidyPrompt';
import { useThemeMode } from './theme';
import { NO_SELECTION, addAll, keepOnly, selectOnly, toggleIn, type ChildSelection } from './editor/selection';
import { appendCommand, appendOrigin, boxSizes } from './importBatch';
import {
  barFor,
  boxAt,
  dedupe,
  draftCommand,
  draftProblem,
  freeTerminals,
  freeTips,
  sameVertex,
  type DraftVertex
} from './editor/terminals';

/**
 * The kinds a drawn line can have. No `demand`: a consumer is a feeder hanging
 * off its substation's bay (drawn by the layout in box view), not a line
 * between boxes.
 */
const LINE_KINDS: { kind: CompositeLineKind; label: string; title?: string }[] = [
  { kind: 'line', label: 'Overhead' },
  { kind: 'cable', label: 'Cable' },
  { kind: 'transformer', label: 'Transformer' },
  { kind: 'transformer3w', label: '3-winding', title: 'Three-winding transformer' }
];

/**
 * The bus id(s) a box shows under its name, derived from the child's topology:
 * each bar carries its own id, and bars joined through closed switches (e.g. a
 * double bus with the coupler closed) share one box — `39770 / 39771`. A split
 * child labels each section box with its own ids.
 */
function busLabel(child: ChildLayout, section?: BoxSection): string | null {
  return sectionLabel(child.instance.resolved, section);
}

/**
 * The SVG export's colour scheme: light, whatever the page shows. Drops the
 * `dark` class for the snapshot and hands back how to restore it.
 */
function lightScheme(): (() => void) | undefined {
  const root = document.documentElement;
  if (!root.classList.contains('dark')) return undefined;
  root.classList.remove('dark');
  return () => root.classList.add('dark');
}

const LOCKED_OVERLAP_HINT = 'Locked drawings overlap — unlock one, or Tidy with locked elements';

/**
 * - `operate`: interact with the network — click a substation to open it (box
 *   view: expands in place; detail view: flies in), then click its switches.
 * - `move`: arrange — drag substations, select/delete lines, pin feeder sides.
 * - `draw`: add lines.
 */
/** What a click on the canvas does: the mode, or Edit's tool (Edit's Select acts as Move). */
type Tool = 'operate' | 'move' | 'draw' | 'tower';
/**
 * The user's role: which prefix of the mode ladder they get (#156). No sign-in
 * here, so everyone is an editor; a role would hide the modes above it.
 */
type Role = 'operator' | 'mover' | 'editor';
const ROLE = 'editor' as Role;
const ROLE_MODES: Record<Role, readonly Mode[]> = {
  operator: MODE_LADDER.slice(0, 1),
  mover: MODE_LADDER.slice(0, 2),
  editor: MODE_LADDER
};
const SHORTCUTS: Record<string, [Mode, EditTool]> = {
  o: ['operate', 'select'],
  v: ['move', 'select'],
  e: ['edit', 'select'],
  l: ['edit', 'draw'],
  t: ['edit', 'tower']
};
const toolOf = (mode: Mode, editTool: EditTool): Tool =>
  mode === 'edit' ? (editTool === 'select' ? 'move' : editTool) : mode;
/** The bay picker opened by a drawn end landing on a box body. */
type Picker = { point: Point; instanceId: string; sectionKey: string | null };

/**
 * The canvas's selection / hover frame, styled as a "target lock" in `app.css`
 * (`.sld-selection`): pushed out from the box with rounded corners, the wash on
 * the box itself, and brackets that grow when the box locks (selected).
 */
const VIEW_STYLE = resolveViewStyle({
  composite: { selection: { padding: 8, radius: 6, bodyRadius: 4, cornerArm: 22, hoverCornerArm: 14 } }
});

/**
 * The lock shortcut as shown in tooltips and hints: ⌥L / Alt+L ("L for lock";
 * plain and Shift+L are Draw). ⌘/Ctrl+Shift+L works too where the browser lets
 * it through — password managers often claim it.
 */
/** The export menu: the whole grid as a .zip (Import reads it back), or a snapshot of the view. */
const EXPORT_LABELS = { json: 'Grid (.zip)', svg: 'This view (.svg)' };
const LOCK_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌥L' : 'Alt+L';

/** Placement grid for a new substation (composite units). */
const PLACE_SNAP = 20;
const snap = (v: number) => Math.round(v / PLACE_SNAP) * PLACE_SNAP;

/**
 * Zoomed out, line texts (ratings, line names, demand / generator labels) grow
 * to at least 11 px on screen, each only as far as it can without touching its
 * neighbours.
 */
const TEXT_SCREEN_SIZE = { minPx: 11 };

const NO_IDS: readonly string[] = [];

/** The view grown by half its size on every side: where opened drawings may push their neighbours. */
const aroundView = (v: Rect): Rect => ({
  x: v.x - v.width / 2,
  y: v.y - v.height / 2,
  width: v.width * 2,
  height: v.height * 2
});

/** Colour by position type: drawn positions take their type token (boxes and bars stay voltage-coded). */
const BY_TYPE = () => null;
const NEXT_LABEL_MODE: Record<LabelMode, LabelMode> = { all: 'topology', topology: 'none', none: 'all' };
const LABEL_MODE_TITLE: Record<LabelMode, string> = {
  all: 'Labels: all (click to hide position names)',
  topology: 'Labels: bars and feeders only (click to hide all)',
  none: 'Labels: hidden (click to show all)'
};

/**
 * Box view: the clearance a dropped box keeps from the others (#74). Two router
 * clearances, so a line still fits between neighbours.
 */
const DROP_GAP = 24;
const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export default function App() {
  // Both are replaced when an imported composite is opened (a fresh history).
  const [composite, setComposite] = useState<CompositeDocument>(buildBoxComposite);
  const [stack, setStack] = useState(() => new CommandStack<CompositeDocument>());

  // The document mutates in place, so a version counter — not its identity — is
  // what tells React to re-derive (the hook is generic over CompositeDocument).
  const version = useSldDocument(composite);
  const { canUndo, canRedo } = useCommandStack(stack);

  // The core engine's box mode resolves line endpoints to the active view's
  // frame (box perimeter vs SLD tip) and routes the bends via floating
  // connectors, so box↔detail never strands or bends a line into a box. The
  // `lineLabels` resolver formats each line's ratings (folded into `line.data`
  // by the fixture) — placed by the core layout, so screen and export agree.
  // The detail-view child engine labels each bar with its bus id, placed left of
  // the bar so a long label never runs into a bay's stem. `boxSections` splits a
  // substation into one box per bus section (e.g. a double bus with its coupler
  // open), computed from live switch states in `topology.ts`.
  const engine = useMemo(
    () =>
      new CompositeLayoutEngine(
        new LayoutEngine({ ...SLD_LAYOUT, busBarLabelAnchor: 'center-left' }, { busBarLabel: barBusIdLabel }),
        undefined,
        undefined,
        // Line names at 16, the size of the rating labels beside them. Detail
        // view spreads the drawings apart so they never overlap, while the
        // stored positions stay the compact box-view ones. `freeze`: between
        // Tidies the layout only changes where the composite did — a drag moves
        // (and re-routes) only what's dragged, so big grids stay fast and calm.
        {
          lineLabels: ratingLabels,
          boxSections: boxSplit,
          lineNameFontSize: 16,
          detailSpread: {},
          freeze: true
        }
      ),
    // A fresh engine per opened composite, so no cached layout outlives it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [composite]
  );
  // The mode (operate → move → edit) and Edit's tool. Starts in Move: a
  // restrictive role may not reach Edit, and Move changes nothing by a click.
  const modes = ROLE_MODES[ROLE];
  const [mode, setMode] = useState<Mode>('move');
  const [editTool, setEditTool] = useState<EditTool>('select');
  const tool = toolOf(mode, editTool);
  // Only Edit changes assets: lines, towers, substations (#156).
  const editing = mode === 'edit';
  // Operate: the substation the user opened (box view: expanded in place;
  // detail view: flown into). Its positions are live — a click toggles them.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const operating = tool === 'operate';
  // In box view an opened substation is expanded in place by the core layout
  // (its detail drawing, centred on its box); everything else stays a box.
  // Box view only (the engine ignores it in detail view).
  const expanded = operating && focusedId ? [focusedId] : [];
  const expandedKey = expanded.join();

  // Detail view: the substations last dragged, which the spread must not push —
  // their neighbours make room instead, during the drag and after the drop (so
  // they stay where they were dropped). View state, like a selection.
  const [dragFixed, setDragFixed] = useState<readonly string[]>(NO_IDS);
  // Bumped by a Tidy: the engine forgot its frozen layout, even when no
  // position changed (so `version` didn't move), and must lay out again.
  const [tidyTick, setTidyTick] = useState(0);

  // Box view of every substation: what search, the filter (its options and
  // counts), drops and imports read, whichever view is shown. `version` is the
  // load-bearing dep: `composite` mutates in place.
  // Nothing is opened in it, so counting what's in view uses plain boxes.
  const fullLayout = useMemo(
    () => engine.layout(composite, { boxMode: true, fixed: dragFixed }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, composite, version, dragFixed, tidyTick]
  );

  // ── Layer filter: view state, never saved ─────────────────────────────────
  // The canvas (and ⌘A, the marquee, Fit, the export) gets `layout`: only the
  // substations the filter shows, hidden ones keeping their spots (no
  // re-layout). Search, drops and imports keep the full layout: search still
  // finds hidden substations, a drop never lands on one, an import goes right
  // of everything.
  // The facets come from the data, per kind of entity (`scopesFor` in
  // `tags.ts`): substations by voltage and their `meta.data`, positions by
  // type, state and data, lines by kind and data, bus bars, feeders and towers
  // by data; looked at again only when some data changes. A pick in a facet
  // that's gone (nothing has that property any more) is dropped, so it never
  // filters or counts.
  // A substation facet hides substations; any other hides its entities in
  // place (a position, with its feeder and the lines on it), never the
  // substation they're in (core `filterVisibility` + `applyFilter`).
  const [discoverScopes] = useState(scopesMemo);
  const scopes = useMemo(() => discoverScopes(fullLayout), [discoverScopes, fullLayout]);
  const [picks, setFilter] = useState<FilterSelection>({});
  const filter = useMemo(() => keepKnownFacets(picks, scopeFacetList(scopes)), [picks, scopes]);
  const [filterOpen, setFilterOpen] = useState(false);
  const hiding = useMemo(() => filterVisibility(fullLayout, scopes, filter), [fullLayout, scopes, filter]);
  const visibleIds = hiding.children;
  // Detail view only for a small set (core's `maxDetailChildren`): with more
  // substations shown, the canvas stays in box view and the toggle says why.
  // It lays out only the shown substations, so a filtered subset is quick.
  const shownCount = visibleIds?.size ?? fullLayout.children.length;
  const detailAllowed = shownCount <= DEFAULT_MAX_DETAIL_CHILDREN;
  const wantsDetail = !composite.meta.boxMode;
  const detailLayout = useMemo(
    () =>
      wantsDetail && detailAllowed
        ? applyFilter(engine.layout(composite, { boxMode: false, visible: visibleIds, fixed: dragFixed }), hiding)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, composite, version, wantsDetail, detailAllowed, hiding, dragFixed, tidyTick]
  );
  const shownBoxes = useMemo(() => applyFilter(fullLayout, hiding), [fullLayout, hiding]);

  // ── Opening the substations in view (box view of more than 100) ───────────
  // Detail view is for a small set, so a big grid stays in box view. Zoomed in
  // until few substations are in view (core `openableInView`: 25), the
  // box/detail button offers to open those into their drawings, pushing their
  // neighbours apart; they stay open while you navigate, until you close them.
  // Nothing opens on its own: box view stays boxes at every zoom unless asked.
  // Only substations around the view where they opened may move (`within`).
  const [settledView, setSettledView] = useState<Rect | null>(null);
  const settleView = useCallback((vb: ViewBox) => setSettledView({ x: vb.x, y: vb.y, width: vb.w, height: vb.h }), []);
  const [opened, setOpened] = useState<{ ids: string[]; within: Rect | null }>({ ids: [], within: null });
  const openable = useMemo(
    () => (!detailAllowed && settledView ? openableInView(shownBoxes, settledView) : []),
    [detailAllowed, shownBoxes, settledView]
  );
  const inViewCount = useMemo(
    () => (settledView ? childrenInView(shownBoxes, settledView) : shownBoxes.children.length),
    [shownBoxes, settledView]
  );
  // With 100 or fewer shown, the button is the plain box/detail toggle again.
  useEffect(() => {
    if (detailAllowed) setOpened((o) => (o.ids.length ? { ids: [], within: null } : o));
  }, [detailAllowed]);
  // Opened ones, and the substation opened in Operate.
  const openIds = useMemo(() => [...new Set([...opened.ids, ...expanded])], [opened, expandedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const openLayout = useMemo(
    () =>
      !detailLayout && openIds.length
        ? applyFilter(
            engine.layout(composite, {
              boxMode: true,
              expanded: openIds,
              // Where the drawings opened (or, for Operate alone, the view now).
              spreadExpanded: { within: opened.within ?? (settledView ? aroundView(settledView) : undefined) },
              fixed: dragFixed
            }),
            hiding
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, composite, version, detailLayout, openIds, opened, dragFixed, tidyTick, hiding]
  );
  const layout = detailLayout ?? openLayout ?? shownBoxes;
  // Substations hidden by the filter (Tidy would move unseen ones).
  const hidingChildren = visibleIds !== null;
  const hiddenIds = useMemo(
    () =>
      visibleIds ? new Set(fullLayout.children.map((c) => c.instance.id).filter((id) => !visibleIds.has(id))) : null,
    [fullLayout, visibleIds]
  );

  const canvasRef = useRef<CompositeCanvasHandle>(null);

  const [lineKind, setLineKind] = useState<CompositeLineKind>('line');
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  // The export menu closes on a click anywhere else, or Esc.
  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!exportRef.current?.contains(e.target as Node)) setExportOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExportOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [exportOpen]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  // A selected auto-link (Move): its shared connection id and where it was
  // clicked (world), which tethers its popover. Auto-links aren't stored, so
  // the only thing to do with one is promote it to a line.
  const [selectedLink, setSelectedLink] = useState<{ id: string; at: Point } | null>(null);
  // The selected tower (Move or Towers): its popover sits on it.
  const [selectedTowerId, setSelectedTowerId] = useState<string | null>(null);
  // Its popover opens on a click, never after a drag. In Towers, closing it
  // keeps the tower selected, to go on attaching lines.
  const [towerPopoverOpen, setTowerPopoverOpen] = useState(false);
  // Several substations can be selected (Shift / ⌘ click, Shift+drag a
  // marquee, ⌘A); the primary is the last one clicked.
  const [selection, setSelection] = useState<ChildSelection>(NO_SELECTION);
  const selectedChildId = selection.primary;
  const selectedCount = selection.ids.size;
  const setSelectedChildId = useCallback((id: string | null) => setSelection(selectOnly(id)), []);
  // Drop what no longer exists (an undone add, a deleted box) or is hidden by the filter.
  useEffect(() => {
    setSelection((s) => keepOnly(s, (id) => !!composite.getChild(id) && (!visibleIds || visibleIds.has(id))));
    setSelectedTowerId((id) => (id && composite.getTower(id) ? id : null));
  }, [composite, version, visibleIds]);
  // One thing selected at a time: picking a box, a line or a link lets go of the tower.
  useEffect(() => {
    if (selectedCount || selectedLineId || selectedLink) setSelectedTowerId(null);
  }, [selectedCount, selectedLineId, selectedLink]);
  const [draft, setDraft] = useState<DraftVertex[]>([]);
  const [picker, setPicker] = useState<Picker | null>(null);
  // Transient draw feedback (e.g. "that feeder already has a line").
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 2500);
    return () => clearTimeout(t);
  }, [hint]);
  // A neutral confirmation (e.g. "Layout tidied"), shown in any tool.
  const [notice, setNotice] = useState<string | null>(null);
  // Operate's "click a substation" hint goes once one has been opened.
  const [operateIntroSeen, setOperateIntroSeen] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);
  // Search (⌘K): the popover, and the beacon marking where a pick flew to.
  const [searchOpen, setSearchOpen] = useState(false);
  const [beacon, setBeacon] = useState<{ key: number; bounds: Rect } | null>(null);
  const beaconTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(beaconTimer.current ?? undefined), []);
  // Last pointer-down position (viewport px), to anchor popovers.
  const lastPointer = useRef({ x: 0, y: 0 });
  const mainRef = useRef<HTMLElement>(null);
  const canvasWrapRef = useRef<HTMLDivElement>(null);

  // The substation editor (create mode here; edit mode arrives with phase 3),
  // then placement: the finished substation follows the pointer as a ghost
  // until a click drops it. Nothing touches the composite until that click.
  const [editor, setEditor] = useState<SubstationEditTarget | null>(null);
  const [placing, setPlacing] = useState<SldDocument | null>(null);
  const [ghostAt, setGhostAt] = useState<Point | null>(null);
  const [lastKv, setLastKv] = useState(220);
  // Where the selected line's editor popover sits (container px); null = closed.
  // The selected line's editor popover, tethered to the clicked point (world); null = closed.
  const [lineEditAt, setLineEditAt] = useState<Point | null>(null);
  const lastChildDown = useRef<{ id: string; t: number } | null>(null);
  // `openEdit` is declared further down; the drag handler reaches it through a ref.
  const openEditRef = useRef<(id: string) => void>(() => {});
  // Likewise `openCreate`, for the `N` shortcut.
  const openCreateRef = useRef<() => void>(() => {});
  // The click trailing a placing pointer-down must not reach the canvas (Draw
  // would read it as a line point).
  const swallowClick = useRef(false);
  const { dark, toggle: toggleDark } = useThemeMode();
  // View settings, not saved in the document (like the Svelte editor's): what
  // positions are coloured by, which labels show, and the position tally.
  const [colorMode, setColorMode] = useState<ColorMode>('by-voltage');
  const [labelMode, setLabelMode] = useState<LabelMode>('all');
  const [legendOpen, setLegendOpen] = useState(false);
  // The bulk-import dialog; `fitPending` frames the canvas once an import lands.
  const [importing, setImporting] = useState(false);
  const [openingCase, setOpeningCase] = useState(false);
  const [fitPending, setFitPending] = useState(false);
  // Tidy asks first when some substations are locked.
  const [tidyAsk, setTidyAsk] = useState(false);
  const lockedCount = composite.allChildren().filter((c) => c.locked).length;
  /** Re-run the layout algorithms on everything: one undoable step for what moves. */
  const runTidy = (includeLocked: boolean) => {
    setTidyAsk(false);
    const cmd = tidyCommand(composite, engine, { includeLocked });
    if (cmd) run(cmd);
    setTidyTick((t) => t + 1);
    setNotice(cmd ? 'Layout tidied · undo to go back' : 'Layout tidied');
  };
  const tidy = () => (lockedCount > 0 ? setTidyAsk(true) : runTidy(false));

  // Box drag: transient setChildTransform during the gesture, one undoable
  // step committed on pointer-up (mirrors the Svelte editor). Every selected,
  // unlocked box moves together. Each member's `base` is where it moves from:
  // the stored spot plus the detail spread's offset, i.e. where the drawing is
  // shown — so it doesn't jump.
  const dragRef = useRef<{
    startPtr: Point;
    members: { id: string; before: { x: number; y: number; angleDeg: number }; base: Point }[];
    /** Selected but locked: they stay put (and say so once the drag starts). */
    lockedOthers: string[];
    moved: boolean;
    /** A plain press on a box of a multi-selection: released without moving, select just it. */
    collapseTo: string | null;
    /**
     * Box view: every box's rect when the drag started, so each move can ask
     * where the drop would land (core `resolveDrop`) without waiting for a
     * re-layout. `null` in detail view, which the detail spread keeps apart.
     */
    items: OverlapItem[] | null;
    /** The nudge the drop gets on release (zero when it lands clear). */
    offset: Point;
  } | null>(null);
  // What the current drag's drop will do (box view; null when it lands clear).
  const [dropPreview, setDropPreview] = useState<DropPreview | null>(null);

  // The view shown: detail only when asked for and allowed (see `detailAllowed`).
  const boxMode = layout.boxMode ?? true;
  const autoFacing = !!composite.meta.autoFacing;
  const curved = composite.meta.defaultRouting === 'curved';
  const run = useCallback((cmd: Command<CompositeDocument>) => stack.execute(cmd, composite), [stack, composite]);

  // A selected line's bends (Move): drag, add from a segment, double-click to delete.
  const bends = useBendDrag({
    composite,
    layout,
    canvasRef,
    run,
    onLine: useCallback(
      (id: string) => {
        setSelectedLineId(id);
        setSelectedLink(null);
        setSelectedChildId(null);
      },
      [setSelectedChildId]
    )
  });

  // The filter hid what you were working on: let go of it (a line's editor, an
  // opened substation, a bay picker).
  useEffect(() => {
    if (!isFilterHiding(hiding)) return;
    if (selectedLineId && !layout.lines.some((l) => l.line.id === selectedLineId)) {
      setSelectedLineId(null);
      setLineEditAt(null);
    }
    if (selectedTowerId && hiding.towers?.has(selectedTowerId)) setSelectedTowerId(null);
    if (focusedId && visibleIds && !visibleIds.has(focusedId)) setFocusedId(null);
    if (picker && visibleIds && !visibleIds.has(picker.instanceId)) setPicker(null);
  }, [hiding, visibleIds, layout, selectedLineId, selectedTowerId, focusedId, picker]);
  // The selected auto-link went away (promoted, filtered out, a feeder renamed, undo…).
  useEffect(() => {
    if (selectedLink && !layout.links.some((l) => l.connectionId === selectedLink.id)) setSelectedLink(null);
  }, [layout, selectedLink]);

  const childColorClass = useCallback((c: ChildLayout) => voltageClass(c.instance.resolved?.meta.voltageKv), []);

  // Positions by type across the substations on the canvas (what the filter
  // shows), boxed or drawn: core `tallyPositions` over their drawings.
  const tally = useMemo(
    () =>
      legendOpen
        ? tallyPositions(layout.children.flatMap((c) => (c.instance.resolved ? [c.instance.resolved] : [])))
        : null,
    [legendOpen, layout]
  );

  // De-energised feeder connections (their bay is open, or cut off from every
  // bar), by object identity — element ids can repeat across children.
  // Kept stable while nothing open changes: a new set means a new
  // `formatResolver`, which re-renders every substation (they're memoised on
  // their props) — on every drag frame of a large grid, if rebuilt each time.
  // A substation's open feeders are recomputed only when its drawing changes:
  // the core layout shares an unchanged child's drawing (same object) until
  // its document changes.
  const openByDrawing = useMemo(() => new WeakMap<object, { seq: number; ids: Set<string> }>(), []);
  const drawingSeq = useRef(0);
  const openSetRef = useRef<{ key: string; set: Set<SldElement> } | null>(null);
  const openConnections = useMemo(() => {
    const out = new Set<SldElement>();
    const parts: string[] = [];
    for (const c of layout.children) {
      const doc = c.instance.resolved;
      if (!doc || !c.layout) continue;
      let hit = openByDrawing.get(c.layout);
      if (!hit) {
        hit = { seq: ++drawingSeq.current, ids: openFeeders(doc) };
        openByDrawing.set(c.layout, hit);
      }
      for (const id of hit.ids) {
        const el = doc.getElement(id);
        if (!el) continue;
        out.add(el);
        parts.push(`${c.instance.id}/${id}#${hit.seq}`);
      }
    }
    const key = parts.join('|');
    if (openSetRef.current?.key === key) return openSetRef.current.set;
    openSetRef.current = { key, set: out };
    return out;
  }, [layout, openByDrawing]);
  // Core already greys + dashes every connection that *directly* touches an open
  // position. This resolver only extends that look to feeders the topology cuts
  // off further away (same format, so both read alike). Core applies it to the
  // child's own connection (detail view) and to every composite line anchored to
  // it (both views); the export gets the same function as its theme resolver.
  const formatResolver = useCallback(
    (el: SldElement): ElementFormat | undefined =>
      openConnections.has(el) ? SWITCH_OPEN_CONNECTION_FORMAT : undefined,
    [openConnections]
  );
  // A line takes its first anchored substation's voltage colour (looked up by
  // id: the canvas asks for every line on every render).
  const childById = useMemo(() => new Map(layout.children.map((c) => [c.instance.id, c])), [layout]);
  const lineColorClass = useCallback(
    (ln: CompositeLineLayout) => {
      const a = ln.line.vertices.find((v) => v.kind === 'anchor');
      if (a?.kind !== 'anchor') return null;
      const child = childById.get(a.instanceId);
      return child ? voltageClass(child.instance.resolved?.meta.voltageKv) : null;
    },
    [childById]
  );

  /** Switch mode (and Edit's tool): drops whatever the previous tool had in progress. */
  const choose = useCallback((m: Mode, et: EditTool = 'select') => {
    const t = toolOf(m, et);
    setMode(m);
    setEditTool(et);
    setDraft([]);
    setPicker(null);
    setPlacing(null);
    setGhostAt(null);
    setSelectedTowerId(null);
    if (t !== 'operate') setFocusedId(null); // leaving operate closes the open substation
    if (t !== 'move') {
      setSelectedLineId(null);
      setSelectedLink(null);
      setSelection(NO_SELECTION);
    }
  }, []);

  // ── Draw: lines join bays (feeder terminals), one line per terminal ───────
  // Only free terminals are snap targets. Ending on a box body opens the bay
  // picker (a free feeder, or a new bay grown on commit). An anchored end after
  // the start finishes the line; clicks in between add bends. Both ends must
  // land on a feeder or a substation (no free leads).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const snapTargets = useMemo(() => freeTips(layout, composite), [layout, composite, version]);

  /** Commit a draft as ONE undoable step (new bays + the line), or explain why not. */
  const commit = useCallback(
    (vertices: DraftVertex[]) => {
      const d = dedupe(vertices);
      if (d.length < 2) return setDraft([]);
      const problem = draftProblem(composite, d);
      if (problem) {
        setHint(problem);
        setDraft(d.slice(0, -1)); // drop the offending end, keep drawing
        return;
      }
      // Store the raw clicked path; the composite's `defaultRouting: 'orthogonal'`
      // makes the core layout render it axis-aligned — as the draft preview shows.
      const resolve = (doc: CompositeDocument) =>
        engine.layout(
          doc,
          detailLayout ? { boxMode: false, visible: visibleIds, fixed: dragFixed } : { boxMode: true, fixed: dragFixed }
        );
      const add = draftCommand(d, lineKind, newId(), (id, cmd) => new ChildDocumentCommand(id, cmd), resolve);
      // A riding tower the line passes is pinned where it's drawn, so the line goes through it.
      const pins = d.flatMap((v) => (v.kind === 'tower' ? (pinTowerCommand(composite, layout, v.towerId) ?? []) : []));
      run(pins.length ? new BatchCommand('Add line', [...pins, add]) : add);
      setDraft([]);
    },
    [composite, layout, lineKind, run, engine, detailLayout, visibleIds, dragFixed]
  );

  const addVertex = useCallback(
    (v: DraftVertex) => {
      const last = draft[draft.length - 1];
      if (last && sameVertex(last, v)) return; // the 2nd click of a double-click
      const next = [...draft, v];
      // An end (a feeder or a new bay) after the start finishes the line.
      if ((v.kind === 'anchor' || v.kind === 'newBay') && draft.length >= 1) commit(next);
      else setDraft(next);
    },
    [draft, commit]
  );

  const onCanvasPoint = useCallback(
    ({ point, snap }: { point: Point; snap: { instanceId: string; connectionId: string } | null }) => {
      if (tool !== 'draw') return;
      if (picker) return setPicker(null); // a click away dismisses the picker
      if (snap) return addVertex({ kind: 'anchor', point, ...snap });
      const hit = boxAt(layout, point, boxMode);
      if (hit) {
        setPicker({
          point,
          instanceId: hit.child.instance.id,
          sectionKey: hit.sectionKey
        });
        return;
      }
      // A line starts on a feeder or a substation; empty canvas only bends it.
      if (draft.length === 0) return setHint('Start the line on a feeder dot or a substation');
      addVertex({ kind: 'point', point });
    },
    [tool, picker, layout, boxMode, draft.length, addVertex]
  );

  const commitDraw = useCallback(() => {
    if (picker) return; // the picker decides how this end connects
    commit(draft);
  }, [picker, draft, commit]);

  const pickerChild = picker ? layout.children.find((c) => c.instance.id === picker.instanceId) : undefined;
  const pickerTerminals = pickerChild && picker ? freeTerminals(composite, pickerChild, picker.sectionKey) : [];
  const pickerBar =
    pickerChild?.instance.resolved && picker ? barFor(pickerChild.instance.resolved, picker.sectionKey) : null;

  const pickTerminal = (connectionId: string) => {
    if (!picker) return;
    const tip = layout.snapTips.find((t) => t.instanceId === picker.instanceId && t.connectionId === connectionId);
    setPicker(null);
    addVertex({ kind: 'anchor', point: tip?.point ?? picker.point, instanceId: picker.instanceId, connectionId });
  };
  const pickNewBay = () => {
    if (!picker || !pickerBar) return;
    setPicker(null);
    addVertex({ kind: 'newBay', point: picker.point, instanceId: picker.instanceId, barId: pickerBar });
  };

  /**
   * Delete the selected line, or the selected substations together with every
   * line anchored to them — ONE undoable step either way (undo restores the
   * boxes, their resolved diagrams and their lines).
   */
  const deleteSelected = useCallback(() => {
    if (selectedTowerId) {
      const cmd = removeTowerCommand(composite, selectedTowerId);
      if (cmd) run(cmd);
      setSelectedTowerId(null);
      return;
    }
    if (selectedLineId) {
      run(new RemoveLineCommand(selectedLineId));
      setSelectedLineId(null);
      return;
    }
    const ids = selection.ids;
    if (!ids.size) return;
    run(removeChildrenCommand(composite, ids, ids.size > 1 ? `Delete ${ids.size} substations` : 'Delete substation'));
    setSelection(NO_SELECTION);
    if (focusedId && ids.has(focusedId)) setFocusedId(null);
    // A draft anchored to a deleted box can't finish.
    setDraft((d) => (d.some((v) => (v.kind === 'anchor' || v.kind === 'newBay') && ids.has(v.instanceId)) ? [] : d));
  }, [selectedTowerId, selectedLineId, selection, focusedId, composite, run]);

  // ── Lock: pin a substation exactly where it is ────────────────────────────
  // Position only: a locked box keeps its stored x/y in both views, no layout
  // algorithm moves it and it can't be dragged (it can still be deleted).
  // Every selected substation locked: the button unlocks them all.
  const selectedLocked = selectedCount > 0 && [...selection.ids].every((id) => composite.getChild(id)?.locked);
  const toggleLock = useCallback(() => {
    if (!selection.ids.size || selectedLineId) return;
    const children = [...selection.ids].flatMap((id) => composite.getChild(id) ?? []);
    if (!children.length) return;
    if (children.every((c) => c.locked)) {
      return run(
        new SetChildrenLockedCommand(
          children.map((c) => c.id),
          false
        )
      );
    }
    // Lock the unlocked ones. Detail view may show a drawing away from its
    // stored spot (the spread): lock it where it's SHOWN, so both views agree —
    // one undoable step for the moves and the lock.
    const toLock = children.filter((c) => !c.locked);
    const moves = toLock.flatMap((child) => {
      // Box view: a push from opened drawings is temporary, not where it lives.
      const shown = boxMode ? undefined : layout.children.find((c) => c.instance.id === child.id)?.spreadOffset;
      if (!shown) return [];
      const before = { x: child.x, y: child.y, angleDeg: child.angleDeg };
      return [
        new TransformChildCommand('Move box', child.id, before, {
          ...before,
          x: child.x + shown.x,
          y: child.y + shown.y
        })
      ];
    });
    const lock = new SetChildrenLockedCommand(
      toLock.map((c) => c.id),
      true
    );
    run(moves.length ? new BatchCommand('Lock position', [...moves, lock]) : lock);
  }, [selection, selectedLineId, composite, layout, boxMode, run]);
  // A refused drag rattles the boxes' padlocks for a moment.
  const [shakeIds, setShakeIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!shakeIds.size) return;
    const t = setTimeout(() => setShakeIds(new Set()), 400);
    return () => clearTimeout(t);
  }, [shakeIds]);
  // Locked drawings that overlap as shown: locks are exact, so two boxes locked
  // close together collide once the detail view draws them ~5× bigger. Their
  // padlocks turn amber, with a notice (any tool) when it starts.
  const lockedOverlaps = useMemo(() => {
    const locked = layout.children
      .filter((c) => c.instance.locked)
      .map((c) => ({ id: c.instance.id, rect: c.worldBounds }));
    return new Set(findOverlaps(locked).flatMap((p) => [p.a, p.b]));
  }, [layout]);
  const hadLockedOverlap = useRef(false);
  useEffect(() => {
    const has = lockedOverlaps.size > 0;
    if (has && !hadLockedOverlap.current) setNotice(LOCKED_OVERLAP_HINT);
    hadLockedOverlap.current = has;
  }, [lockedOverlaps]);
  const childDecor = useCallback(
    (child: ChildLayout, view: ChildDecorView) =>
      mergeDecor(
        boltDecor(child, view, {
          boxMode,
          shake: shakeIds.has(child.instance.id),
          overlap: lockedOverlaps.has(child.instance.id)
        }),
        dropDecor(child, dropPreview)
      ),
    [boxMode, shakeIds, lockedOverlaps, dropPreview]
  );

  const handleChildDown = useCallback(
    ({ id, event }: { id: string; event: React.PointerEvent }) => {
      if (tool !== 'move') return;
      setSelectedLineId(null);
      setSelectedLink(null);
      // Shift / ⌘ / Ctrl click adds or removes a box. A plain press on a box
      // that's already part of a multi-selection keeps the group (to drag it);
      // released without moving, it selects just that box.
      const toggle = event.shiftKey || event.metaKey || event.ctrlKey;
      const next = toggle
        ? toggleIn(selection, id)
        : selection.ids.has(id)
          ? { ...selection, primary: id }
          : selectOnly(id);
      setSelection(next);
      if (!next.ids.has(id)) {
        dragRef.current = null; // just deselected
        return;
      }
      // A second plain press on the same box within the double-click window
      // opens its editor instead of starting another drag (the canvas emits
      // presses only, so the app times them).
      const last = lastChildDown.current;
      lastChildDown.current = toggle ? null : { id, t: event.timeStamp };
      if (editing && !toggle && last && last.id === id && event.timeStamp - last.t < 350) {
        lastChildDown.current = null;
        dragRef.current = null;
        setSelection(selectOnly(id));
        openEditRef.current(id);
        return;
      }
      const child = composite.getChild(id);
      const handle = canvasRef.current;
      if (!child || !handle) return;
      const startPtr = handle.clientToSvg(event.clientX, event.clientY);
      const collapseTo = !toggle && next.ids.size > 1 ? id : null;
      if (child.locked) {
        // Nothing moves; a click still narrows a multi-selection to this box.
        dragRef.current = collapseTo
          ? { startPtr, members: [], lockedOthers: [], moved: false, collapseTo, items: null, offset: { x: 0, y: 0 } }
          : null;
        // Released over the background, the trailing click would clear the selection.
        swallowClick.current = true;
        setShakeIds(new Set([id]));
        setHint(`Locked — unlock to move (${LOCK_KEY})`);
        return;
      }
      const members = [...next.ids].flatMap((mid) => {
        const c = composite.getChild(mid);
        if (!c || c.locked) return [];
        const shown = layout.children.find((l) => l.instance.id === mid)?.spreadOffset ?? { x: 0, y: 0 };
        return [
          { id: mid, before: { x: c.x, y: c.y, angleDeg: c.angleDeg }, base: { x: c.x + shown.x, y: c.y + shown.y } }
        ];
      });
      dragRef.current = {
        startPtr,
        members,
        lockedOthers: [...next.ids].filter((mid) => composite.getChild(mid)?.locked),
        moved: false,
        collapseTo,
        // Box view (nothing expanded): keep drops off the other boxes, hidden
        // ones included (they're still there, and come back with the filter).
        items:
          boxMode && !layout.children.some((c) => c.expanded)
            ? fullLayout.children.map((c) => ({ id: c.instance.id, rect: c.worldBounds }))
            : null,
        offset: { x: 0, y: 0 }
      };
    },
    [tool, editing, composite, layout, fullLayout, selection, boxMode]
  );

  // Global drag handlers: move transiently, commit one undoable step on release.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      const handle = canvasRef.current;
      if (!d || !handle) return;
      const p = handle.clientToSvg(e.clientX, e.clientY);
      const dx = p.x - d.startPtr.x;
      const dy = p.y - d.startPtr.y;
      if (!d.moved) {
        if (!dx && !dy) return;
        d.moved = true;
        if (!d.members.length) return; // a locked box: nothing to move
        const ids = d.members.map((m) => m.id);
        setDragFixed((prev) => (sameIds(prev, ids) ? prev : ids));
        if (d.lockedOthers.length) {
          setShakeIds(new Set(d.lockedOthers));
          setHint(
            d.lockedOthers.length > 1
              ? `${d.lockedOthers.length} locked substations stay put`
              : 'A locked substation stays put'
          );
        }
      }
      for (const m of d.members) composite.setChildTransform(m.id, m.base.x + dx, m.base.y + dy, m.before.angleDeg);
      if (d.items) {
        // Where would the boxes land? The dragged ones shifted, the rest as they stand.
        const moving = new Set(d.members.map((m) => m.id));
        const items = d.items.map((it) =>
          moving.has(it.id) ? { id: it.id, rect: { ...it.rect, x: it.rect.x + dx, y: it.rect.y + dy } } : it
        );
        const offset = resolveDrop(items, moving, { gap: DROP_GAP }) ?? { x: 0, y: 0 };
        d.offset = offset;
        if (!offset.x && !offset.y) setDropPreview(null);
        else {
          const clashing = new Set(
            findOverlaps(items, { gap: DROP_GAP })
              .filter((p) => moving.has(p.a) !== moving.has(p.b))
              .flatMap((p) => [p.a, p.b])
          );
          setDropPreview({ offset, moving, clashing });
        }
      }
    };
    const up = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      if (!d.moved) {
        if (d.collapseTo) setSelection(selectOnly(d.collapseTo));
        return;
      }
      setDropPreview(null);
      // A drop onto other boxes lands nudged clear of them: the nudge is part
      // of the move, one undo step.
      const moves = d.members.flatMap((m) => {
        const child = composite.getChild(m.id);
        if (!child) return [];
        const after = { x: child.x + d.offset.x, y: child.y + d.offset.y, angleDeg: child.angleDeg };
        return after.x !== m.before.x || after.y !== m.before.y
          ? [new TransformChildCommand('Move box', m.id, m.before, after)]
          : [];
      });
      if (moves.length === 1) stack.execute(moves[0], composite);
      else if (moves.length) stack.execute(new BatchCommand(`Move ${moves.length} substations`, moves), composite);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [composite, stack]);

  const clearSelection = () => {
    setSelectedTowerId(null);
    setSelectedLineId(null);
    setSelectedLink(null);
    setSelectedChildId(null);
    setLineEditAt(null);
  };

  // ── Auto-links → lines ─────────────────────────────────────────────────────
  // Two feeders sharing a connection id are joined by a dashed auto-link that
  // isn't stored. Promoting one adds a real line anchored at both feeders
  // (core `CompositeLine.fromLink`), which suppresses the auto-link. Its id is
  // the connection id unless a line already has that id.
  const promoteLinks = (ids: readonly string[]): CompositeLine[] => {
    const taken = new Set<string>();
    return ids.flatMap((id) => {
      const link = layout.links.find((l) => l.connectionId === id);
      if (!link) return [];
      const lineId = composite.getLine(link.connectionId) || taken.has(link.connectionId) ? newId() : link.connectionId;
      taken.add(lineId);
      return [CompositeLine.fromLink(link, { id: lineId })];
    });
  };
  /** Promote the selected auto-link, then open the new line's editor where the link was clicked. */
  const promoteSelectedLink = () => {
    if (!selectedLink) return;
    const [line] = promoteLinks([selectedLink.id]);
    if (!line) return;
    run(new AddLineCommand(line));
    setSelectedLink(null);
    setSelectedLineId(line.id);
    setLineEditAt(selectedLink.at);
  };
  /** Every auto-link on the canvas becomes a line: one undoable step. */
  const promoteAllLinks = () => {
    const lines = promoteLinks(layout.links.map((l) => l.connectionId));
    setSelectedLink(null);
    if (!lines.length) return;
    run(
      new BatchCommand(
        `Convert ${lines.length} auto-links`,
        lines.map((l) => new AddLineCommand(l))
      )
    );
    setNotice(`${lines.length} auto-links converted to lines · undo to go back`);
  };

  // ── Transmission towers ────────────────────────────────────────────────────
  // Draw → Tower: click a line to add a pinned tower on it (one undoable step,
  // named T-1, T-2…, carrying every circuit of a shared stretch); with a tower
  // selected, click lines to attach them to it (a double circuit). While
  // drawing a line, clicking a tower passes it. Attached or passed, a line goes
  // through the tower: a riding one is pinned where it's drawn. Between two
  // towers the route follows them: drag a tower (in Move or Tower) to re-route,
  // a riding one is pinned where it's dropped. Its popover renames, detaches,
  // pins, swaps, deletes.
  const towerLayoutOf = (id: string) => layout.towers?.find((t) => t.tower.id === id);
  const selectTower = (id: string, openPopover = true) => {
    setSelectedLineId(null);
    setLineEditAt(null);
    setSelectedLink(null);
    setSelection(NO_SELECTION);
    setSelectedTowerId(id);
    setTowerPopoverOpen(openPopover);
  };
  const towerDrag = useTowerDrag({
    composite,
    canvasRef,
    run,
    onLocked: useCallback(
      (id: string) => setHint(`${composite.getTower(id)?.name ?? 'This tower'} is locked — unlock it to move it`),
      [composite]
    ),
    onClick: useCallback(() => setTowerPopoverOpen(true), [])
  });
  const onTowerDown = ({ id, event }: { id: string; event: React.PointerEvent }) => {
    const drawn = towerLayoutOf(id);
    if (!drawn) return;
    // Operate: show it (read-only), never drag it.
    if (tool === 'operate') return selectTower(id);
    if (tool === 'draw') {
      if (picker) return setPicker(null);
      if (draft.length === 0)
        return setHint('Start the line on a feeder dot or a substation, then click towers to pass them');
      if (draft.some((v) => v.kind === 'tower' && v.towerId === id))
        return setHint('The line already passes this tower');
      return addVertex({ kind: 'tower', point: drawn.at, towerId: id });
    }
    // Selected on press, its popover waits for the release: a click opens it, a drag doesn't.
    selectTower(id, false);
    towerDrag.onTowerDragStart(id, event, drawn.at);
  };
  /** Towers, a line clicked at `at`: core attaches it to the selected tower, or adds a new tower on it. */
  const towerOnLine = (lineId: string, at: Point) => {
    const result = towerClickOnLine(composite, layout, lineId, at, { selectedTowerId });
    if (result.action === 'none') {
      if (result.reason === 'already-passes') setHint('That line already passes this tower');
      return;
    }
    run(result.command);
    if (result.action === 'add') selectTower(result.towerId);
  };

  const editedTower = selectedTowerId ? composite.getTower(selectedTowerId) : undefined;
  const editedTowerLayout = selectedTowerId ? towerLayoutOf(selectedTowerId) : undefined;
  const lineLabel = (lineId: string) => {
    const line = composite.getLine(lineId);
    if (!line) return lineId;
    if (line.name) return line.name;
    const ends = line.vertices.flatMap((v) =>
      v.kind === 'anchor' ? [composite.getChild(v.instanceId)?.resolved?.meta.name ?? v.instanceId] : []
    );
    return ends.join(' – ');
  };
  // Its circuits in their drawn order across it, then any hidden by the filter.
  const towerCircuits = (() => {
    if (!editedTower) return [];
    const drawn = editedTowerLayout?.slots.map((s) => s.lineId) ?? [];
    const rest = composite
      .linesThrough(editedTower.id)
      .map((l) => l.id)
      .filter((id) => !drawn.includes(id));
    return [...drawn, ...rest].map((id) => ({ id, label: lineLabel(id) }));
  })();
  /** One undoable edit of the selected tower's own fields. */
  const updateTower = (label: string, patch: Partial<CompositeTowerJson>) => {
    if (!editedTower) return;
    const before = editedTower.toJSON();
    run(new UpdateTowerCommand(label, before, { ...before, ...patch }));
  };
  const towerActions = editedTower && {
    onRename: (name: string) => updateTower('Rename tower', { name: name || undefined }),
    onDetachLine: (lineId: string) => {
      const cmd = detachLineFromTowerCommand(composite, lineId, editedTower.id);
      if (cmd) run(cmd);
    },
    onTogglePin: () => {
      if (editedTower.pinned) return updateTower('Unpin tower', { x: undefined, y: undefined, locked: undefined });
      const at = editedTowerLayout?.at;
      if (at) updateTower('Pin tower', { x: at.x, y: at.y });
    },
    onSwap: () => updateTower('Swap circuits', { circuitOrder: towerCircuits.map((c) => c.id).reverse() }),
    onAxis: (axis: TowerAxis | undefined) => updateTower(axis ? 'Rotate tower' : 'Auto tower axis', { axis }),
    onToggleLock: () =>
      updateTower(editedTower.locked ? 'Unlock tower' : 'Lock tower', {
        locked: editedTower.locked ? undefined : true
      }),
    onDelete: () => deleteSelected()
  };

  const editedLine = selectedLineId ? composite.getLine(selectedLineId) : undefined;
  const editedLineLayout = editedLine ? layout.lines.find((l) => l.line.id === editedLine.id) : undefined;

  /** Kind + ratings + name of the selected line as ONE undoable step (no-op when unchanged). */
  const applyLineEdit = (kind: CompositeLineKind, data: LineRatingData | undefined, name: LineName) => {
    const line = selectedLineId ? composite.getLine(selectedLineId) : undefined;
    if (!line) return;
    const steps: Command<CompositeDocument>[] = [];
    if (kind !== line.kind) steps.push(new UpdateLineKindCommand(line.id, line.kind, kind));
    // The popover edits the ratings only: whatever else the line carries (what a
    // PSS/E case says of it) stays.
    const merged: Record<string, unknown> = { ...(line.data as object | undefined) };
    delete merged.ratings;
    Object.assign(merged, data);
    const next = Object.keys(merged).length > 0 ? merged : undefined;
    if (JSON.stringify(next) !== JSON.stringify(line.data))
      steps.push(new SetLineDataCommand(line.id, line.data, next));
    // Compare against the effective placement, so an untouched default isn't an edit.
    const before: LineName = { name: line.name, placement: line.namePlacement };
    const effective = line.name
      ? { name: line.name, placement: line.namePlacement ?? DEFAULT_LINE_NAME_PLACEMENT }
      : {};
    if (JSON.stringify(name) !== JSON.stringify(effective)) steps.push(new SetLineNameCommand(line.id, before, name));
    if (steps.length) run(new BatchCommand('Edit line', steps));
    setLineEditAt(null);
  };

  // ── Operate: open a substation, click its switches ─────────────────────────
  // Reuses the adapter's explore mode (no new adapter API). The camera follows
  // the focus *after* the re-layout, so in box view it flies onto the expanded
  // drawing's real frame while the adapter morphs the box into it.
  const focusChild = ({ id }: { id: string }) => {
    setFocusedId(id);
    setOperateIntroSeen(true);
  };
  const blur = useCallback(() => setFocusedId(null), []);
  const flownRef = useRef<string | null>(null);
  useEffect(() => {
    if (focusedId === flownRef.current) return;
    flownRef.current = focusedId;
    if (focusedId) {
      const child = layout.children.find((c) => c.instance.id === focusedId);
      if (child) canvasRef.current?.flyTo(child.worldBounds, { durationMs: 450 });
    } else {
      canvasRef.current?.flyToFit({ durationMs: 450 });
    }
  }, [focusedId, layout]);
  // Toggle a position's first-class `state` as ONE step of the composite
  // history (undo/redo work across the box↔detail toggle); the composite
  // re-layouts, so the box view re-splits / merges from the new state.
  const toggleSwitch = ({ instanceId, elementId }: { instanceId: string; elementId: string }) => {
    const el = composite.getChild(instanceId)?.resolved?.getElement(elementId);
    if (!(el instanceof Position)) return;
    const before = el.toJSON();
    const state = effectiveState(el) === 'open' ? 'closed' : 'open';
    run(new ChildDocumentCommand(instanceId, new UpdateElementCommand(before, { ...before, state })));
  };

  const toggleBoxMode = () => {
    setFocusedId(null);
    // A big grid: open (or close) the substations in view, as view state.
    if (!detailAllowed) {
      setOpened(
        opened.ids.length || !settledView
          ? { ids: [], within: null }
          : { ids: openable, within: aroundView(settledView) }
      );
      return;
    }
    const box = !!composite.meta.boxMode;
    run(new SetBoxModeCommand(box, !box));
  };
  const toggleAutoFacing = () => run(new SetAutoFacingCommand(autoFacing, !autoFacing));
  // Rounded vs sharp bends: `curved` routes exactly like `orthogonal`, only the
  // corners are drawn as arcs (on screen and in the export).
  const toggleCurved = () =>
    run(new SetDefaultRoutingCommand(composite.meta.defaultRouting, curved ? 'orthogonal' : 'curved'));

  // Pin a feeder's exit side (the canvas cycles it clockwise on click). The pin
  // beats auto-facing; undo clears it back to auto/authored. `before` is the
  // current pin so undo restores exactly.
  const pinPortDirection = useCallback(
    ({ instanceId, connectionId, side }: { instanceId: string; connectionId: string; side: ExternalDirection }) => {
      const before = composite.getChild(instanceId)?.portDirections[connectionId];
      run(new SetPortDirectionCommand('Pin feeder side', instanceId, connectionId, before, side));
    },
    [composite, run]
  );

  // ── New substation: design it, then place it ───────────────────────────────
  const openCreate = () => {
    if (!modes.includes('edit')) return;
    if (mode !== 'edit' || editTool !== 'select') choose('edit');
    setDraft([]);
    setPicker(null);
    setEditor({ mode: 'create', voltageKv: lastKv });
  };
  openCreateRef.current = openCreate;
  /** Open an existing substation's detailed SLD in the editor dialog. */
  const openEdit = (instanceId: string) => {
    const doc = composite.getChild(instanceId)?.resolved;
    if (!doc) return;
    setPicker(null);
    setEditor({ mode: 'edit', instanceId, doc });
  };
  openEditRef.current = openEdit;

  const onEditorSave = (doc: SldDocument, droppedFeeders: string[]) => {
    if (editor?.mode === 'create') {
      if (doc.meta.voltageKv != null) setLastKv(doc.meta.voltageKv);
      setPlacing(doc);
      setGhostAt(null);
    } else if (editor?.mode === 'edit') {
      // ONE composite step: drop the lines whose feeder was removed, then swap
      // the child's contents for the edited copy. Undo restores both. Note:
      // instances sharing a library id share this document (see #18).
      const { instanceId } = editor;
      const child = composite.getChild(instanceId)?.resolved;
      if (child) {
        const lineIds = new Set(droppedFeeders.flatMap((id) => composite.linesAt(instanceId, id).map((l) => l.id)));
        run(
          new BatchCommand('Edit substation', [
            ...[...lineIds].map((id) => new RemoveLineCommand(id)),
            new ChildDocumentCommand(
              instanceId,
              new SnapshotCommand('Edit substation', Serializer.toJSON(child), Serializer.toJSON(doc))
            )
          ])
        );
        if (selectedLineId && lineIds.has(selectedLineId)) setSelectedLineId(null);
        // A draft anchored to a dropped feeder can't finish: start over.
        if (
          draft.some(
            (v) => v.kind === 'anchor' && v.instanceId === instanceId && droppedFeeders.includes(v.connectionId)
          )
        ) {
          setDraft([]);
        }
      }
    }
    setEditor(null);
  };

  /**
   * Lay the substation being placed out alone, with the canvas's own engine
   * and display flags, so the ghost is exactly what the click will drop.
   */
  const layoutGhost = useCallback(
    (doc: SldDocument, x: number, y: number): ChildLayout | null => {
      const tmp = new CompositeDocument({ boxMode, defaultRouting: composite.meta.defaultRouting, autoFacing });
      const inst = new DiagramInstance('ghost', 'ghost', x, y, 0);
      inst.resolved = doc;
      inst.resolveAttempted = true;
      tmp.addChild(inst);
      return engine.layout(tmp).children[0] ?? null;
    },
    [engine, boxMode, autoFacing, composite]
  );
  // The child-local centre, so the pointer holds the ghost by its middle.
  const ghostCentre = useMemo(() => {
    const c = placing ? layoutGhost(placing, 0, 0) : null;
    return c ? { x: c.worldBounds.x + c.worldBounds.width / 2, y: c.worldBounds.y + c.worldBounds.height / 2 } : null;
  }, [placing, layoutGhost]);
  const ghostPos =
    placing && ghostAt && ghostCentre
      ? { x: snap(ghostAt.x - ghostCentre.x), y: snap(ghostAt.y - ghostCentre.y) }
      : null;
  const ghost = useMemo(
    () => (placing && ghostPos ? layoutGhost(placing, ghostPos.x, ghostPos.y) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placing, ghostPos?.x, ghostPos?.y, layoutGhost]
  );

  /** Drop the ghost: ONE undoable step adds the substation where it stands. */
  const place = () => {
    if (!placing || !ghostPos) return;
    // The library id is the drawing's own id (fresh: it exists only in this
    // composition), so an export writes it under the id the composite uses.
    const inst = new DiagramInstance(newId(), placing.meta.id, ghostPos.x, ghostPos.y, 0);
    inst.resolved = placing;
    inst.resolveAttempted = true;
    run(new AddChildCommand(inst));
    setPlacing(null);
    setGhostAt(null);
    if (tool === 'move') setSelectedChildId(inst.id);
  };
  /**
   * Tether a popover to a world point: maps it to viewport px through the
   * live view (the canvas's `clientToSvg` is affine, so two samples invert it),
   * or `null` once it leaves the visible canvas — the popover then closes.
   */
  const worldAnchor =
    (p: Point): AnchorFn =>
    () => {
      const h = canvasRef.current;
      const box = canvasWrapRef.current?.getBoundingClientRect();
      if (!h || !box) return null;
      const a = h.clientToSvg(0, 0);
      const b = h.clientToSvg(100, 100);
      const x = (p.x - a.x) / ((b.x - a.x) / 100);
      const y = (p.y - a.y) / ((b.y - a.y) / 100);
      return x < box.left || x > box.right || y < box.top || y > box.bottom ? null : { x, y };
    };

  const isOnCanvas = (target: EventTarget) => target instanceof Node && !!canvasWrapRef.current?.contains(target);

  // Escape cancels a draft; Delete removes the selected line.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (editor || importing || tidyAsk) return; // a dialog owns the keyboard while open
      // Escape steps back: first it cancels whatever is in progress (a line
      // being drawn, the bay picker, a substation being placed, a line's editor);
      // with nothing in progress, it leaves Draw or Towers for Edit's Select tool.
      if (e.key === 'Escape') {
        const inProgress =
          draft.length > 0 || !!picker || !!placing || !!lineEditAt || !!selectedLink || !!selectedTowerId;
        setDraft([]);
        setSelectedTowerId(null);
        setPicker(null);
        setLineEditAt(null);
        setSelectedLink(null);
        setPlacing(null);
        setGhostAt(null);
        blur();
        if (!inProgress && (tool === 'draw' || tool === 'tower')) choose('edit');
        // Move: with nothing in progress, Esc drops the selection.
        if (!inProgress && tool === 'move') {
          setSelection(NO_SELECTION);
          setSelectedLineId(null);
        }
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        editing &&
        (selectedTowerId || selectedLineId || selectedCount)
      )
        deleteSelected();
      // ⌘Z / Ctrl+Z undo, ⇧⌘Z / Ctrl+Shift+Z or Ctrl+Y redo (as CompositeToolbar).
      // While a line is being drawn, ⌘Z drops its last point instead: the
      // draft isn't on the stack yet, and undoing under it could pull its ends away.
      const undoKey = e.key.toLowerCase() === 'z' && !e.shiftKey;
      const redoKey = (e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y';
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (undoKey || redoKey)) {
        e.preventDefault();
        if (draft.length > 0) {
          if (undoKey) setDraft((d) => d.slice(0, -1));
          return;
        }
        setPicker(null);
        if (undoKey) stack.undo(composite);
        else stack.redo(composite);
        return;
      }
      // ⌘K / Ctrl+K: search substations.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      // ⌘A / Ctrl+A (Move): select every substation on the canvas.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'a' && tool === 'move') {
        e.preventDefault();
        const ids = layout.children.map((c) => c.instance.id);
        setSelectedLineId(null);
        setSelectedLink(null);
        setLineEditAt(null);
        setSelection(ids.length ? { primary: ids[ids.length - 1], ids: new Set(ids) } : NO_SELECTION);
        return;
      }
      // ⌥L / Alt+L (or ⌘/Ctrl+Shift+L): lock / unlock the selected substation.
      // By physical key: ⌥L types "¬" on a Mac.
      const lockAlt = e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey;
      const lockMod = (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey;
      if (e.code === 'KeyL' && (lockAlt || lockMod)) {
        e.preventDefault();
        toggleLock();
        return;
      }
      // Mode shortcuts (no modifiers): O operate, V move, E edit; L draw and
      // T towers switch to Edit with that tool; N a new substation (Edit too).
      // A key for a mode this role doesn't have does nothing.
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const next = SHORTCUTS[e.key.toLowerCase()];
        if (next && modes.includes(next[0])) choose(next[0], next[1]);
        if (e.key.toLowerCase() === 'n') {
          e.preventDefault(); // don't type the "n" into the dialog's autofocused name field
          openCreateRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    selectedTowerId,
    selectedLineId,
    selectedCount,
    layout,
    deleteSelected,
    toggleLock,
    blur,
    choose,
    modes,
    editor,
    importing,
    tidyAsk,
    draft.length,
    picker,
    placing,
    lineEditAt,
    selectedLink,
    tool,
    editing,
    stack,
    composite
  ]);

  /**
   * A search pick: fly there with its neighbours in view, select it (Move),
   * and once the camera lands, pulse a beacon around it.
   */
  const pickSearchHit = (hit: SearchHit) => {
    // Hidden by the filter: clear the facets that hide it first, and say so.
    const child = fullLayout.children.find((c) => c.instance.id === hit.instanceId);
    if (child && hiddenIds?.has(hit.instanceId)) {
      const keys = facetsHiding(child, scopes.diagram, filter);
      setFilter((f) => clearFacets(f, keys));
      const names = scopes.diagram.filter((f) => keys.includes(f.key)).map((f) => f.label);
      setNotice(`Showing ${hit.label}: ${names.join(' and ')} filter cleared`);
    }
    if (tool === 'move') {
      setSelectedLineId(null);
      setSelectedLink(null);
      setLineEditAt(null);
      setSelection(selectOnly(hit.instanceId));
    }
    // `padding` is a fraction of the target's own size, so it depends on what's
    // shown: a box is small, so a lot of context keeps its neighbours in view
    // (it fills ~1/7 of the screen); a drawing (detail view, or a box opened in
    // place) is several times bigger and only needs a thin margin (~3/4).
    // The frame shown (a drawing in detail view or opened; search reads the box view).
    const shown = layout.children.find((c) => c.instance.id === hit.instanceId);
    const drawing = !boxMode || !!shown?.expanded;
    const target = shown?.worldBounds ?? hit.bounds;
    canvasRef.current?.flyTo(target, { durationMs: 450, padding: drawing ? 0.15 : 1 });
    clearTimeout(beaconTimer.current ?? undefined);
    beaconTimer.current = setTimeout(() => setBeacon({ key: Date.now(), bounds: target }), 380);
  };

  const exportSvg = async () => {
    // A snapshot of what the canvas shows (box or detail view, colours, fonts),
    // in the light scheme whatever the page uses — slides are light.
    const svg = await canvasRef.current?.exportSvg({ beforeSnapshot: lightScheme });
    if (svg) downloadText(`${slugify(composite.meta.name)}.svg`, svg, 'image/svg+xml');
  };
  // ── Bulk import: append diagrams, or open a composite ─────────────────────
  const importSizes = useCallback((docs: SldDocument[]) => boxSizes(engine, docs), [engine]);
  const appendBatch = (docs: SldDocument[], positions: Map<string, Point>) => {
    // Right of what's already there, as ONE undoable step (boxes + their lines).
    const origin = appendOrigin(fullLayout.children.length ? fullLayout.bounds : null);
    run(appendCommand(composite, docs, positions, origin, PLACE_SNAP));
    setImporting(false);
    setFitPending(true);
  };
  const openComposite = (next: CompositeDocument) => {
    setComposite(next);
    // Another grid, other data: its picks start empty.
    setFilter({});
    setOpened({ ids: [], within: null });
    setStack(new CommandStack<CompositeDocument>());
    setFocusedId(null);
    setSelectedChildId(null);
    setSelectedLineId(null);
    setSelectedLink(null);
    setLineEditAt(null);
    setDraft([]);
    setPicker(null);
    setPlacing(null);
    setDragFixed(NO_IDS);
    setImporting(false);
    setOpeningCase(false);
    setFitPending(true);
  };
  useEffect(() => {
    if (!fitPending) return;
    setFitPending(false);
    canvasRef.current?.flyToFit({ durationMs: 450 });
  }, [fitPending, layout]);

  /**
   * The whole composite as one .zip: the composite plus every substation's
   * drawing (core `bundleComposite`), so Import (the .zip, or the unzipped
   * folder) brings back the same grid.
   */
  const exportBundle = async () => {
    const bundle = bundleComposite(composite);
    const bytes = await zipFiles(bundle.files);
    downloadBlob(`${bundle.folder}.zip`, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }));
    const missing = bundle.unresolved.length;
    setNotice(
      missing
        ? `Exported · ${missing} unresolved substation${missing === 1 ? '' : 's'} not included`
        : `Exported ${bundle.files.length - 1} substations and the grid`
    );
  };

  // The one hint at the top (#156): placing, a refusal, a notice, then what
  // a click does in this mode. Its × steps back as Esc does.
  const topHint: Hint | null = placing
    ? {
        text: `Click to place ${placing.meta.name}`,
        onClose: () => {
          setPlacing(null);
          setGhostAt(null);
        },
        closeTitle: 'Cancel (Esc)'
      }
    : hint && tool !== 'operate'
      ? { text: hint, tone: 'warn' }
      : notice
        ? { text: notice }
        : tool === 'draw'
          ? draft.length === 0
            ? {
                text: 'Click a free feeder dot or a substation to start a line',
                onClose: () => choose('edit'),
                closeTitle: 'Stop drawing (Esc)'
              }
            : {
                text: 'Click a feeder dot or a substation to finish · click to bend or pass a tower',
                onClose: () => {
                  setDraft([]);
                  setPicker(null);
                },
                closeTitle: 'Cancel the line (Esc)'
              }
          : tool === 'tower'
            ? editedTower
              ? {
                  text: DEFAULT_COMPOSITE_TOOLBAR_LABELS.hintTowerAttach(editedTower.name ?? 'the tower'),
                  onClose: () => setSelectedTowerId(null),
                  closeTitle: 'Let go of the tower (Esc)'
                }
              : {
                  text: DEFAULT_COMPOSITE_TOOLBAR_LABELS.hintTower,
                  onClose: () => choose('edit'),
                  closeTitle: 'Stop placing towers (Esc)'
                }
            : tool === 'operate' && focusedId
              ? {
                  text: 'Click a switch to open or close it · click outside to close',
                  onClose: blur,
                  closeTitle: 'Close the substation (Esc)'
                }
              : tool === 'operate' && !operateIntroSeen
                ? {
                    text: 'Click a substation to open it',
                    onClose: () => setOperateIntroSeen(true),
                    closeTitle: 'Got it',
                    esc: false
                  }
                : null;

  // The tray: small chips for what's being drawn or selected (#156).
  let tray: React.ReactNode = null;
  if (placing) tray = null;
  else if (tool === 'draw')
    tray = LINE_KINDS.map((k) => (
      <TrayChip key={k.kind} title={k.title} active={lineKind === k.kind} onClick={() => setLineKind(k.kind)}>
        {k.label}
      </TrayChip>
    ));
  else if (tool === 'move' && selectedCount > 0 && !selectedLineId)
    tray = (
      <>
        {selectedCount > 1 && (
          <TrayChip active title="Clear the selection (Esc)" onClick={() => setSelection(NO_SELECTION)}>
            <span className="tabular-nums">{selectedCount} selected</span>
            <X className="h-3 w-3" />
          </TrayChip>
        )}
        <TrayChip
          title={`${selectedLocked ? 'Unlock' : 'Lock'} ${selectedCount > 1 ? `${selectedCount} positions` : 'position'} (${LOCK_KEY})`}
          active={selectedLocked}
          onClick={toggleLock}
        >
          {selectedLocked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
          {selectedLocked ? 'Locked' : 'Lock'}
        </TrayChip>
        {editing && (
          <>
            <TrayDivider />
            <TrayChip
              title={
                selectedCount > 1 ? 'Select a single substation to edit it' : 'Edit substation (or double-click it)'
              }
              disabled={selectedCount > 1 || !selectedChildId}
              onClick={() => selectedChildId && openEdit(selectedChildId)}
            >
              <SquarePen className="h-3.5 w-3.5" /> Edit
            </TrayChip>
            <TrayChip
              title={
                selectedCount > 1
                  ? `Delete ${selectedCount} substations (and their lines)`
                  : 'Delete substation (and its lines)'
              }
              onClick={deleteSelected}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </TrayChip>
          </>
        )}
      </>
    );
  else if (tool === 'move' && editing && (selectedLineId || selectedTowerId))
    tray = (
      <TrayChip title={selectedTowerId ? 'Delete tower (its lines stay)' : 'Delete line'} onClick={deleteSelected}>
        <Trash2 className="h-3.5 w-3.5" /> Delete {selectedTowerId ? 'tower' : 'line'}
      </TrayChip>
    );
  else if (tool === 'move' && !selectedLineId && !selectedTowerId && !selectedLink)
    tray = (
      <>
        <TrayChip
          title={autoFacing ? 'Auto-facing: on (feeders face their peer)' : 'Auto-facing: off (strict/authored)'}
          active={autoFacing}
          onClick={toggleAutoFacing}
        >
          <Magnet className="h-3.5 w-3.5" /> Auto-facing
        </TrayChip>
        <TrayChip
          title={curved ? 'Curved bends: on (rounded corners)' : 'Curved bends: off (sharp 90° corners)'}
          active={curved}
          onClick={toggleCurved}
        >
          <Radius className="h-3.5 w-3.5" /> Curved
        </TrayChip>
        <TrayChip
          title={
            hidingChildren
              ? 'Clear the filter to tidy (it would move substations you can’t see)'
              : 'Tidy the layout (re-route all lines, separate boxes)'
          }
          disabled={hidingChildren}
          onClick={tidy}
        >
          <WandSparkles className="h-3.5 w-3.5" /> Tidy
        </TrayChip>
      </>
    );

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center gap-2 border-b border-border px-4 py-2">
        {/* Deployed under the landing site (/sld-kit/box/): link back up to it. */}
        {import.meta.env.BASE_URL !== '/' && (
          <a
            href={`${import.meta.env.BASE_URL}../`}
            className="mr-2 inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            sld-kit
          </a>
        )}
        <div className="mr-auto">
          <h1 className="text-sm font-semibold">{composite.meta.name}</h1>
          <p className="text-xs text-muted-foreground">
            @sld-kit/react — grid-level box view · {fullLayout.children.length} substations, {fullLayout.lines.length}{' '}
            lines
          </p>
        </div>
        <button
          type="button"
          title="Toggle dark mode"
          aria-label="Toggle dark mode"
          onClick={toggleDark}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-border transition-colors hover:bg-accent"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      <main
        ref={mainRef}
        className="relative min-h-0 flex-1"
        onPointerDownCapture={(e) => {
          lastPointer.current = { x: e.clientX, y: e.clientY };
          // Placing: a primary click on the canvas drops the ghost — and goes no
          // further, so it neither grabs a box nor starts a pan.
          if (placing && e.button === 0 && isOnCanvas(e.target)) {
            e.stopPropagation();
            e.preventDefault();
            swallowClick.current = true;
            place();
          }
        }}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.stopPropagation();
        }}
        onPointerMoveCapture={(e) => {
          if (!isOnCanvas(e.target)) return;
          if (placing) setGhostAt(canvasRef.current?.clientToSvg(e.clientX, e.clientY) ?? null);
        }}
      >
        <div ref={canvasWrapRef} className="absolute inset-0">
          <CompositeCanvas
            ref={canvasRef}
            onViewSettle={settleView}
            layout={layout}
            interactive
            boxMode={boxMode}
            boxSubLabel={busLabel}
            textScreenSize={TEXT_SCREEN_SIZE}
            drawMode={tool === 'draw'}
            orthogonal
            snapTargets={snapTargets}
            draftPoints={draft.map((d) => d.point)}
            selectedId={selectedChildId}
            selectedIds={selection.ids}
            // Shift+drag on the empty canvas adds every box it covers.
            marquee={tool === 'move' && !placing}
            onMarquee={({ ids }) => {
              setSelectedLineId(null);
              setSelectedLink(null);
              setLineEditAt(null);
              setSelection((s) => addAll(s, ids));
            }}
            // Hover lock-on in Operate / Move (the canvas masks it while dragging,
            // panning or drawing, and skips the substation opened in Operate).
            hoverFrame={(tool === 'operate' || tool === 'move') && !placing}
            selectionCorners="brackets"
            style={VIEW_STYLE}
            selectedLineId={selectedLineId}
            selectedTowerId={selectedTowerId}
            onTowerDown={onTowerDown}
            childColorClass={childColorClass}
            childPositionColorClass={colorMode === 'by-type' ? BY_TYPE : undefined}
            showPositionLabels={labelMode === 'all'}
            showBusBarLabels={labelMode !== 'none'}
            showConnectionLabels={labelMode !== 'none'}
            lineColorClass={lineColorClass}
            formatResolver={formatResolver}
            childDecor={childDecor}
            onChildDown={handleChildDown}
            onCanvasPoint={onCanvasPoint}
            onDrawCommit={commitDraw}
            selectedLinkId={tool === 'move' && editing ? (selectedLink?.id ?? null) : null}
            onLinkDown={({ connectionId }) => {
              // Promoting an auto-link to a line is authoring: Edit only.
              if (tool !== 'move' || !editing) return;
              const at = canvasRef.current?.clientToSvg(lastPointer.current.x, lastPointer.current.y);
              if (!at) return;
              setSelectedLineId(null);
              setLineEditAt(null);
              setSelectedChildId(null);
              setSelectedLink({ id: connectionId, at });
            }}
            onLineDown={({ id }) => {
              if (tool === 'tower') {
                const at = canvasRef.current?.clientToSvg(lastPointer.current.x, lastPointer.current.y);
                if (at) towerOnLine(id, at);
                return;
              }
              // Operate and Move show the line read-only; Edit edits it.
              if (tool !== 'move' && tool !== 'operate') return;
              setSelectedLink(null);
              setSelectedLineId(id);
              setSelectedChildId(null);
              setLineEditAt(canvasRef.current?.clientToSvg(lastPointer.current.x, lastPointer.current.y) ?? null);
            }}
            onLineVertexDown={tool === 'move' ? bends.onLineVertexDown : undefined}
            onLineSegmentDown={tool === 'move' ? bends.onLineSegmentDown : undefined}
            onLineVertexDelete={tool === 'move' ? bends.onLineVertexDelete : undefined}
            onPortDirection={pinPortDirection}
            explore={operating}
            focusedId={operating ? focusedId : null}
            onChildFocus={focusChild}
            onElementActivate={toggleSwitch}
            onClearSelection={() => {
              clearSelection();
              blur();
            }}
          >
            {beacon && <LocateBeacon key={beacon.key} bounds={beacon.bounds} onDone={() => setBeacon(null)} />}
            {picker && <TargetPin at={picker.point} colorClass={pickerChild && childColorClass(pickerChild)} />}
            {tool === 'move' && editing && selectedLink && <TargetPin at={selectedLink.at} />}
            {(tool === 'move' || tool === 'operate') && lineEditAt && editedLine && (
              <TargetPin at={lineEditAt} colorClass={editedLineLayout && lineColorClass(editedLineLayout)} />
            )}
            {ghost && placing && (
              <g opacity={0.6} pointerEvents="none" data-sld-chrome>
                <rect
                  x={ghost.worldBounds.x - 6}
                  y={ghost.worldBounds.y - 6}
                  width={ghost.worldBounds.width + 12}
                  height={ghost.worldBounds.height + 12}
                  rx={6}
                  fill="none"
                  className="stroke-primary"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
                <ChildDiagramView
                  child={ghost}
                  interactive={false}
                  boxMode={boxMode}
                  boxSubLabel={busLabel}
                  colorClass={voltageClass(placing.meta.voltageKv)}
                  animateMorph={false}
                />
              </g>
            )}
          </CompositeCanvas>
        </div>

        {/* Floating chrome: the app owns all orchestration; the canvas just
            emits semantic callbacks (see the adapter contract). */}
        <BoxToolbar
          modes={modes}
          mode={mode}
          editTool={editTool}
          onMode={(m) => choose(m)}
          onEditTool={(t) => choose('edit', t)}
          placing={!!placing || editor?.mode === 'create'}
          onNewSubstation={openCreate}
          onImport={() => setImporting(true)}
          onOpenCase={() => setOpeningCase(true)}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={() => stack.undo(composite)}
          onRedo={() => stack.redo(composite)}
          tray={tray}
          view={
            <>
              <ToolButton
                title={
                  detailAllowed
                    ? boxMode
                      ? 'Show detail'
                      : 'Show boxes'
                    : opened.ids.length
                      ? `Show boxes (close the ${opened.ids.length} open drawings)`
                      : openable.length
                        ? `Show detail of the ${openable.length} substations in view`
                        : `Zoom in to ${DEFAULT_OPEN_IN_VIEW} or fewer substations to see their drawings (${inViewCount} in view), or filter to ${DEFAULT_MAX_DETAIL_CHILDREN} or fewer`
                }
                active={!detailAllowed && opened.ids.length > 0}
                disabled={!detailAllowed && !opened.ids.length && !openable.length}
                onClick={toggleBoxMode}
              >
                {boxMode && !opened.ids.length ? <Layers className="h-4 w-4" /> : <Boxes className="h-4 w-4" />}
              </ToolButton>
              <ToolButton
                title={
                  colorMode === 'by-voltage'
                    ? 'Colour: by voltage (click to colour positions by type)'
                    : 'Colour: positions by type (click for voltage)'
                }
                active={colorMode === 'by-voltage'}
                onClick={() => setColorMode((m) => (m === 'by-voltage' ? 'by-type' : 'by-voltage'))}
              >
                <Zap className="h-4 w-4" />
              </ToolButton>
              <ToolButton title={LABEL_MODE_TITLE[labelMode]} onClick={() => setLabelMode((m) => NEXT_LABEL_MODE[m])}>
                {/* Same marks as the adapters' toolbars: a dot = topology, a slash = none. */}
                <Tag className="h-4 w-4">
                  {labelMode === 'topology' && <circle cx="18.5" cy="18.5" r="4.5" fill="currentColor" stroke="none" />}
                  {labelMode === 'none' && <path d="m2 22 20 -20" strokeWidth="2.5" />}
                </Tag>
              </ToolButton>
              <ToolButton
                title="Positions by type (what's on the canvas)"
                active={legendOpen}
                onClick={() => setLegendOpen((o) => !o)}
              >
                <Sigma className="h-4 w-4" />
              </ToolButton>
              <SearchPopover
                layout={fullLayout}
                hiddenIds={hiddenIds}
                open={searchOpen}
                onOpenChange={setSearchOpen}
                onPick={pickSearchHit}
              />
              <FilterPopover
                layout={fullLayout}
                scopes={scopes}
                value={filter}
                onChange={setFilter}
                shown={layout.children.length}
                open={filterOpen}
                onOpenChange={setFilterOpen}
              />

              <Divider />
              <ToolButton title="Fit to view" onClick={() => canvasRef.current?.zoomToFit()}>
                <Maximize className="h-4 w-4" />
              </ToolButton>
              <div ref={exportRef} className="relative">
                {exportOpen && (
                  <div className="absolute bottom-full right-0 z-20 mb-3">
                    <ExportFlyout
                      labels={EXPORT_LABELS}
                      onJson={() => {
                        setExportOpen(false);
                        void exportBundle();
                      }}
                      onSvg={() => {
                        setExportOpen(false);
                        void exportSvg();
                      }}
                    />
                  </div>
                )}
                <ToolButton title="Export" active={exportOpen} onClick={() => setExportOpen((o) => !o)}>
                  <Download className="h-4 w-4" />
                </ToolButton>
              </div>
            </>
          }
        />

        {picker && pickerChild && (
          <BayPicker
            anchor={worldAnchor(picker.point)}
            onDetach={() => setPicker(null)}
            name={pickerChild.name}
            terminals={pickerTerminals}
            canAutoBay={!!pickerBar}
            onPick={pickTerminal}
            onNewBay={pickNewBay}
            onDesign={() => openEdit(picker.instanceId)}
            onCancel={() => setPicker(null)}
          />
        )}
        {(tool === 'move' || tool === 'operate') && lineEditAt && editedLine && (
          <LinePopover
            key={editedLine.id}
            anchor={worldAnchor(lineEditAt)}
            onDetach={() => setLineEditAt(null)}
            line={editedLine}
            kinds={LINE_KINDS}
            onApply={applyLineEdit}
            towers={composite.towersOf(editedLine.id).map((t) => ({ id: t.id, name: t.name ?? t.id }))}
            onPickTower={(id) => selectTower(id)}
            readOnly={!editing}
            onClose={() => setLineEditAt(null)}
          />
        )}
        {(tool === 'move' || tool === 'tower' || tool === 'operate') &&
          editedTower &&
          editedTowerLayout &&
          towerActions &&
          !towerDrag.dragging &&
          towerPopoverOpen && (
            <TowerPopover
              key={`${editedTower.id}:${editedTower.name ?? ''}`}
              anchor={worldAnchor(editedTowerLayout.at)}
              onDetach={() => setSelectedTowerId(null)}
              tower={editedTower}
              circuits={towerCircuits}
              axis={editedTowerLayout.axis}
              {...towerActions}
              access={editing ? 'edit' : mode === 'move' ? 'layout' : 'read'}
              onClose={() => (tool === 'tower' ? setTowerPopoverOpen(false) : setSelectedTowerId(null))}
            />
          )}
        {tool === 'move' && editing && selectedLink && (
          <LinkPopover
            key={selectedLink.id}
            anchor={worldAnchor(selectedLink.at)}
            onDetach={() => setSelectedLink(null)}
            connectionId={selectedLink.id}
            linkCount={layout.links.length}
            onPromote={promoteSelectedLink}
            onPromoteAll={promoteAllLinks}
            onClose={() => setSelectedLink(null)}
          />
        )}
        {tidyAsk && <TidyPrompt lockedCount={lockedCount} onTidy={runTidy} onCancel={() => setTidyAsk(false)} />}
        {importing && (
          <ImportDialog
            existingNames={composite.allChildren().flatMap((c) => (c.resolved ? [c.resolved.meta.name] : []))}
            sizesOf={importSizes}
            onAppend={appendBatch}
            onOpen={openComposite}
            onCancel={() => setImporting(false)}
          />
        )}
        {openingCase && <PsseDialog engine={engine} onOpen={openComposite} onCancel={() => setOpeningCase(false)} />}
        {editor && (
          <SubstationDialog
            target={editor}
            composite={composite}
            onSave={onEditorSave}
            onCancel={() => setEditor(null)}
          />
        )}
        {/* The top column: the hint, then the legend under it on the right, so
            they never overlap. It stops above the toolbar (taller on phones,
            where its pills stack); only the bar and the legend catch clicks. */}
        <div className="pointer-events-none absolute inset-x-3 bottom-52 top-3 z-10 flex flex-col items-center gap-2 sm:bottom-32">
          <HintBar hint={topHint} />
          {tally && (
            <div className="pointer-events-auto flex min-h-0 max-w-full self-end">
              <AssetLegend tally={tally} onClose={() => setLegendOpen(false)} />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
