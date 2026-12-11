import * as vscode from 'vscode';
import { readSld } from './document';
import { DiagramLibrary } from './library';
import { PreviewController } from './preview';
import { AddSchemaActions, addSchemaEdit, Validation } from './validation';

export function activate(context: vscode.ExtensionContext): void {
  const library = new DiagramLibrary();
  const validation = new Validation(library);
  const preview = new PreviewController(context.extensionUri, library);

  /** The file a command acts on: the one it was invoked on (editor title menu), else the active SLD editor's. */
  const target = (arg: unknown): vscode.Uri | undefined => {
    if (arg instanceof vscode.Uri) return arg;
    const doc = vscode.window.activeTextEditor?.document;
    return doc && readSld(doc) ? doc.uri : undefined;
  };

  // `sldKit.isSldFile` shows the preview button and commands only on SLD files.
  let isSldFile: boolean | undefined;
  const updateContext = () => {
    const doc = vscode.window.activeTextEditor?.document;
    const next = !!doc && readSld(doc) !== null;
    if (next === isSldFile) return;
    isSldFile = next;
    void vscode.commands.executeCommand('setContext', 'sldKit.isSldFile', next);
  };
  updateContext();

  context.subscriptions.push(
    library,
    validation,
    preview,
    vscode.window.onDidChangeActiveTextEditor(updateContext),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document === vscode.window.activeTextEditor?.document) updateContext();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('sldKit.detectByContent')) return;
      library.reset();
      validation.all();
      updateContext();
    }),
    vscode.languages.registerCodeActionsProvider(
      [{ language: 'json' }, { language: 'jsonc' }],
      new AddSchemaActions(),
      {
        providedCodeActionKinds: AddSchemaActions.kinds
      }
    ),

    vscode.commands.registerCommand('sldKit.showPreview', (arg: unknown) => showPreview(arg, false)),
    vscode.commands.registerCommand('sldKit.showPreviewToSide', (arg: unknown) => showPreview(arg, true)),
    vscode.commands.registerCommand('sldKit.exportSvg', (arg: unknown) => preview.exportSvg(target(arg))),
    vscode.commands.registerCommand('sldKit.addSchema', async () => {
      const doc = vscode.window.activeTextEditor?.document;
      const sld = doc && readSld(doc);
      if (!doc || !sld) return;
      if (sld.detected.via === 'schema') {
        void vscode.window.showInformationMessage('This file already names its SLD $schema.');
        return;
      }
      await vscode.workspace.applyEdit(addSchemaEdit(doc, sld));
    })
  );

  async function showPreview(arg: unknown, toSide: boolean): Promise<void> {
    const uri = target(arg);
    if (!uri) {
      void vscode.window.showWarningMessage('Open an SLD diagram or composite file to preview it.');
      return;
    }
    await preview.show(uri, toSide);
  }
}

export function deactivate(): void {}
