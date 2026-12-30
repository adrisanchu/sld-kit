/**
 * The documented packages, in navigation order: the one list the docs routes,
 * the param matcher, the nav and the llms files read. Adding a package here
 * also needs its `docs/<id>/` content, its `CATEGORY_RULES` (api.ts) and its
 * entry points in `scripts/docs-api.mjs`.
 */
export const DOC_PACKAGES = [
  { id: 'schema', title: 'The file format', blurb: 'any language' },
  { id: 'core', title: 'The engine', blurb: 'TypeScript' },
  { id: 'cim', title: 'CIM interchange', blurb: 'CGMES' },
  { id: 'psse', title: 'PSS/E cases', blurb: '.raw, .rawx' }
] as const;

export type DocPkg = (typeof DOC_PACKAGES)[number]['id'];

export const DOC_PKG_IDS: readonly DocPkg[] = DOC_PACKAGES.map((p) => p.id);

export const isDocPkg = (id: string | undefined): id is DocPkg => DOC_PKG_IDS.includes(id as DocPkg);
