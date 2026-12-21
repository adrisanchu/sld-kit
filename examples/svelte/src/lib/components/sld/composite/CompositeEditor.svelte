<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    CompositeLayoutEngine,
    CompositeSerializer,
    CommandStack,
    LayoutEngine,
    AddChildCommand,
    RemoveChildCommand,
    TransformChildCommand,
    SetChildLabelCommand,
    SetLineNameCommand,
    DEFAULT_LINE_NAME_PLACEMENT,
    AddLineCommand,
    RemoveLineCommand,
    UpdateLineCommand,
    MoveTowersCommand,
    UpdateTowerCommand,
    BatchCommand,
    CompositeTower,
    addTowerOnLineCommand,
    attachLineToTowerCommand,
    detachLineFromTowerCommand,
    pinTowerCommand,
    removeTowerCommand,
    DiagramInstance,
    CompositeLine,
    chordFrame,
    lineChordFrame,
    relativeBends,
    newId,
    tallyComposite,
    type CompositeDocument,
    type Command,
    type Point,
    type ChildLayout,
    type ChordFrame,
    type CompositeLineLayout,
    type LineHandles,
    type LineVertexJson,
    type LineNamePlacement,
    type LabelAnchor,
    type Rect,
    type SearchHit,
    type FilterScopes,
    type FilterSelection,
    applyFilter,
    clearFacets,
    discoverFilterScopes,
    facetsHiding,
    filterVisibility,
    keepKnownFacets,
    scopeFacetList
  } from '@sld-kit/core';
  import { sldLibrary } from '$lib/stores/sldLibrary';
  import { sldEditorSettings } from '$lib/stores/sldEditorSettings';
  import {
    AssetLegend,
    CompositeCanvas,
    CompositeToolbar,
    FilterPanel,
    LocateBeacon,
    createDocStore,
    downloadText,
    slugify
  } from '@sld-kit/svelte';
  import ImportDiagramDialog from './ImportDiagramDialog.svelte';
  import DiagramLabelDialog from './DiagramLabelDialog.svelte';
  import LineNameDialog from './LineNameDialog.svelte';
  import * as Sheet from '$lib/components/ui/sheet';
  import {
    POSITION_TYPE_TOKENS,
    SLD_COMPOSITE_TOOLBAR_LABELS,
    SLD_EXPORT_LABELS,
    SLD_CHILD_NOT_FOUND,
    COMPACT_LAYOUT,
    voltageToken,
    SLD_VIEW_STYLE,
    SLD_LEGEND_CATEGORIES,
    SLD_LEGEND_TYPE_LABELS,
    SLD_ASSET_LEGEND_LABELS
  } from '$lib/components/sld/theme';
  import { commissioningResolver, commissioningCategory } from '$lib/components/sld/commissioning';
  import { lightScheme } from '$lib/sld/lightScheme';

  /**
   * Composition root of the composite ("diagram of diagrams") editor. A small
   * sibling of `SldEditor`: owns the `CommandStack<CompositeDocument>`,
   * single-child selection, the transient drag/rotate gesture state and the
   * import dialog. Commands are the only things that persist a mutation, so
   * undo/redo can never desync from the model.
   */
  export let doc: CompositeDocument;

  /**
   * Zoomed out, line texts (ratings, line names) grow to at least 11 px on
   * screen, each only as far as it can without touching its neighbours.
   */
  const TEXT_SCREEN_SIZE = { minPx: 11 };
  export let userRole: string = 'viewer';

  const stack = new CommandStack<CompositeDocument>();

  $: docStore = createDocStore(doc);
  // Hiding position labels compacts each child (and re-packs the composite).
  $: engine = new CompositeLayoutEngine(
    new LayoutEngine($sldEditorSettings.labelMode === 'all' ? undefined : COMPACT_LAYOUT)
  );
  $: fullLayout = engine.layout($docStore);

  // ── Layer filter: view state, never saved ─────────────────────────────────
  // The canvas gets `layout`: what the filter shows, hidden things keeping
  // their spots. Search and the filter itself see `fullLayout`, so they still
  // cover everything. The filter opens in a side sheet (the toolbar button
  // only reports the press: its `external` mode).
  // The facets come from the data, per kind of entity (core
  // `discoverFilterScopes`): diagrams by voltage, substation and their
  // `meta.data`; positions by type, state and data; lines by kind and data;
  // bus bars, connections and towers by data. A diagram facet hides diagrams,
  // any other hides its entities in place (a position takes its connections
  // and the lines on them), never the diagram. A pick in a facet that's gone
  // (a property nothing has any more) is dropped.
  let scopes: FilterScopes;
  $: scopes = discoverFilterScopes(fullLayout);
  let picks: FilterSelection = {};
  $: filter = keepKnownFacets(picks, scopeFacetList(scopes));
  let filterOpen = false;
  // Another composite in place of this one, other data: start unfiltered.
  const resetFilter = (_doc: CompositeDocument) => (picks = {});
  $: resetFilter(doc);
  $: hiding = filterVisibility(fullLayout, scopes, filter);
  $: visibleIds = hiding.children;
  $: layout = applyFilter(fullLayout, hiding);
  $: hiddenIds = visibleIds
    ? new Set(fullLayout.children.map((c) => c.instance.id).filter((id) => !visibleIds?.has(id)))
    : null;
  // The filter hid the selection: let go of it.
  $: if (visibleIds && selectedId && !visibleIds.has(selectedId)) selectedId = null;
  $: if (hiding.lines && selectedLineId && !layout.lines.some((l) => l.line.id === selectedLineId))
    selectedLineId = null;
  $: if (hiding.towers && selectedTowerId && hiding.towers.has(selectedTowerId)) selectedTowerId = null;
  // Asset legend: position counts over every resolved child, re-derived on each
  // mutation (import, delete, undo/redo) because it reads the store.
  $: tally = tallyComposite($docStore, { category: commissioningCategory });

  // Display toggles (shared with the single-diagram editor, persisted).
  $: childColorClass = (child: ChildLayout): string | null =>
    $sldEditorSettings.colorMode === 'by-voltage' ? voltageToken(child.instance.resolved?.meta.voltageKv) : null;
  // A manual line is a physical asset at one voltage: color it like a
  // connection when every anchored end shares the same voltage level.
  $: lineColorClass = (line: CompositeLineLayout): string | null => {
    if ($sldEditorSettings.colorMode !== 'by-voltage') return null;
    const volts = new Set<number | undefined>();
    for (const v of line.line.vertices) {
      if (v.kind === 'anchor') volts.add(doc.getChild(v.instanceId)?.resolved?.meta.voltageKv);
    }
    if (volts.size !== 1) return null;
    const kv = [...volts][0];
    return kv == null ? null : voltageToken(kv);
  };
  $: showPositionLabels = $sldEditorSettings.labelMode === 'all';
  $: showBusBarLabels = $sldEditorSettings.labelMode !== 'none';
  $: showConnectionLabels = $sldEditorSettings.labelMode !== 'none';

  let canvas: CompositeCanvas;
  let selectedId: string | null = null;

  // ── Search: the adapter's default pop-up in the toolbar ─────────────────────
  // A pick selects the diagram, flies there with its neighbours in view, and
  // once the camera lands, a beacon pulses around it.
  let beacon: { key: number; bounds: Rect } | null = null;
  let beaconTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(beaconTimer));
  function pickSearchHit(hit: SearchHit) {
    // Hidden by the filter: clear the facets that hide it first.
    const child = fullLayout.children.find((c) => c.instance.id === hit.instanceId);
    if (child && hiddenIds?.has(hit.instanceId))
      picks = clearFacets(filter, facetsHiding(child, scopes.diagram, filter));
    selectedId = hit.instanceId;
    selectedLineId = null;
    selectedLinkId = null;
    // A thin margin: `padding` is a fraction of the drawing's own size, so the
    // drawing fills ~3/4 of the screen, with its frame and name clear of the edge.
    canvas?.flyTo(hit.bounds, { durationMs: 450, padding: 0.15 });
    clearTimeout(beaconTimer);
    beaconTimer = setTimeout(() => (beacon = { key: Date.now(), bounds: hit.bounds }), 380);
  }
  let selectedLineId: string | null = null;
  let selectedLinkId: string | null = null;
  // A selected transmission tower: its panel renames, detaches, pins and
  // deletes it (Delete too; its lines stay), and it drags (see Towers below).
  let selectedTowerId: string | null = null;
  let importOpen = false;

  // ── Draw-line tool ──────────────────────────────────────────────────────────
  let drawActive = false;
  let draftVertices: LineVertexJson[] = [];
  let draftPoints: Point[] = [];
  // Connection dots a drawn/converted end can snap to (only computed while drawing).
  $: snapTargets = drawActive ? layout.snapTips : [];

  let canUndo = false;
  let canRedo = false;
  const unsubStack = stack.subscribe(() => {
    canUndo = stack.canUndo;
    canRedo = stack.canRedo;
  });
  onDestroy(unsubStack);

  $: canEdit = userRole !== 'viewer';
  $: hasSelection = selectedId !== null || selectedLineId !== null || selectedTowerId !== null;
  // Drop a tower that no longer exists (deleted, an undone add).
  $: if (selectedTowerId && !$docStore.getTower(selectedTowerId)) selectedTowerId = null;

  function run(cmd: Command<CompositeDocument>) {
    stack.execute(cmd, doc);
  }

  // ── Selection ──────────────────────────────────────────────────────────────
  function clearSelection() {
    selectedTowerId = null;
    selectedId = null;
    selectedLineId = null;
    selectedLinkId = null;
  }

  function handleLineDown(e: CustomEvent<{ id: string; event: PointerEvent }>) {
    if (towerMode) return towerOnLine(e.detail.id, e.detail.event);
    selectedLineId = e.detail.id;
    selectedId = null;
    selectedLinkId = null;
    selectedTowerId = null;
  }

  function handleLinkDown(e: CustomEvent<{ connectionId: string; event: PointerEvent }>) {
    selectedLinkId = e.detail.connectionId;
    selectedId = null;
    selectedLineId = null;
    selectedTowerId = null;
  }

  // ── Towers ─────────────────────────────────────────────────────────────────
  // Between two towers a route belongs to the towers: drag a tower to re-route
  // it (a riding one is pinned where it's dropped). Tower mode: click a line to
  // add a tower on it (carrying every circuit of a shared stretch), or, with a
  // tower selected, to attach the line to it. Drawing a line, click a tower to
  // pass it. An attached or passed line goes through the tower (core pins a
  // riding one where it's drawn).
  let towerMode = false;
  let towerDrag: { id: string; startClient: Point; from: Point; before: Point | null; moved: boolean } | null = null;
  let hint: string | null = null;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  function flash(text: string) {
    hint = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => (hint = null), 2500);
  }
  onDestroy(() => clearTimeout(hintTimer));

  $: selectedTower = selectedTowerId ? $docStore.getTower(selectedTowerId) : undefined;
  $: towerLines = selectedTower ? $docStore.linesThrough(selectedTower.id) : [];

  function toggleTowerMode() {
    towerMode = !towerMode;
    if (towerMode && drawActive) toggleDraw();
    if (!towerMode) selectedTowerId = null;
  }

  function nextTowerName(): string {
    let n = 0;
    for (const t of doc.allTowers()) {
      const m = /^T-(\d+)$/.exec(t.name ?? '');
      if (m) n = Math.max(n, Number(m[1]));
    }
    return `T-${n + 1}`;
  }

  /** Tower mode, a line clicked: attach it to the selected tower, or add a new tower on it. */
  function towerOnLine(lineId: string, event: PointerEvent) {
    if (!canEdit) return;
    const at = canvas.clientToSvg(event.clientX, event.clientY);
    if (selectedTowerId) {
      const cmd = attachLineToTowerCommand(doc, fullLayout, lineId, selectedTowerId, at);
      if (!cmd) return flash('That line already passes this tower');
      return run(cmd);
    }
    const tower = new CompositeTower(newId(), nextTowerName());
    const cmd = addTowerOnLineCommand(doc, fullLayout, lineId, tower, at);
    if (!cmd) return;
    run(cmd);
    selectedTowerId = tower.id;
  }

  function handleTowerDown(e: CustomEvent<{ id: string; event: PointerEvent }>) {
    const { id, event } = e.detail;
    const drawn = layout.towers?.find((t) => t.tower.id === id);
    if (!drawn) return;
    if (drawActive) {
      if (draftVertices.length === 0) return flash('Start the line on a feeder, then click towers to pass them');
      if (draftVertices.some((v) => v.kind === 'tower' && v.towerId === id))
        return flash('The line already passes this tower');
      draftPoints = [...draftPoints, drawn.at];
      draftVertices = [...draftVertices, { kind: 'tower', towerId: id }];
      return;
    }
    selectedTowerId = id;
    selectedId = null;
    selectedLineId = null;
    selectedLinkId = null;
    const tower = doc.getTower(id);
    if (!canEdit || !tower) return;
    if (tower.locked) return flash(`${tower.name ?? 'This tower'} is locked`);
    towerDrag = {
      id,
      startClient: { x: event.clientX, y: event.clientY },
      from: { ...(tower.position ?? drawn.at) },
      before: tower.position ? { ...tower.position } : null,
      moved: false
    };
    window.addEventListener('pointermove', onTowerDragMove);
    window.addEventListener('pointerup', onTowerDragUp);
  }

  function onTowerDragMove(e: PointerEvent) {
    if (!towerDrag) return;
    const p0 = canvas.clientToSvg(towerDrag.startClient.x, towerDrag.startClient.y);
    const p1 = canvas.clientToSvg(e.clientX, e.clientY);
    if (!towerDrag.moved && Math.hypot(p1.x - p0.x, p1.y - p0.y) < 2) return;
    towerDrag.moved = true;
    doc.setTowerPosition(towerDrag.id, { x: towerDrag.from.x + p1.x - p0.x, y: towerDrag.from.y + p1.y - p0.y });
  }

  function onTowerDragUp() {
    window.removeEventListener('pointermove', onTowerDragMove);
    window.removeEventListener('pointerup', onTowerDragUp);
    const drag = towerDrag;
    towerDrag = null;
    const after = drag?.moved ? doc.getTower(drag.id)?.position : undefined;
    if (!drag || !after) return;
    // Back to where it was, so the command is the one change (undo lets a riding tower ride again).
    doc.setTowerPosition(drag.id, drag.before ?? undefined);
    run(new MoveTowersCommand([{ id: drag.id, before: drag.before, after: { ...after } }]));
  }

  /** One undoable edit of the selected tower's own fields. */
  function updateTower(label: string, patch: Record<string, unknown>) {
    if (!selectedTower) return;
    const before = selectedTower.toJSON();
    run(new UpdateTowerCommand(label, before, { ...before, ...patch }));
  }

  function renameTower(e: Event) {
    const name = (e.currentTarget as HTMLInputElement).value.trim();
    if (name !== (selectedTower?.name ?? '')) updateTower('Rename tower', { name: name || undefined });
  }

  function togglePin() {
    if (!selectedTower) return;
    if (selectedTower.pinned) return updateTower('Unpin tower', { x: undefined, y: undefined, locked: undefined });
    const cmd = pinTowerCommand(doc, fullLayout, selectedTower.id);
    if (cmd) run(cmd);
  }

  function detachLine(lineId: string) {
    if (!selectedTowerId) return;
    const cmd = detachLineFromTowerCommand(doc, lineId, selectedTowerId);
    if (cmd) run(cmd);
  }

  // ── Diagram-name label ───────────────────────────────────────────────────────
  // Placement is edited from the toolbar: with a child selected, the name button
  // opens a dialog (dropdown of the six slots + a rotate-90° button). Every change
  // runs a SetChildLabelCommand against the live instance, so it stays undoable.
  let labelDialogOpen = false;

  $: labelChild = selectedId ? ($docStore.getChild(selectedId) ?? null) : null;

  function applyLabelPlacement(e: CustomEvent<{ anchor: LabelAnchor; direction: number }>) {
    if (!canEdit || !selectedId) return;
    const inst = doc.getChild(selectedId);
    if (!inst) return;
    run(
      new SetChildLabelCommand(
        selectedId,
        { anchor: inst.labelAnchor, direction: inst.labelDirection },
        { anchor: e.detail.anchor, direction: e.detail.direction }
      )
    );
  }

  // ── Line name ───────────────────────────────────────────────────────────────
  // The same toolbar button names a selected line. A selected auto-link has no
  // stored entity yet, so naming it *materializes* it: a straight manual line
  // anchored at both shared feeders, id = the shared connection id (one undo
  // step). Until a name is typed, a link's placement edits stay a local draft.
  let lineDialogOpen = false;
  let linkDraftPlacement: LineNamePlacement | undefined;

  $: nameLine = selectedLineId ? ($docStore.getLine(selectedLineId) ?? null) : null;
  $: if (!selectedLinkId) linkDraftPlacement = undefined;
  $: if (!selectedLineId && !selectedLinkId) lineDialogOpen = false;

  function openNameEditor() {
    if (selectedId) labelDialogOpen = true;
    else if (selectedLineId || selectedLinkId) lineDialogOpen = true;
  }

  function applyLineName(e: CustomEvent<{ name: string; placement: LineNamePlacement }>) {
    if (!canEdit) return;
    const { name, placement } = e.detail;
    if (selectedLineId) {
      const line = doc.getLine(selectedLineId);
      if (!line) return;
      run(
        new SetLineNameCommand(
          line.id,
          { name: line.name, placement: line.namePlacement },
          { name: name || undefined, placement }
        )
      );
      return;
    }
    if (!selectedLinkId) return;
    if (!name) {
      linkDraftPlacement = placement;
      return;
    }
    const link = layout.links.find((l) => l.connectionId === selectedLinkId);
    if (!link) return;
    const line = CompositeLine.fromLink(link, {
      // The shared id is the line's identity — unless a line already took it.
      id: doc.getLine(link.connectionId) ? newId() : link.connectionId,
      name,
      namePlacement: placement
    });
    run(new AddLineCommand(line));
    selectedLinkId = null;
    selectedLineId = line.id;
  }

  // ── Drag-move ──────────────────────────────────────────────────────────────
  let drag: {
    id: string;
    startClient: { x: number; y: number };
    before: { x: number; y: number; angleDeg: number };
    moved: boolean;
  } | null = null;

  function handleChildDown(e: CustomEvent<{ id: string; event: PointerEvent }>) {
    const { id, event } = e.detail;
    // The topmost child's capture rect is hit first (later = higher z-order),
    // so selection picks the top diagram for free.
    selectedId = id;
    selectedLineId = null;
    selectedLinkId = null;
    selectedTowerId = null;
    if (!canEdit) return;
    const inst = doc.getChild(id);
    if (!inst) return;
    drag = {
      id,
      startClient: { x: event.clientX, y: event.clientY },
      before: { x: inst.x, y: inst.y, angleDeg: inst.angleDeg },
      moved: false
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
  }

  function onDragMove(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.startClient.x;
    const dy = e.clientY - drag.startClient.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    // Client delta → svg delta via two mapped points (accounts for zoom).
    const p0 = canvas.clientToSvg(drag.startClient.x, drag.startClient.y);
    const p1 = canvas.clientToSvg(e.clientX, e.clientY);
    doc.setChildTransform(drag.id, drag.before.x + (p1.x - p0.x), drag.before.y + (p1.y - p0.y), drag.before.angleDeg);
  }

  function onDragUp() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    if (drag?.moved) {
      const inst = doc.getChild(drag.id);
      if (inst) {
        run(
          new TransformChildCommand('Move diagram', drag.id, drag.before, {
            x: inst.x,
            y: inst.y,
            angleDeg: inst.angleDeg
          })
        );
      }
    }
    drag = null;
  }

  // ── Rotate ─────────────────────────────────────────────────────────────────
  let rotate: {
    id: string;
    center: Point;
    startPointerAngle: number;
    before: { x: number; y: number; angleDeg: number };
    moved: boolean;
  } | null = null;

  function angleDeg(from: Point, to: Point): number {
    return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  }

  function handleRotateStart(e: CustomEvent<{ event: PointerEvent }>) {
    if (!canEdit || !selectedId) return;
    const child = layout.children.find((c) => c.instance.id === selectedId);
    const inst = doc.getChild(selectedId);
    if (!child || !inst) return;
    const c = child.worldCorners;
    const center = {
      x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4,
      y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4
    };
    const pt = canvas.clientToSvg(e.detail.event.clientX, e.detail.event.clientY);
    rotate = {
      id: selectedId,
      center,
      startPointerAngle: angleDeg(center, pt),
      before: { x: inst.x, y: inst.y, angleDeg: inst.angleDeg },
      moved: false
    };
    window.addEventListener('pointermove', onRotateMove);
    window.addEventListener('pointerup', onRotateUp);
  }

  function onRotateMove(e: PointerEvent) {
    if (!rotate) return;
    rotate.moved = true;
    const pt = canvas.clientToSvg(e.clientX, e.clientY);
    let angle = rotate.before.angleDeg + (angleDeg(rotate.center, pt) - rotate.startPointerAngle);
    if (e.shiftKey) angle = Math.round(angle / 15) * 15;
    doc.setChildTransform(rotate.id, rotate.before.x, rotate.before.y, angle);
  }

  function onRotateUp() {
    window.removeEventListener('pointermove', onRotateMove);
    window.removeEventListener('pointerup', onRotateUp);
    if (rotate?.moved) {
      const inst = doc.getChild(rotate.id);
      if (inst) {
        run(
          new TransformChildCommand('Rotate diagram', rotate.id, rotate.before, {
            x: inst.x,
            y: inst.y,
            angleDeg: inst.angleDeg
          })
        );
      }
    }
    rotate = null;
  }

  // ── Relative bends ─────────────────────────────────────────────────────────
  // Free bends are stored relative to a line's two anchored ends (a `rel` vertex),
  // so they follow the endpoints when a child moves or the layout config changes
  // (e.g. label-mode compaction) instead of freezing in absolute pixels. All the
  // pointer maths below works in world coords; we convert to/from `rel` only at
  // the anchor chord, using the same helper the core layout engine resolves with.

  /** The live layout of a line already in the doc, with its vertices' world points (`handles`). */
  function resolvedLine(id: string): (CompositeLineLayout & { handles: LineHandles }) | null {
    const rl = layout.lines.find((l) => l.line.id === id);
    return rl?.handles ? (rl as CompositeLineLayout & { handles: LineHandles }) : null;
  }

  // One-time upgrade on open: rewrite any legacy absolute (`point`) bends on lines
  // that have an anchor chord to relative bends, so seeded/imported lines follow
  // their endpoints too (children resolve before mount; the route autosaves the
  // result). Idempotent — lines already `rel`, or without two anchors, are left.
  onMount(() => {
    for (const line of doc.allLines()) {
      if (!line.vertices.some((v) => v.kind === 'point')) continue;
      const rl = resolvedLine(line.id);
      if (!rl || !lineChordFrame(line.vertices, rl.handles.vertices)) continue;
      doc.setLineVertices(line.id, relativeBends(line.vertices, rl.handles.vertices));
    }
  });

  // ── Draw line ────────────────────────────────────────────────────────────
  function toggleDraw() {
    drawActive = !drawActive;
    if (drawActive) towerMode = false;
    draftVertices = [];
    draftPoints = [];
    clearSelection();
  }

  function handleCanvasPoint(
    e: CustomEvent<{ point: Point; snap: { instanceId: string; connectionId: string } | null }>
  ) {
    if (!drawActive) return;
    const { point, snap } = e.detail;
    draftPoints = [...draftPoints, point];
    draftVertices = [
      ...draftVertices,
      snap
        ? { kind: 'anchor', instanceId: snap.instanceId, connectionId: snap.connectionId }
        : { kind: 'point', x: point.x, y: point.y }
    ];
  }

  function sameVertex(a: LineVertexJson, b: LineVertexJson): boolean {
    if (a.kind !== b.kind) return false;
    return a.kind === 'point' && b.kind === 'point'
      ? a.x === b.x && a.y === b.y
      : a.kind === 'anchor' && b.kind === 'anchor'
        ? a.instanceId === b.instanceId && a.connectionId === b.connectionId
        : a.kind === 'tower' && b.kind === 'tower'
          ? a.towerId === b.towerId
          : false;
  }

  function handleDrawCommit() {
    // The double-click that finishes drawing also fires two clicks at the same
    // spot; collapse consecutive duplicate vertices before committing. `draftPoints`
    // holds each vertex's world position (1:1 with `draftVertices`), so filter both
    // in lockstep to keep them aligned for `relativeBends`.
    const keep = draftVertices
      .map((_, i) => i)
      .filter((i) => i === 0 || !sameVertex(draftVertices[i], draftVertices[i - 1]));
    const vertices = keep.map((i) => draftVertices[i]);
    const points = keep.map((i) => draftPoints[i]);
    // A line passes a tower, never ends on one: keep drawing to its far end.
    if (vertices[vertices.length - 1]?.kind === 'tower') return;
    if (vertices.length >= 2) {
      const line = new CompositeLine(newId(), relativeBends(vertices, points));
      // A riding tower the line passes is pinned where it's drawn, so the line goes through it.
      const pins = vertices.flatMap((v) =>
        v.kind === 'tower' ? (pinTowerCommand(doc, fullLayout, v.towerId) ?? []) : []
      );
      const add = new AddLineCommand(line);
      run(pins.length ? new BatchCommand('Add line', [...pins, add]) : add);
      selectedLineId = line.id;
      selectedId = null;
    }
    drawActive = false;
    draftVertices = [];
    draftPoints = [];
  }

  /** Convert the selected auto-link into an editable manual line (with one bend to drag). */
  function convertSelectedLink() {
    const link = layout.links.find((l) => l.connectionId === selectedLinkId);
    if (!link) return;
    const mid = { x: (link.a.point.x + link.b.point.x) / 2, y: (link.a.point.y + link.b.point.y) / 2 };
    // Store the bend relative to the two anchored ends (t=0.5, n=0), so it stays
    // centred as the diagrams move or compact instead of freezing in place.
    const frame = chordFrame(link.a.point, link.b.point);
    const bend: LineVertexJson = frame ? { kind: 'rel', ...frame.toRel(mid) } : { kind: 'point', x: mid.x, y: mid.y };
    const line = new CompositeLine(newId(), [
      { kind: 'anchor', instanceId: link.a.instanceId, connectionId: link.connectionId },
      bend,
      { kind: 'anchor', instanceId: link.b.instanceId, connectionId: link.connectionId }
    ]);
    run(new AddLineCommand(line));
    selectedLinkId = null;
    selectedLineId = line.id;
  }

  // ── Line vertex drag / add ─────────────────────────────────────────────────
  // `base` is what the drag deltas apply to (vertices at gesture start);
  // `commitBefore` is what undo restores (pre-insert when adding a bend, so the
  // whole add-and-position gesture is a single undoable step).
  let lineDrag: {
    id: string;
    index: number;
    startClient: { x: number; y: number };
    // World position of the dragged bend at gesture start, plus the anchor chord
    // it's expressed against, so deltas apply in world space and convert to `rel`.
    startWorld: Point;
    frame: ChordFrame | null;
    base: LineVertexJson[];
    commitBefore: LineVertexJson[];
    moved: boolean;
    added: boolean;
    label: string;
  } | null = null;

  function handleLineVertexDown(e: CustomEvent<{ id: string; index: number; event: PointerEvent }>) {
    if (!canEdit) return;
    const { id, index, event } = e.detail;
    const line = doc.getLine(id);
    const rl = resolvedLine(id);
    // Handles only render when every vertex resolves, so `rl` is present here.
    if (!line || !rl) return;
    const snapshot = line.vertices.map((v) => ({ ...v }));
    lineDrag = {
      id,
      index,
      startClient: { x: event.clientX, y: event.clientY },
      startWorld: rl.handles.vertices[index],
      frame: lineChordFrame(line.vertices, rl.handles.vertices),
      base: snapshot,
      commitBefore: snapshot,
      moved: false,
      added: false,
      label: 'Move line vertex'
    };
    window.addEventListener('pointermove', onLineVertexMove);
    window.addEventListener('pointerup', onLineVertexUp);
  }

  /** Insert a new bend at a segment midpoint, then drag it — one undoable step. */
  function handleLineSegmentDown(e: CustomEvent<{ id: string; index: number; point: Point; event: PointerEvent }>) {
    if (!canEdit) return;
    const { id, index, point, event } = e.detail;
    const line = doc.getLine(id);
    const rl = resolvedLine(id);
    if (!line || !rl) return;
    // Keep the line selected so the new dot is visibly part of the selection.
    selectedLineId = id;
    selectedId = null;
    selectedLinkId = null;
    const commitBefore = line.vertices.map((v) => ({ ...v }));
    // A new bend is a free `point`, never an anchor, so the anchor chord is
    // unchanged by the insert — the pre-insert frame stays valid.
    const frame = lineChordFrame(line.vertices, rl.handles.vertices);
    const inserted: LineVertexJson = frame
      ? { kind: 'rel', ...frame.toRel(point) }
      : { kind: 'point', x: point.x, y: point.y };
    const base = [...commitBefore.slice(0, index + 1), inserted, ...commitBefore.slice(index + 1)];
    doc.setLineVertices(
      id,
      base.map((v) => ({ ...v }))
    ); // transient insert
    lineDrag = {
      id,
      index: index + 1,
      startClient: { x: event.clientX, y: event.clientY },
      startWorld: { x: point.x, y: point.y },
      frame,
      base,
      commitBefore,
      moved: false,
      added: true,
      label: 'Add line vertex'
    };
    window.addEventListener('pointermove', onLineVertexMove);
    window.addEventListener('pointerup', onLineVertexUp);
  }

  function onLineVertexMove(e: PointerEvent) {
    if (!lineDrag) return;
    const dx = e.clientX - lineDrag.startClient.x;
    const dy = e.clientY - lineDrag.startClient.y;
    if (!lineDrag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    lineDrag.moved = true;
    const p0 = canvas.clientToSvg(lineDrag.startClient.x, lineDrag.startClient.y);
    const p1 = canvas.clientToSvg(e.clientX, e.clientY);
    const world = { x: lineDrag.startWorld.x + (p1.x - p0.x), y: lineDrag.startWorld.y + (p1.y - p0.y) };
    // Store as `rel` when the line has an anchor chord, else fall back to absolute.
    const bend: LineVertexJson = lineDrag.frame
      ? { kind: 'rel', ...lineDrag.frame.toRel(world) }
      : { kind: 'point', x: world.x, y: world.y };
    const next = lineDrag.base.map((v, i) => (i === lineDrag!.index ? bend : v));
    doc.setLineVertices(lineDrag.id, next);
  }

  function onLineVertexUp() {
    window.removeEventListener('pointermove', onLineVertexMove);
    window.removeEventListener('pointerup', onLineVertexUp);
    // Commit when the vertex actually moved, or a bend was added (even if not dragged).
    if (lineDrag && (lineDrag.moved || lineDrag.added)) {
      const line = doc.getLine(lineDrag.id);
      if (line) run(new UpdateLineCommand(lineDrag.label, lineDrag.id, lineDrag.commitBefore, line.vertices));
    }
    lineDrag = null;
  }

  /** Delete an intermediate bend (a free `point` vertex), keeping the line valid (≥ 2 vertices). */
  function handleLineVertexDelete(e: CustomEvent<{ id: string; index: number }>) {
    if (!canEdit) return;
    const { id, index } = e.detail;
    const line = doc.getLine(id);
    const kind = line?.vertices[index]?.kind;
    if (!line || (kind !== 'point' && kind !== 'rel') || line.vertices.length <= 2) return;
    const before = line.vertices.map((v) => ({ ...v }));
    const after = before.filter((_, i) => i !== index);
    run(new UpdateLineCommand('Delete line vertex', id, before, after));
    selectedLineId = id;
  }

  onDestroy(() => {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointermove', onRotateMove);
    window.removeEventListener('pointerup', onRotateUp);
    window.removeEventListener('pointermove', onLineVertexMove);
    window.removeEventListener('pointerup', onLineVertexUp);
  });

  // ── Import ─────────────────────────────────────────────────────────────────
  function handleImport(e: CustomEvent<{ libraryId: string }>) {
    const b = layout.bounds;
    const hasContent = b.width > 0 || b.height > 0;
    const spawnX = hasContent ? b.x + b.width + 80 : 0;
    const spawnY = hasContent ? b.y : 0;
    const inst = new DiagramInstance(newId(), e.detail.libraryId, spawnX, spawnY, 0);
    inst.resolve(sldLibrary.resolver);
    run(new AddChildCommand(inst));
    selectedId = inst.id;
  }

  // ── Delete ─────────────────────────────────────────────────────────────────
  function deleteSelection() {
    if (selectedTowerId) {
      const cmd = removeTowerCommand(doc, selectedTowerId);
      if (cmd) run(cmd);
      selectedTowerId = null;
      return;
    }
    if (selectedLineId) {
      run(new RemoveLineCommand(selectedLineId));
      selectedLineId = null;
      return;
    }
    if (!selectedId) return;
    run(new RemoveChildCommand(selectedId));
    selectedId = null;
  }

  // ── Export ─────────────────────────────────────────────────────────────────
  function exportJson() {
    const json = JSON.stringify(CompositeSerializer.toJSON(doc), null, 2);
    downloadText(`${slugify(doc.meta.name)}.composite.json`, json, 'application/json');
  }

  async function exportSvg() {
    // A PowerPoint-safe snapshot of what the canvas shows, in the light scheme.
    const svg = await canvas.exportSvg({ beforeSnapshot: lightScheme });
    downloadText(`${slugify(doc.meta.name)}.composite.svg`, svg, 'image/svg+xml');
  }

  // ── Keyboard ───────────────────────────────────────────────────────────────
  function handleKeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    )
      return;

    if (e.key === 'Escape') {
      if (drawActive) {
        drawActive = false;
        draftVertices = [];
        draftPoints = [];
      } else if (towerMode && !selectedTowerId) {
        towerMode = false;
      } else {
        clearSelection();
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && canEdit) {
      e.preventDefault();
      deleteSelection();
    } else if (e.shiftKey && e.code === 'Digit1') {
      e.preventDefault();
      canvas?.zoomToFit();
    }
  }
