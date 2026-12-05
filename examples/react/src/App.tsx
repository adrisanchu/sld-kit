import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AddBusBarCommand,
  AddLaneCommand,
  AddPositionCommand,
  BusBar,
  CommandStack,
  DeleteElementsCommand,
  Grid,
  LayoutEngine,
  Position,
  RemoveLaneCommand,
  Serializer,
  SldDocument,
  SnapshotCommand,
  laneRemovalBlocker,
  nextPositionLabel,
  type Cell,
  type Command,
  type DiagramLayout,
  type Point,
  type PositionType
} from '@sld-kit/core';
import {
  GhostPreview,
  GridOverlay,
  LaneActionChip,
  LaneOverlay,
  SldCanvas,
  SldToolbar,
  downloadText,
  slugify,
  useCommandStack,
  useSldDocument,
  type ColorMode,
  type LabelMode,
  type Lane,
  type SldCanvasHandle,
  type SldTool
} from '@sld-kit/react';
import { Moon, Sun } from 'lucide-react';
import { buildExample400 } from './fixture';
import { Overview } from './Overview';

/** Map the toolbar's label-visibility mode to the canvas's three toggles. */
const LABELS: Record<LabelMode, { pos: boolean; conn: boolean; bar: boolean }> = {
  all: { pos: true, conn: true, bar: true },
  topology: { pos: false, conn: true, bar: true },
  none: { pos: false, conn: false, bar: false }
};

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

/**
 * Where a selected lane's chip attaches, in world units (as the Svelte
 * editor): a column at the top-centre of its first cell, a row at the right
 * edge of its handle (`LaneOverlay` draws it 34 px left of the grid).
 */
function laneChipAnchor(layout: DiagramLayout, lane: Lane): Point | null {
  if (lane.kind === 'col') {
    if (lane.index >= layout.cols) return null;
    const cell = layout.cellRect({ row: 0, col: lane.index });
    return { x: cell.x + cell.width / 2, y: cell.y };
  }
  if (lane.index >= layout.rows) return null;
  const cell = layout.cellRect({ row: lane.index, col: 0 });
  return { x: cell.x - 34, y: cell.y + cell.height / 2 };
}

/** The chip's tooltip when its lane can't be deleted (core `laneRemovalBlocker`). */
function laneDeleteTooltip(doc: SldDocument, lane: Lane): string {
  const noun = lane.kind === 'col' ? 'column' : 'row';
  switch (laneRemovalBlocker(doc, lane.kind, lane.index)) {
    case 'last':
      return `The grid must keep at least one ${noun}`;
    case 'bar':
      return 'Delete the bus bar first';
    case 'occupied':
      return `Cannot delete: the ${noun} contains positions`;
    default:
      return '';
  }
}

/**
 * Voltage bucket → the `sld-volt-*` class the app's CSS maps to `--sld-pos`.
 * Each band snaps to its nearest standard level (400/220/132/66 kV).
 */
function voltageClass(kv: number | undefined): string {
  if (kv == null) return 'sld-volt-unknown';
  if (kv >= 300) return 'sld-volt-400';
  if (kv >= 200) return 'sld-volt-220';
  if (kv >= 100) return 'sld-volt-132';
  if (kv >= 50) return 'sld-volt-66';
  return 'sld-volt-unknown';
}

