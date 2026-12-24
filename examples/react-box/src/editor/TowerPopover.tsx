import { useState } from 'react';
import type { CompositeTower, TowerAxis } from '@sld-kit/core';
import { Floating, type AnchorFn } from './Floating';

/** A line through the tower, as the popover lists it. */
export interface TowerCircuit {
  id: string;
  label: string;
}

export interface TowerPopoverProps {
  /** Where it's tethered on the canvas (viewport px, polled per frame); see `Floating`. */
  anchor: AnchorFn;
  /** Its anchor left the view: close it. */
  onDetach: () => void;
  tower: CompositeTower;
  /** The lines through it, in their drawn order across the tower. */
  circuits: TowerCircuit[];
  /** The axis drawn (stored or derived). */
  axis: TowerAxis;
  /** Rename (empty unnames); every action below is one undoable step. */
  onRename: (name: string) => void;
  onDetachLine: (lineId: string) => void;
  /** Pin where it's drawn, or let it ride its lines. */
  onTogglePin: () => void;
  /** Reverse the order of its circuits. */
  onSwap: () => void;
  /** Store an axis, or `undefined` to derive it again. */
  onAxis: (axis: TowerAxis | undefined) => void;
  onToggleLock: () => void;
  onDelete: () => void;
  /**
   * What this mode may change (#156): `read` (Operate) nothing; `layout`
   * (Move) how it shapes the routes (axis, circuit order, pin, lock), as a
   * drag does; `edit` also the asset (code, detach a line, delete).
   */
  access?: 'read' | 'layout' | 'edit';
  onClose: () => void;
}

const AXES: { value: TowerAxis | undefined; label: string }[] = [
  { value: undefined, label: 'Auto' },
  { value: 'h', label: 'Horizontal' },
  { value: 'v', label: 'Vertical' }
];

/**
 * A selected transmission tower: its code (name), the circuits it carries
 * (detach one), and how it shapes their routes. Pinned, the routes pass
 * through it; unpinned, it rides its lines, spaced evenly between pinned
 * neighbours, until dragged (which pins it where it's dropped). "Swap circuits" stores a `circuitOrder`.
 */
export function TowerPopover({
  anchor,
  onDetach,
  tower,
  circuits,
  axis,
  onRename,
  onDetachLine,
  onTogglePin,
  onSwap,
  onAxis,
  onToggleLock,
  onDelete,
  access = 'edit',
  onClose
}: TowerPopoverProps) {
  const canLayout = access !== 'read';
  const canEdit = access === 'edit';
  const [name, setName] = useState(tower.name ?? '');
  const rename = () => {
    if (name.trim() !== (tower.name ?? '')) onRename(name.trim());
  };
  const action = 'rounded-md border border-border px-2 py-1 hover:bg-accent disabled:opacity-40';

  return (
    <Floating
      anchor={anchor}
      onDetach={onDetach}
      className="w-64 rounded-lg border border-border bg-background p-3 text-sm shadow-lg"
    >
      <div
        onKeyDown={(e) => {
          if (e.key === 'Enter' && canEdit) rename();
          if (e.key === 'Escape') onClose();
          e.stopPropagation();
        }}
      >
        <p className="mb-2 text-xs font-medium text-muted-foreground">
          Tower · {tower.pinned ? 'pinned' : 'rides its lines'}
          {tower.locked ? ' · locked' : ''}
        </p>
        {canEdit ? (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Code
            <input
              value={name}
              placeholder="e.g. T-32"
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              className="rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground"
            />
          </label>
        ) : (
          <p className="font-mono font-medium">{tower.name ?? 'Unnamed tower'}</p>
        )}

        <div className="mt-3 border-t border-border pt-3">
          <p className="mb-1 text-xs text-muted-foreground">
            {circuits.length === 0
              ? canEdit
                ? 'No lines: click a line in Tower mode to attach it.'
                : 'No lines'
              : circuits.length === 1
                ? 'Carries 1 circuit'
                : `Carries ${circuits.length} circuits`}
          </p>
          <ul className="flex flex-col gap-1">
            {circuits.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">{c.label}</span>
                {canEdit && (
                  <button
                    type="button"
                    title="Detach this line from the tower"
                    onClick={() => onDetachLine(c.id)}
                    className="rounded px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    Detach
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>

        {canLayout && (
          <>
            <div className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-xs">
              <span className="text-muted-foreground">
                Axis{tower.axis ? '' : ` (now ${axis === 'h' ? 'horizontal' : 'vertical'})`}
              </span>
              <div className="flex rounded-md border border-border p-0.5">
                {AXES.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => a.value !== tower.axis && onAxis(a.value)}
                    className={`flex-1 rounded px-2 py-0.5 transition-colors ${
                      tower.axis === a.value
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <button type="button" onClick={onSwap} disabled={circuits.length < 2} className={action}>
                Swap circuits
              </button>
              <button type="button" onClick={onTogglePin} disabled={tower.locked && tower.pinned} className={action}>
                {tower.pinned ? 'Unpin' : 'Pin here'}
              </button>
              <button type="button" onClick={onToggleLock} disabled={!tower.pinned && !tower.locked} className={action}>
                {tower.locked ? 'Unlock' : 'Lock'}
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={onDelete}
                  className="rounded-md border border-border px-2 py-1 text-red-600 hover:bg-accent"
                >
                  Delete
                </button>
              )}
            </div>
          </>
        )}
        <div className="mt-3 flex justify-end text-xs">
          <button type="button" onClick={onClose} className="rounded-md border border-border px-2 py-1 hover:bg-accent">
            Close
          </button>
        </div>
      </div>
    </Floating>
  );
}
