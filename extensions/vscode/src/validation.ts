import * as vscode from 'vscode';
import { SCHEMA_URLS } from './detect';
import { findProblems, type Problem } from './diagnostics';
import { readSld, type SldText } from './document';
import { setSchemaEdits } from './json';
import type { DiagramLibrary } from './library';

/**
 * The format's own rules as diagnostics (the JSON Schema's structural checks
 * come from VS Code's JSON support), re-run as you type and when a diagram a
 * composite places changes.
 */
export class Validation implements vscode.Disposable {
  private readonly collection = vscode.languages.createDiagnosticCollection('sld-kit');
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly library: DiagramLibrary) {
    this.disposables.push(
      vscode.workspace.onDidOpenTextDocument((doc) => this.schedule(doc, 0)),
      vscode.workspace.onDidChangeTextDocument((e) => this.schedule(e.document)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.forget(doc)),
      library.onDidChange(() => this.all((sld) => sld.detected.kind === 'composite'))
    );
    this.all();
  }

  /** Re-validate every open SLD file (those `filter` keeps). */
  all(filter: (sld: SldText) => boolean = () => true): void {
    for (const doc of vscode.workspace.textDocuments) {
      const sld = readSld(doc);
      if (!sld) this.collection.delete(doc.uri);
      else if (filter(sld)) this.schedule(doc, 0);
    }
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    for (const d of this.disposables) d.dispose();
    this.collection.dispose();
  }

  private schedule(doc: vscode.TextDocument, delay = 250): void {
    const key = doc.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        void this.validate(doc);
      }, delay)
    );
  }

  private forget(doc: vscode.TextDocument): void {
    clearTimeout(this.timers.get(doc.uri.toString()));
    this.collection.delete(doc.uri);
  }

  private async validate(doc: vscode.TextDocument): Promise<void> {
    const sld = readSld(doc);
    if (!sld) return this.collection.delete(doc.uri);
    const version = doc.version;
    let isResolved: ((libraryId: string) => boolean) | undefined;
    if (sld.detected.kind === 'composite') {
      const resolver = await this.library.resolverFor(doc.uri);
      isResolved = (id) => resolver.resolve(id) !== null;
    }
    // Edited or closed while the library was loading: a newer run owns it.
    if (doc.isClosed || doc.version !== version) return;
    const problems = findProblems(sld.parsed, sld.detected, { isResolved });
    this.collection.set(
      doc.uri,
      problems.map((p) => toDiagnostic(doc, p))
    );
  }
}

function toDiagnostic(doc: vscode.TextDocument, p: Problem): vscode.Diagnostic {
  const range = new vscode.Range(doc.positionAt(p.range.offset), doc.positionAt(p.range.offset + p.range.length));
  const severity = p.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
  const d = new vscode.Diagnostic(range, p.message, severity);
  d.source = 'sld-kit';
  d.code = p.href ? { value: p.code, target: vscode.Uri.parse(p.href) } : p.code;
  return d;
}

/** The edit that adds the file's SLD `$schema`, so VS Code's JSON support autocompletes it. */
export function addSchemaEdit(doc: vscode.TextDocument, sld: SldText): vscode.WorkspaceEdit {
  const edit = new vscode.WorkspaceEdit();
  for (const e of setSchemaEdits(doc.getText(), SCHEMA_URLS[sld.detected.kind])) {
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.offset), doc.positionAt(e.offset + e.length)), e.content);
  }
  return edit;
}

/**
 * Offers "Add $schema" on the first line of a file recognised only by its
 * content: such files get the format's rules but no autocomplete until they
 * name their schema.
 */
export class AddSchemaActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(doc: vscode.TextDocument, range: vscode.Range): vscode.CodeAction[] {
    const sld = readSld(doc);
    if (sld?.detected.via !== 'sniff' || !sld.parsed.root) return [];
    if (range.start.line !== doc.positionAt(sld.parsed.root.offset).line) return [];
    const action = new vscode.CodeAction('Add $schema for SLD autocomplete', vscode.CodeActionKind.QuickFix);
    action.edit = addSchemaEdit(doc, sld);
    return [action];
  }
}
