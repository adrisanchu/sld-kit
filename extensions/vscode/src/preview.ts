import { MapResolver } from '@sld-kit/core';
import * as vscode from 'vscode';
import { readSld } from './document';
import type { DiagramLibrary } from './library';
import { render, type RenderResult } from './render';

export const PREVIEW_VIEW_TYPE = 'sldKit.preview';

/** Messages to the webview (`media/preview.js`). */
interface UpdateMessage extends RenderResult {
  type: 'update';
  isComposite: boolean;
  /** A different file than the last update: fit it to the panel. */
  reset: boolean;
}

/** Messages from the webview. */
type WebviewMessage = { type: 'ready' } | { type: 'toggleBox' } | { type: 'export' };

/**
 * One preview panel that, like the Markdown preview, follows the active SLD
 * editor. The extension host renders the SVG with `@sld-kit/core`; the webview
 * only shows it (pan, zoom, a detail/box toggle for composites).
 */
export class PreviewController implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private uri: vscode.Uri | undefined;
  /** Per composite: the user's detail/box choice, overriding the file's `meta.boxMode`. */
  private readonly boxMode = new Map<string, boolean>();
  /** The view the last composite update rendered (its file's default until toggled). */
  private lastBoxMode = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Guards against an older render finishing after a newer one. */
  private generation = 0;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly library: DiagramLibrary
  ) {
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (!this.panel || !editor || !readSld(editor.document)) return;
        if (editor.document.uri.toString() === this.uri?.toString()) return;
        this.uri = editor.document.uri;
        void this.refresh(true);
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() === this.uri?.toString()) this.schedule();
      }),
      library.onDidChange(() => this.schedule())
    );
  }

  async show(uri: vscode.Uri, toSide: boolean): Promise<void> {
    const column = toSide ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
    const switched = uri.toString() !== this.uri?.toString();
    this.uri = uri;
    if (this.panel) {
      this.panel.reveal(column, toSide);
      await this.refresh(switched);
    } else {
      this.panel = this.createPanel(column, toSide);
      // The first update is sent when the webview says it is `ready`.
    }
  }

  /** Save the SVG of `uri` (default: the previewed file), as the preview shows it. */
  async exportSvg(uri = this.uri): Promise<void> {
    if (!uri) return;
    const result = await this.renderFile(uri);
    if (!result.svg) {
      void vscode.window.showErrorMessage(`Can't export ${basename(uri)}: ${result.errors[0] ?? 'unknown error'}`);
      return;
    }
    const target = await vscode.window.showSaveDialog({
      defaultUri: uri.with({ path: uri.path.replace(/(\.sld|\.composite)?\.json$/i, '') + '.svg' }),
      filters: { SVG: ['svg'] }
    });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(result.svg));
    void vscode.window.showInformationMessage(`Exported ${basename(target)}.`);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }

  private createPanel(column: vscode.ViewColumn, preserveFocus: boolean): vscode.WebviewPanel {
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel(
      PREVIEW_VIEW_TYPE,
      'SLD Preview',
      { viewColumn: column, preserveFocus },
      { enableScripts: true, localResourceRoots: [media], retainContextWhenHidden: true }
    );
    panel.webview.html = html(panel.webview, media);
    panel.webview.onDidReceiveMessage((msg: WebviewMessage) => {
      if (msg.type === 'ready') void this.refresh(true);
      else if (msg.type === 'export') void this.exportSvg();
      else if (msg.type === 'toggleBox' && this.uri) {
        const key = this.uri.toString();
        this.boxMode.set(key, !(this.boxMode.get(key) ?? this.lastBoxMode));
        void this.refresh(false);
      }
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.uri = undefined;
    });
    return panel;
  }

  private schedule(): void {
    if (!this.panel) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(false), 250);
  }

  private async refresh(reset: boolean): Promise<void> {
    const { panel, uri } = this;
    if (!panel || !uri) return;
    const generation = ++this.generation;
    const result = await this.renderFile(uri);
    if (generation !== this.generation || panel !== this.panel) return;
    const isComposite = result.boxMode !== undefined;
    if (isComposite) this.lastBoxMode = result.boxMode ?? false;
    panel.title = `Preview ${basename(uri)}`;
    const message: UpdateMessage = { type: 'update', ...result, isComposite, reset };
    void panel.webview.postMessage(message);
  }

  private async renderFile(uri: vscode.Uri): Promise<RenderResult> {
    const doc = await vscode.workspace.openTextDocument(uri);
    const sld = readSld(doc);
    const fail = (error: string): RenderResult => ({ svg: null, errors: [error], unresolved: [] });
    if (!sld) return fail('Not recognised as an SLD diagram or composite.');
    if (sld.parsed.value === undefined) return fail('The file has JSON syntax errors.');
    const resolver =
      sld.detected.kind === 'composite' ? await this.library.resolverFor(uri) : new MapResolver(new Map());
    try {
      return render(sld.parsed.value, sld.detected.kind, resolver, { boxMode: this.boxMode.get(uri.toString()) });
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }
}

const basename = (uri: vscode.Uri) => uri.path.slice(uri.path.lastIndexOf('/') + 1);

function html(webview: vscode.Webview, media: vscode.Uri): string {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${asset('preview.css')}">
  <title>SLD Preview</title>
</head>
<body>
  <div class="toolbar">
    <button id="fit" title="Fit to the panel">Fit</button>
    <button id="actual" title="Actual size">100%</button>
    <span id="zoom"></span>
    <span class="spacer"></span>
    <button id="box" hidden></button>
    <button id="export" title="Save the SVG as shown">Export SVG…</button>
  </div>
  <div id="banner" hidden></div>
  <div id="viewport"><div id="stage"></div></div>
  <script nonce="${nonce}" src="${asset('preview.js')}"></script>
</body>
</html>`;
}
