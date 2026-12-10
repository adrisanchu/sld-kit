/** The two document types the format defines. */
export type DocumentKind = 'diagram' | 'composite';

/** Discriminate document JSON without fully parsing it (`kind: 'composite'`, else a diagram). */
export function detectDocumentKind(input: unknown): DocumentKind {
  if (input && typeof input === 'object' && (input as { kind?: unknown }).kind === 'composite') {
    return 'composite';
  }
  return 'diagram';
}