export default function App() {
  // The document and the stack are stable for the life of the editor; every
  // mutation goes through a Command so undo/redo can never desync.
  const [doc] = useState(buildExample400);
  const [stack] = useState(() => new CommandStack());

  // The document mutates in place, so a version counter — not its identity —
  // is what tells React to re-derive.
  const version = useSldDocument(doc);
  const { canUndo, canRedo } = useCommandStack(stack);

  const engine = useMemo(() => new LayoutEngine(), []);
  // `version` is the load-bearing dep here and in the callbacks below: `doc`
  // mutates in place, so only the counter tells React to recompute. eslint's
  // exhaustive-deps rule can't see that.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => engine.layout(doc), [engine, doc, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const grid = useMemo(() => new Grid(doc), [doc, version]);

  const canvasRef = useRef<SldCanvasHandle>(null);

  const [tool, setTool] = useState<SldTool>('select');
  const [positionType, setPositionType] = useState<PositionType>('line');
  const [colorMode, setColorMode] = useState<ColorMode>('by-type');
  const [labelMode, setLabelMode] = useState<LabelMode>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedLane, setSelectedLane] = useState<Lane | null>(null);
  const [ghost, setGhost] = useState<{ cell: Cell; valid: boolean } | null>(null);
  const [boundary, setBoundary] = useState<number | null>(null);
  const [dark, setDark] = useState(false);
  const [view, setView] = useState<'single' | 'overview'>('single');

  const run = useCallback((cmd: Command) => stack.execute(cmd, doc), [stack, doc]);

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
  };

  const chooseTool = (t: SldTool) => {
    setTool(t);
    setGhost(null);
    setBoundary(null);
    if (t !== 'select') setSelectedLane(null); // lanes are picked in select only
  };

  // Undo / redo can shrink the grid past the selected lane: let go of it.
  useEffect(() => {
    if (!selectedLane) return;
    const size = selectedLane.kind === 'col' ? doc.grid.cols : doc.grid.rows;
    if (selectedLane.index >= size) setSelectedLane(null);
  }, [doc, version, selectedLane]);

  // The lane chip sits over the canvas in screen px: re-place it as the view
  // pans / zooms (only while one is shown, so panning stays render-free).
  const mainRef = useRef<HTMLElement>(null);
  const [, setViewTick] = useState(0);
  const followView = useCallback(() => setViewTick((t) => t + 1), []);

  const handleSelect = useCallback(({ id, shiftKey }: { id: string; shiftKey: boolean }) => {
    setSelectedLane(null);
    setSelectedIds((prev) => {
      if (!shiftKey) return new Set([id]);
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /** Nearest row-boundary index to a y, for the bus-bar insertion tool. */
  const nearestBoundary = useCallback(
    (y: number) => {
      let best = 0;
      let bestDist = Infinity;
      for (let at = 0; at <= layout.rows; at++) {
        const d = Math.abs(y - layout.rowBoundaryY(at));
        if (d < bestDist) {
          bestDist = d;
          best = at;
        }
      }
      return best;
    },
    [layout]
  );

  const handleCanvasMove = useCallback(
    ({ point }: { point: Point }) => {
      if (tool === 'position') {
        const cell = layout.cellAt(point);
        setGhost(cell && layout.rowKind(cell.row) === 'slots' ? { cell, valid: grid.isFree(cell) } : null);
      } else if (tool === 'busbar') {
        setBoundary(nearestBoundary(point.y));
      }
    },
    [tool, layout, grid, nearestBoundary]
  );

  const handleCanvasDown = useCallback(
    ({ point }: { point: Point }) => {
      if (tool === 'position') {
        const cell = layout.cellAt(point);
        if (cell && grid.isFree(cell)) {
          run(
            new AddPositionCommand(
              Position.of({
                label: nextPositionLabel(doc, positionType),
                type: positionType,
                row: cell.row,
                col: cell.col
              })
            )
          );
        }
      } else if (tool === 'busbar') {
        const at = nearestBoundary(point.y);
        run(new AddBusBarCommand(BusBar.of({ row: at }), at));
      }
      // 'connection' is deferred: it needs multi-step source→target endpoint
      // picking and the ExternalAssetPopover flow (editor orchestration).
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tool, layout, grid, doc, version, positionType, nearestBoundary, run]
  );

  /** Delete the selected lane (when it can go) or the selected elements, as one undoable step. */
  const deleteSelection = () => {
    if (selectedLane) {
      if (laneRemovalBlocker(doc, selectedLane.kind, selectedLane.index)) return;
      run(new RemoveLaneCommand(selectedLane.kind, selectedLane.index));
      setSelectedLane(null);
      return;
    }
    if (selectedIds.size === 0) return;
    run(new DeleteElementsCommand([...selectedIds]));
    setSelectedIds(new Set());
  };
  const deleteRef = useRef(deleteSelection);
  deleteRef.current = deleteSelection;

  // Delete / Backspace removes the selection; Escape lets go of it (the lane first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') deleteRef.current();
      if (e.key === 'Escape') {
        if (selectedLane) setSelectedLane(null);
        else setSelectedIds(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedLane]);

  const resetGrid = ({ rows, cols }: { rows: number; cols: number }) => {
    const before = Serializer.toJSON(doc);
    const after = Serializer.toJSON(new SldDocument({ ...doc.meta }, { rows, cols }));
    run(new SnapshotCommand('New grid', before, after));
    setSelectedIds(new Set());
    setSelectedLane(null);
    chooseTool('select');
  };

  const exportSvg = async () => {
    // A snapshot of what the canvas shows (voltage colours, hidden labels…), light.
    const svg = await canvasRef.current?.exportSvg({ beforeSnapshot: lightScheme });
    if (svg) downloadText(`${slugify(doc.meta.name ?? '')}.svg`, svg, 'image/svg+xml');
  };
  const exportJson = () => {
    const json = JSON.stringify(Serializer.toJSON(doc), null, 2);
    downloadText(`${slugify(doc.meta.name ?? '')}.json`, json, 'application/json');
  };

  const colorClass = colorMode === 'by-voltage' ? voltageClass(doc.meta.voltageKv) : null;
  const lbl = LABELS[labelMode];

  // The selected lane's chip, in `<main>` px (read fresh each render: the view
  // tick above re-renders on pan / zoom).
  const chipAnchor = selectedLane ? laneChipAnchor(layout, selectedLane) : null;
  const chipAt = (() => {
    const canvas = canvasRef.current;
    const box = mainRef.current?.getBoundingClientRect();
    if (!chipAnchor || !canvas || !box) return null;
    const p = canvas.svgToClient(chipAnchor.x, chipAnchor.y);
    return { x: p.x - box.left, y: p.y - box.top };
  })();

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center gap-2 border-b border-border px-4 py-2">
        <div className="mr-auto">
          <h1 className="text-sm font-semibold">{view === 'single' ? doc.meta.name : 'Example — overview'}</h1>
          <p className="text-xs text-muted-foreground">
            {view === 'single'
              ? `@sld-kit/react example — ${doc.positions().length} positions, ${doc.connections().length} connections`
              : '@sld-kit/react example — composite of two levels'}
          </p>
        </div>

        {/* Segmented view toggle: the single-diagram editor vs the composite overview. */}
        <div className="flex rounded-md border border-border p-0.5 text-sm">
          {(['single', 'overview'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded px-2 py-0.5 transition-colors ${
                view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {v === 'single' ? 'Editor' : 'Overview'}
            </button>
          ))}
        </div>

        <button
          type="button"
          title="Toggle dark mode"
          onClick={toggleDark}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-border transition-colors hover:bg-accent"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      {view === 'overview' ? (
        <main className="min-h-0 flex-1">
          <Overview />
        </main>
      ) : (
        <main ref={mainRef} className="relative min-h-0 flex-1">
          <SldCanvas
            ref={canvasRef}
            doc={doc}
            layout={layout}
            version={version}
            selectedIds={selectedIds}
            cursor={tool !== 'select' ? 'crosshair' : ''}
            panOnDrag={tool === 'select'}
            colorClass={colorClass}
            showPositionLabels={lbl.pos}
            showConnectionLabels={lbl.conn}
            showBusBarLabels={lbl.bar}
            onSelect={handleSelect}
            onClearSelection={() => {
              setSelectedIds(new Set());
              setSelectedLane(null);
            }}
            onCanvasDown={handleCanvasDown}
            onCanvasMove={handleCanvasMove}
            onViewBoxChange={selectedLane ? followView : undefined}
            background={
              // Lanes (select, add) only in the select tool, as in the Svelte editor.
              tool === 'select' && (
                <LaneOverlay
                  layout={layout}
                  selectedLane={selectedLane}
                  onSelectLane={(lane) => {
                    setSelectedLane(lane);
                    setSelectedIds(new Set());
                  }}
                  onAddLane={({ kind }) => run(new AddLaneCommand(kind))}
                />
              )
            }
          >
            {(tool === 'position' || tool === 'busbar') && (
              <GridOverlay layout={layout} highlight={tool === 'position' ? ghost : null} boundaryAt={boundary} />
            )}
            {tool === 'position' && ghost && (
              <GhostPreview rect={layout.cellRect(ghost.cell)} valid={ghost.valid} type={positionType} />
            )}
          </SldCanvas>

          {selectedLane && chipAt && (
            <LaneActionChip
              x={chipAt.x}
              y={chipAt.y}
              lane={selectedLane}
              occupants={
                selectedLane.kind === 'col'
                  ? grid.colOccupants(selectedLane.index)
                  : grid.rowOccupants(selectedLane.index)
              }
              isBarRow={selectedLane.kind === 'row' && grid.rowKind(selectedLane.index) === 'busbar'}
              canDelete={!laneRemovalBlocker(doc, selectedLane.kind, selectedLane.index)}
              deleteTooltip={laneDeleteTooltip(doc, selectedLane)}
              onDelete={deleteSelection}
              onClose={() => setSelectedLane(null)}
            />
          )}

          <SldToolbar
            userRole="editor"
            tool={tool}
            canUndo={canUndo}
            canRedo={canRedo}
            hasSelection={selectedIds.size > 0 || selectedLane !== null}
            positionType={positionType}
            colorMode={colorMode}
            labelMode={labelMode}
            onSetTool={chooseTool}
            onSetType={setPositionType}
            onMatrix={resetGrid}
            onDelete={deleteSelection}
            onUndo={() => stack.undo(doc)}
            onRedo={() => stack.redo(doc)}
            onFit={() => canvasRef.current?.zoomToFit()}
            onZoomIn={() => canvasRef.current?.zoomIn()}
            onZoomOut={() => canvasRef.current?.zoomOut()}
            onExportSvg={exportSvg}
            onExportJson={exportJson}
            onSetColorMode={setColorMode}
            onSetLabelMode={setLabelMode}
          />
        </main>
      )}
    </div>
  );
}
