import { MapResolver, type DocumentResolver, type SldDocumentJson } from '@sld-kit/core';
import * as vscode from 'vscode';
import { classify } from './detect';
import { detectByContent, readText } from './document';
import { parseJson } from './json';

const EXCLUDE = '{**/node_modules/**,**/.git/**}';
const MAX_FILES = 10_000;
/** Bigger JSON files are skipped when indexing (they are unlikely to be diagrams). */
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Finds the diagram a composite child's `libraryId` (a diagram's `meta.id`)
 * refers to. Looks first in the composite's `diagrams/` folder (the layout a
 * bundle export writes), then in an index of every diagram in the workspace.
 * The index is built on first use, kept current by a file watcher and by
 * editor changes, and fires `onDidChange` when a diagram changes.
 */
export class DiagramLibrary implements vscode.Disposable {
  /** uri → the diagram that file holds. */
  private readonly diagrams = new Map<string, SldDocumentJson>();
  private building: Promise<void> | undefined;
  private watchers: vscode.Disposable[] = [];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  /** A resolver for `composite`'s children. */
  async resolverFor(composite: vscode.Uri): Promise<DocumentResolver> {
    const found = new Map<string, SldDocumentJson>();
    for (const json of await this.bundleDiagrams(composite)) found.set(json.meta.id, json);
    await (this.building ??= this.build());
    for (const json of this.diagrams.values()) if (!found.has(json.meta.id)) found.set(json.meta.id, json);
    return new MapResolver(found);
  }

  /** Forget the index (e.g. when detection settings change); it rebuilds on next use. */
  reset(): void {
    this.disposeWatchers();
    this.diagrams.clear();
    this.building = undefined;
    this.changed.fire();
  }

  dispose(): void {
    this.disposeWatchers();
    this.changed.dispose();
  }

  private async bundleDiagrams(composite: vscode.Uri): Promise<SldDocumentJson[]> {
    const folder = vscode.Uri.joinPath(composite, '..', 'diagrams');
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(folder);
    } catch {
      return [];
    }
    const files = entries.filter(([name, type]) => type === vscode.FileType.File && name.endsWith('.json'));
    const read = await Promise.all(
      files.map(async ([name]) => {
        const uri = vscode.Uri.joinPath(folder, name);
        // Being in a composite's diagrams/ folder is enough to look inside the file.
        return diagramOf(uri, await readText(uri).catch(() => ''), true);
      })
    );
    return read.filter((d): d is SldDocumentJson => d !== null);
  }

  private async build(): Promise<void> {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.json');
    this.watchers.push(
      watcher,
      watcher.onDidCreate((uri) => this.reload(uri)),
      watcher.onDidChange((uri) => this.reload(uri)),
      watcher.onDidDelete((uri) => this.set(uri, null)),
      vscode.workspace.onDidChangeTextDocument((e) => this.schedule(e.document))
    );
    const uris = await vscode.workspace.findFiles('**/*.json', EXCLUDE, MAX_FILES);
    await Promise.all(uris.map((uri) => this.reload(uri, false)));
  }

  private async reload(uri: vscode.Uri, notify = true): Promise<void> {
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > MAX_BYTES) return this.set(uri, null, notify);
      this.set(uri, diagramOf(uri, await readText(uri), detectByContent()), notify);
    } catch {
      this.set(uri, null, notify);
    }
  }

  /** Unsaved edits to an open diagram reach composites too, debounced. */
  private schedule(doc: vscode.TextDocument): void {
    if (!doc.uri.path.toLowerCase().endsWith('.json')) return;
    const key = doc.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        this.set(doc.uri, diagramOf(doc.uri, doc.getText(), detectByContent()));
      }, 300)
    );
  }

  private set(uri: vscode.Uri, json: SldDocumentJson | null, notify = true): void {
    const key = uri.toString();
    const had = this.diagrams.has(key);
    if (json) this.diagrams.set(key, json);
    else this.diagrams.delete(key);
    if (notify && (had || json)) this.changed.fire();
  }

  private disposeWatchers(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const w of this.watchers) w.dispose();
    this.watchers = [];
  }
}

/** The diagram a file holds, or `null` (not a diagram, or no usable `meta.id`). */
function diagramOf(uri: vscode.Uri, text: string, byContent: boolean): SldDocumentJson | null {
  const { value } = parseJson(text);
  if (classify(uri.path, value, byContent)?.kind !== 'diagram') return null;
  const id = (value as { meta?: { id?: unknown } }).meta?.id;
  return typeof id === 'string' && id !== '' ? (value as SldDocumentJson) : null;
}
