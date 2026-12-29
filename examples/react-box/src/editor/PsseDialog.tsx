import { useEffect, useRef, useState } from 'react';
import type { CompositeDocument, CompositeLayoutEngine } from '@sld-kit/core';
import { FileUp, Sparkles, X } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { OpenedCase, PsseCase, PsseIssue } from '../psse';

export interface PsseDialogProps {
  /** The canvas's own engine: boxes are placed by the size it gives them. */
  engine: CompositeLayoutEngine;
  /** Replace the canvas with this grid. */
  onOpen: (composite: CompositeDocument) => void;
  onCancel: () => void;
}

/** The case picked, read once; converting it again (another option) starts from here. */
interface Picked {
  name: string;
  case: PsseCase;
  /** What the reader reported; the conversion adds its own. */
  issues: PsseIssue[];
}

/** Let the browser paint (the "Reading…" line) before a long synchronous step. */
const painted = () => new Promise((resolve) => setTimeout(resolve, 30));

/**
 * Open a PSS/E case (`.raw` or `.rawx`): pick or drop a file, see what is in it
 * and what couldn't be read, then open it as the grid. The file is read here, in
 * the browser, and goes nowhere. The reader loads the first time it is needed.
 */
export function PsseDialog({ engine, onOpen, onCancel }: PsseDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
  }, []);

  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [opened, setOpened] = useState<OpenedCase | null>(null);
  const [foldLeaves, setFoldLeaves] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  // How an issue reads, from the package (loaded with it).
  const [describe, setDescribe] = useState<{
    text: (issue: PsseIssue) => string;
    more: (issue: PsseIssue) => string;
  } | null>(null);

  /** Run a slow step with a line saying what is going on; a failure is shown, never thrown. */
  const working = async (label: string, step: (psse: typeof import('../psse')) => void | Promise<void>) => {
    setBusy(label);
    setProblem(null);
    try {
      const psse = await import('../psse');
      setDescribe({ text: psse.issueText, more: psse.issueDescription });
      await painted();
      await step(psse);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const load = async (name: string, content: () => Promise<ArrayBuffer | string>) => {
    setPicked(null);
    setOpened(null);
    await working(`Reading ${name}…`, async (psse) => {
      const read = psse.readRaw(await content());
      if (!read.case) {
        setProblem(`${name}: ${read.issues.map(psse.issueText).join(' · ')}`);
        return;
      }
      setPicked({ name, case: read.case, issues: read.issues });
      setOpened(psse.openCase(read.case, engine, foldLeaves));
    });
  };
  const loadFile = (file: File | undefined) => file && load(file.name, () => file.arrayBuffer());
  /** The invented case the package is tested with, or a large one made the same way. */
  const loadSample = (size?: number) =>
    load(size ? 'large-sample.raw' : 'sample.raw', async () => {
      const cases = await import('../../../../packages/psse/scripts/cases.mjs');
      return cases.toRaw(size ? cases.largeCase(size) : cases.exampleCase());
    });

  const refold = (fold: boolean) => {
    setFoldLeaves(fold);
    if (picked) working('Placing the substations…', (psse) => setOpened(psse.openCase(picked.case, engine, fold)));
  };

  const issues = [...(picked?.issues ?? []), ...(opened?.issues ?? [])];
  const small =
    'flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent disabled:opacity-40';

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(620px,94vw)] max-w-none overflow-hidden rounded-xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/40"
    >
      <header className="flex items-center gap-3 border-b border-border px-4 py-2">
        <h2 className="text-sm font-semibold">Open a PSS/E case</h2>
        <p className="mr-auto text-xs text-muted-foreground">Read in your browser. The file is not uploaded.</p>
        <button
          type="button"
          title="Close"
          disabled={!!busy}
          onClick={onCancel}
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex max-h-[78dvh] flex-col gap-3 overflow-y-auto p-4 text-sm">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!busy) loadFile(e.dataTransfer.files[0]);
          }}
          className={`flex flex-wrap items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-5 transition-colors ${
            dragOver ? 'border-primary bg-primary/5' : 'border-border'
          }`}
        >
          <span className="w-full text-center text-xs text-muted-foreground">Drop a .raw or .rawx file here, or</span>
          <button type="button" disabled={!!busy} onClick={() => inputRef.current?.click()} className={small}>
            <FileUp className="h-3.5 w-3.5" /> Choose a file
          </button>
          <input
            ref={inputRef}
            type="file"
            hidden
            accept=".raw,.rawx"
            onChange={(e) => {
              loadFile(e.target.files?.[0]);
              e.target.value = ''; // picking the same file again still fires
            }}
          />
          <button type="button" disabled={!!busy} onClick={() => loadSample()} className={small}>
            <Sparkles className="h-3.5 w-3.5" /> Try a sample case
          </button>
          <button
            type="button"
            disabled={!!busy}
            title="An invented grid of about 1,200 buses"
            onClick={() => loadSample(1200)}
            className={small}
          >
            <Sparkles className="h-3.5 w-3.5" /> Large sample (~1,200 buses)
          </button>
        </div>

        {busy && (
          <p role="status" className="text-xs text-muted-foreground">
            {busy}
          </p>
        )}
        {problem && (
          <p role="alert" className="rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
            {problem}
          </p>
        )}

        {picked && opened && (
          <div className={busy ? 'opacity-50' : undefined}>
            <p className="font-medium">{opened.composite.meta.name}</p>
            <p className="truncate font-mono text-xs text-muted-foreground" title={picked.name}>
              {picked.name} · revision {picked.case.revision}
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
              {(
                [
                  ['Buses', opened.counts.buses],
                  ['Lines', opened.counts.lines],
                  ['Transformers', opened.counts.transformers],
                  ['Substations drawn', opened.counts.substations],
                  ['Loads', opened.counts.loads],
                  ['Generators', opened.counts.generators]
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-base tabular-nums">{value.toLocaleString('en')}</dd>
                </div>
              ))}
            </dl>
            {opened.areas.length > 1 && (
              <p className="mt-3 text-xs text-muted-foreground">
                Areas: {opened.areas.join(', ')}. The filter can show one at a time.
              </p>
            )}
            <label className="mt-3 flex items-start gap-2 text-xs">
              <Checkbox
                checked={foldLeaves}
                disabled={!!busy}
                onCheckedChange={(checked) => refold(checked === true)}
                className="mt-0.5"
              />
              <span>
                Fold small buses into the one that feeds them
                <span className="block text-muted-foreground">
                  A generator's or load's own bus becomes a bay, instead of a box with a single transformer.
                </span>
              </span>
            </label>
            {issues.length > 0 && describe && (
              <ul className="mt-3 rounded-md bg-amber-500/10 px-3 py-2 text-xs">
                {issues.map((issue, i) => (
                  <li key={i} title={describe.more(issue)}>
                    {describe.text(issue)} <span className="font-mono text-muted-foreground">{issue.code}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 rounded-md bg-muted/50 px-3 py-2 text-xs">
              Opening it <strong>replaces the canvas</strong> and its undo history.
            </p>
          </div>
        )}
      </div>

      <footer className="flex justify-end gap-2 border-t border-border px-4 py-2 text-xs">
        <button
          type="button"
          disabled={!!busy}
          onClick={onCancel}
          className="rounded-md border border-border px-3 py-1 hover:bg-accent"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!!busy || !opened}
          onClick={() => opened && onOpen(opened.composite)}
          className="rounded-md bg-primary px-3 py-1 text-primary-foreground disabled:opacity-40"
        >
          Open grid
        </button>
      </footer>
    </dialog>
  );
}
