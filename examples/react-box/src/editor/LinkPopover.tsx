import { Floating, type AnchorFn } from './Floating';

export interface LinkPopoverProps {
  /** Where it's tethered on the canvas (viewport px, polled per frame); see `Floating`. */
  anchor: AnchorFn;
  /** Its anchor left the view: close it. */
  onDetach: () => void;
  /** The shared connection id the two substations are auto-linked by. */
  connectionId: string;
  /** Every auto-link on the canvas (this one included). */
  linkCount: number;
  /** Turn this auto-link into a line of the composite (then edit it like any other). */
  onPromote: () => void;
  /** Turn every auto-link on the canvas into a line, as one undoable step. */
  onPromoteAll: () => void;
  onClose: () => void;
}

/**
 * A selected auto-link: two substations share a feeder's connection id, so the
 * composite joins them with a dashed tie that isn't stored anywhere. Promoting
 * it adds a real `CompositeLine` anchored at both feeders, which then carries a
 * kind, ratings and a name like any drawn line (and replaces the dashed tie).
 */
export function LinkPopover({
  anchor,
  onDetach,
  connectionId,
  linkCount,
  onPromote,
  onPromoteAll,
  onClose
}: LinkPopoverProps) {
  return (
    <Floating
      anchor={anchor}
      onDetach={onDetach}
      className="w-64 rounded-lg border border-border bg-background p-3 text-sm shadow-lg"
    >
      <p className="mb-2 text-xs font-medium text-muted-foreground">Auto-link</p>
      <p className="text-xs text-muted-foreground">
        Both feeders share the connection id <code className="font-mono text-foreground">{connectionId}</code>, so
        they're joined automatically. Make it a line to give it a kind, ratings and a name.
      </p>
      <div className="mt-3 flex flex-col gap-2 text-xs">
        <button type="button" onClick={onPromote} className="rounded-md bg-primary px-2 py-1 text-primary-foreground">
          Make it a line
        </button>
        {linkCount > 1 && (
          <button
            type="button"
            onClick={onPromoteAll}
            className="rounded-md border border-border px-2 py-1 hover:bg-accent"
          >
            Convert all {linkCount} auto-links
          </button>
        )}
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-muted-foreground hover:bg-accent">
          Close
        </button>
      </div>
    </Floating>
  );
}
