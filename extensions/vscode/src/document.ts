import * as vscode from 'vscode';
import { classify, type Detected } from './detect';
import { parseJson, type ParsedJson } from './json';

export interface SldText {
  parsed: ParsedJson;
  detected: Detected;
}

export const detectByContent = (): boolean =>
  vscode.workspace.getConfiguration('sldKit').get<boolean>('detectByContent', true);

const isJson = (doc: vscode.TextDocument) =>
  doc.languageId === 'json' || doc.languageId === 'jsonc' || doc.uri.path.toLowerCase().endsWith('.json');

/** One parse per document version, shared by diagnostics, the preview and the context key. */
const cache = new WeakMap<vscode.TextDocument, { version: number; byContent: boolean; sld: SldText | null }>();

/** The document as an SLD file, or `null` when it isn't one. */
export function readSld(doc: vscode.TextDocument): SldText | null {
  if (!isJson(doc) || doc.uri.scheme === 'git') return null;
  const byContent = detectByContent();
  const hit = cache.get(doc);
  if (hit && hit.version === doc.version && hit.byContent === byContent) return hit.sld;
  const parsed = parseJson(doc.getText());
  const detected = classify(doc.uri.path, parsed.value, byContent);
  const sld = detected ? { parsed, detected } : null;
  cache.set(doc, { version: doc.version, byContent, sld });
  return sld;
}

/** The text of a file, from its open editor when it has one (unsaved edits count). */
export async function readText(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}
