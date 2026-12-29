import type { ReactNode } from 'react';
import {
  ImagePlus,
  MousePointer2,
  Move,
  Network,
  Pencil,
  Plus,
  Pointer,
  Redo2,
  Spline,
  Undo2,
  UtilityPole
} from 'lucide-react';

/**
 * The mode ladder (#156): each mode can do everything the ones before it can.
 * Operate opens substations and switches breakers; Move also changes the
 * layout (drag, bends, lock, tidy); Edit also changes the assets (draw lines,
 * place towers, add, edit, delete, import). A user role gets a prefix of it.
 */
export type Mode = 'operate' | 'move' | 'edit';
export const MODE_LADDER: readonly Mode[] = ['operate', 'move', 'edit'];
/** Edit's tools. Select behaves as Move, plus the authoring actions. */
export type EditTool = 'select' | 'draw' | 'tower';

export interface BoxToolbarProps {
  /** The modes this user may use (a prefix of `MODE_LADDER`). */
  modes: readonly Mode[];
  mode: Mode;
  editTool: EditTool;
  onMode: (mode: Mode) => void;
  onEditTool: (tool: EditTool) => void;
  /** A new substation is being designed or placed. */
  placing: boolean;
  onNewSubstation: () => void;
  onImport: () => void;
  /** Open a PSS/E case as the grid. */
  onOpenCase: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** The view pill's buttons (always shown). */
  view: ReactNode;
  /** Small chips for the current tool or selection, or null. */
  tray: ReactNode;
}

const MODE_BUTTONS: Record<Mode, { title: string; icon: ReactNode }> = {
  operate: { title: 'Operate (O) — open a substation, toggle its switches', icon: <Pointer className="h-4 w-4" /> },
  move: {
    title: 'Move (V) — drag substations, bend lines, lock · Shift+click or Shift+drag to select several',
    icon: <Move className="h-4 w-4" />
  },
  edit: {
    title: 'Edit (E) — draw lines, place towers, add, edit or delete substations',
    icon: <Pencil className="h-4 w-4" />
  }
};

/**
 * react-box's floating chrome, bottom to top: the view pill, the mode pill
 * (side by side from `sm`), Edit's tools while editing, and a tray of chips
 * for what's selected or being drawn. Each pill keeps its width; what depends
 * on the tool or the selection goes in the tray, so nothing shifts under the
 * thumb. The wrapper lets clicks through to the canvas; only the pills catch them.
 */
export function BoxToolbar(props: BoxToolbarProps) {
  const { modes, mode, editTool, placing } = props;
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-4 z-10 flex justify-center">
      <div className="flex max-w-full flex-col items-center gap-2 sm:items-start">
        {props.tray && <Tray>{props.tray}</Tray>}
        {mode === 'edit' && (
          <Pill>
            <ToolButton
              title="Select (Esc) — select, drag and edit"
              active={editTool === 'select' && !placing}
              onClick={() => props.onEditTool('select')}
            >
              <MousePointer2 className="h-4 w-4" />
            </ToolButton>
            <ToolButton title="Draw line (L)" active={editTool === 'draw'} onClick={() => props.onEditTool('draw')}>
              <Spline className="h-4 w-4" />
            </ToolButton>
            <ToolButton
              title="Towers (T) — click a line to place a tower; select a tower, then click lines to attach them"
              active={editTool === 'tower'}
              onClick={() => props.onEditTool('tower')}
            >
              <UtilityPole className="h-4 w-4" />
            </ToolButton>
            <ToolButton title="New substation (N)" active={placing} onClick={props.onNewSubstation}>
              <Plus className="h-4 w-4" />
            </ToolButton>
            <ToolButton title="Import diagram / composite JSON files" onClick={props.onImport}>
              <ImagePlus className="h-4 w-4" />
            </ToolButton>
            <ToolButton title="Open a PSS/E case (.raw, .rawx) as the grid" onClick={props.onOpenCase}>
              <Network className="h-4 w-4" />
            </ToolButton>
          </Pill>
        )}
        <div className="flex max-w-full flex-col items-center gap-2 sm:flex-row">
          <Pill>
            {modes.length > 1 &&
              modes.map((m) => (
                <ToolButton key={m} title={MODE_BUTTONS[m].title} active={mode === m} onClick={() => props.onMode(m)}>
                  {MODE_BUTTONS[m].icon}
                </ToolButton>
              ))}
            {modes.length > 1 && <Divider />}
            {/* Every mode can undo: switching a breaker is a step too. */}
            <ToolButton title="Undo (⌘Z / Ctrl+Z)" disabled={!props.canUndo} onClick={props.onUndo}>
              <Undo2 className="h-4 w-4" />
            </ToolButton>
            <ToolButton title="Redo (⇧⌘Z / Ctrl+Y)" disabled={!props.canRedo} onClick={props.onRedo}>
              <Redo2 className="h-4 w-4" />
            </ToolButton>
          </Pill>
          <Pill>{props.view}</Pill>
        </div>
      </div>
    </div>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-auto flex h-10 max-w-full shrink-0 items-center gap-0.5 rounded-full border border-border bg-background/85 px-1 shadow-lg backdrop-blur-sm">
      {children}
    </div>
  );
}

/** Secondary: smaller and lighter than the pills, scrolls sideways if it ever overflows. */
function Tray({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-border bg-background/85 p-1 text-xs shadow-md backdrop-blur-sm">
      {children}
    </div>
  );
}

/** A labelled chip in the tray (text, with an optional icon). */
export function TrayChip({
  title,
  active = false,
  disabled = false,
  onClick,
  children
}: {
  title?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 transition-colors disabled:opacity-40 ${
        active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}

export function TrayDivider() {
  return <span className="mx-0.5 h-4 w-px shrink-0 bg-border" />;
}

export function ToolButton({
  title,
  active = false,
  disabled = false,
  onClick,
  children
}: {
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40 ${
        active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}

export function Divider() {
  return <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />;
}
