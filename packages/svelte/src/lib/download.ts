/** Trigger a browser download of in-memory text (JSON, SVG…). */
export function downloadText(filename: string, content: string, mime: string): void {
  downloadBlob(filename, new Blob([content], { type: mime }));
}

/**
 * Trigger a browser download of in-memory bytes, e.g. a zip from core
 * `zipFiles`: `downloadBlob('grid.zip', new Blob([bytes], { type: 'application/zip' }))`.
 */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Filesystem-safe slug from a diagram name (combining marks stripped). */
export function slugify(name: string): string {
  const slug = (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'diagram';
}
