import { X } from 'lucide-react';

export interface Hint {
  text: string;
  /** `warn` for a refusal (amber); `info` for what a click does next. */
  tone?: 'info' | 'warn';
  /** The × (and Esc): steps back, as Esc does. No × without it. */
  onClose?: () => void;
  closeTitle?: string;
  /** Whether Esc does what the × does (shows the key). Default true. */
  esc?: boolean;
}

/**
 * The one hint at the top of the canvas (#156), as the adapters' toolbar hint:
 * as wide as its column allows, up to ~42rem, so a long hint wraps into two
 * balanced lines instead of a narrow column. The app places it (above the
 * legend); only the bar catches clicks, and only when it has a ×. The Esc key
 * label hides on touch screens, which have no Esc.
 */
export function HintBar({ hint }: { hint: Hint | null }) {
  if (!hint) return null;
  const warn = hint.tone === 'warn';
  return (
    <div className="flex w-full shrink-0 justify-center">
      <div
        role="status"
        className={`flex max-w-2xl items-center gap-3 rounded-2xl border px-4 py-1.5 text-sm shadow-lg backdrop-blur-sm ${
          warn
            ? 'border-amber-500/40 bg-amber-50/95 text-amber-900 dark:bg-amber-950/85 dark:text-amber-100'
            : 'border-border bg-background/85 text-muted-foreground'
        } ${hint.onClose ? 'pointer-events-auto' : ''}`}
      >
        {/* A no-break space keeps each "·" with the words before it when the hint wraps. */}
        <span className="text-balance">{hint.text.replaceAll(' · ', '\u00a0· ')}</span>
        {hint.onClose && (
          <button
            type="button"
            title={hint.closeTitle ?? 'Close (Esc)'}
            onClick={hint.onClose}
            className="flex shrink-0 items-center gap-1.5 transition-colors hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
            {hint.esc !== false && (
              <kbd className="rounded border border-border px-1 font-mono text-xs pointer-coarse:hidden">Esc</kbd>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