</script>

<svelte:window on:keydown={handleKeydown} />

<div class="relative h-full w-full overflow-hidden bg-background">
  <CompositeCanvas
    bind:this={canvas}
    {layout}
    {selectedId}
    {selectedLineId}
    {selectedLinkId}
    {selectedTowerId}
    drawMode={drawActive}
    {snapTargets}
    {draftPoints}
    interactive={canEdit}
    tokens={POSITION_TYPE_TOKENS}
    {childColorClass}
    {lineColorClass}
    formatResolver={commissioningResolver}
    style={SLD_VIEW_STYLE}
    {showPositionLabels}
    {showBusBarLabels}
    {showConnectionLabels}
    textScreenSize={TEXT_SCREEN_SIZE}
    notFoundLabel={SLD_CHILD_NOT_FOUND}
    on:childdown={handleChildDown}
    on:rotatestart={handleRotateStart}
    on:clearselection={clearSelection}
    on:linedown={handleLineDown}
    on:linkdown={handleLinkDown}
    on:towerdown={handleTowerDown}
    on:linevertexdown={handleLineVertexDown}
    on:linesegmentdown={handleLineSegmentDown}
    on:linevertexdelete={handleLineVertexDelete}
    on:canvaspoint={handleCanvasPoint}
    on:drawcommit={handleDrawCommit}
  >
    {#if beacon}
      {#key beacon.key}
        <LocateBeacon bounds={beacon.bounds} on:done={() => (beacon = null)} />
      {/key}
    {/if}
  </CompositeCanvas>

  {#if canEdit && selectedLinkId}
    <!-- Contextual action: turn the selected auto-link into an editable manual line. -->
    <div class="absolute left-1/2 top-6 z-10 -translate-x-1/2">
      <div class="flex gap-2">
        <button
          class="rounded-full border border-border bg-background/90 px-4 py-1.5 text-sm font-medium shadow-lg backdrop-blur-sm hover:bg-accent"
          on:click={() => (lineDialogOpen = true)}
        >
          Name this line
        </button>
        <button
          class="rounded-full border border-border bg-background/90 px-4 py-1.5 text-sm font-medium shadow-lg backdrop-blur-sm hover:bg-accent"
          on:click={convertSelectedLink}
        >
          Draw this link manually
        </button>
      </div>
    </div>
  {/if}

  {#if canEdit}
    <!-- Towers: a mode for adding and attaching them, a hint, and the selected tower's panel. -->
    <div class="absolute right-4 top-4 z-10 flex w-64 flex-col items-end gap-2 text-sm">
      <button
        class="select-none rounded-full border border-border px-4 py-1.5 font-medium shadow-lg backdrop-blur-sm {towerMode
          ? 'bg-primary text-primary-foreground'
          : 'bg-background/90 hover:bg-accent'}"
        aria-pressed={towerMode}
        title="Towers: click a line to add a tower on it; select a tower, then click lines to attach them"
        on:click={toggleTowerMode}
      >
        Tower mode
      </button>
      {#if hint || towerMode}
        <p class="rounded-md bg-background/90 px-3 py-1.5 text-xs text-muted-foreground shadow backdrop-blur-sm">
          {hint ??
            (selectedTower
              ? `Click a line to attach it to ${selectedTower.name ?? 'the tower'} · drag the tower to re-route`
              : 'Click a line to add a tower on it · click a tower to select it · Esc to stop')}
        </p>
      {/if}
      {#if selectedTower}
        <div class="w-full space-y-3 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur-sm">
          <div class="text-xs text-muted-foreground">
            Tower · {selectedTower.pinned ? 'pinned' : 'rides its lines'}
          </div>
          <label class="block space-y-1">
            <span class="text-xs text-muted-foreground">Code</span>
            {#key selectedTower.id + (selectedTower.name ?? '')}
              <input
                class="w-full rounded-md border border-border bg-background px-2 py-1"
                value={selectedTower.name ?? ''}
                placeholder="e.g. T-32"
                on:change={renameTower}
              />
            {/key}
          </label>
          <div class="space-y-1">
            <div class="text-xs text-muted-foreground">
              Carries {towerLines.length}
              {towerLines.length === 1 ? 'circuit' : 'circuits'}
            </div>
            {#each towerLines as line (line.id)}
              <div class="flex items-center justify-between gap-2">
                <span class="truncate">{line.name ?? 'Unnamed line'}</span>
                <button
                  class="text-xs text-muted-foreground hover:text-foreground"
                  title="Detach this line from the tower"
                  on:click={() => detachLine(line.id)}>Detach</button
                >
              </div>
            {/each}
          </div>
          <div class="flex gap-2">
            <button
              class="flex-1 rounded-md border border-border px-2 py-1 hover:bg-accent disabled:opacity-50"
              disabled={selectedTower.locked}
              on:click={togglePin}>{selectedTower.pinned ? 'Unpin' : 'Pin here'}</button
            >
            <button
              class="flex-1 rounded-md border border-border px-2 py-1 text-destructive hover:bg-accent"
              on:click={deleteSelection}>Delete</button
            >
          </div>
        </div>
      {/if}
    </div>
  {/if}

  {#if $sldEditorSettings.showLegend}
    <!-- Pinned top-left (the link chip is top-centre); scrolls when taller than the canvas. -->
    <div class="absolute left-4 top-4 z-10 flex max-h-[calc(100%-7rem)] max-w-[calc(100%-2rem)]">
      <AssetLegend
        {tally}
        tokens={POSITION_TYPE_TOKENS}
        typeLabels={SLD_LEGEND_TYPE_LABELS}
        categories={SLD_LEGEND_CATEGORIES}
        labels={SLD_ASSET_LEGEND_LABELS}
        style={SLD_VIEW_STYLE}
        on:close={() => sldEditorSettings.update((s) => ({ ...s, showLegend: false }))}
      />
    </div>
  {/if}

  <CompositeToolbar
    {userRole}
    {canUndo}
    {canRedo}
    {hasSelection}
    childSelected={selectedId !== null}
    lineSelected={selectedLineId !== null || selectedLinkId !== null}
    {drawActive}
    colorMode={$sldEditorSettings.colorMode}
    labelMode={$sldEditorSettings.labelMode}
    legendOpen={$sldEditorSettings.showLegend}
    labels={SLD_COMPOSITE_TOOLBAR_LABELS}
    exportLabels={SLD_EXPORT_LABELS}
    search={{ layout: fullLayout, hiddenIds }}
    filter={{ layout: fullLayout, scopes, value: filter, external: true, active: filterOpen }}
    on:filteropen={() => (filterOpen = !filterOpen)}
    on:searchpick={(e) => pickSearchHit(e.detail)}
    on:import={() => (importOpen = true)}
    on:drawline={toggleDraw}
    on:delete={deleteSelection}
    on:editlabel={openNameEditor}
    on:undo={() => stack.undo(doc)}
    on:redo={() => stack.redo(doc)}
    on:fit={() => canvas?.zoomToFit()}
    on:exportJson={exportJson}
    on:exportSvg={exportSvg}
    on:setcolormode={(e) => sldEditorSettings.update((s) => ({ ...s, colorMode: e.detail }))}
    on:setlabelmode={(e) => sldEditorSettings.update((s) => ({ ...s, labelMode: e.detail }))}
    on:togglelegend={() => sldEditorSettings.update((s) => ({ ...s, showLegend: !s.showLegend }))}
  />
</div>

<ImportDiagramDialog bind:open={importOpen} on:import={handleImport} />

<!-- The layer filter, as a side sheet: the adapter's FilterPanel, unframed. -->
<Sheet.Root bind:open={filterOpen}>
  <Sheet.Content side="right" class="flex w-80 flex-col gap-0 p-0 sm:max-w-sm">
    <Sheet.Header class="space-y-1 border-b border-border p-4 pr-10">
      <Sheet.Title>Layers</Sheet.Title>
      <Sheet.Description
        >Show only the diagrams, positions, lines… that match. Nothing moves, and nothing is saved.</Sheet.Description
      >
    </Sheet.Header>
    <div class="min-h-0 flex-1">
      <FilterPanel layout={fullLayout} {scopes} value={filter} framed={false} on:change={(e) => (picks = e.detail)} />
    </div>
  </Sheet.Content>
</Sheet.Root>

{#if labelChild}
  <DiagramLabelDialog
    bind:open={labelDialogOpen}
    name={labelChild.resolved?.meta.name ?? labelChild.libraryId}
    anchor={labelChild.labelAnchor}
    direction={labelChild.labelDirection}
    on:change={applyLabelPlacement}
  />
{/if}

{#if nameLine || selectedLinkId}
  <LineNameDialog
    bind:open={lineDialogOpen}
    lineId={nameLine?.id ?? selectedLinkId ?? ''}
    name={nameLine?.name ?? ''}
    placement={nameLine?.namePlacement ?? linkDraftPlacement ?? DEFAULT_LINE_NAME_PLACEMENT}
    on:change={applyLineName}
  />
{/if}
