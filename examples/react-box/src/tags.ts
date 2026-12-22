import { DEFAULT_COMPOSITE_FACETS, discoverFilterScopes, type CompositeLayout, type FilterScopes } from '@sld-kit/core';

/**
 * What this app tags each substation with, in its document's `meta.data` (the
 * library roundtrips it and never reads it). Entirely fictional, like the rest
 * of the example. The demo grid's tags are written out in `fixture.ts`; the
 * sample batch derives its own (`samples/sampleBatch.ts`). Those two import
 * only the types here, so they still run under Node's type stripping
 * (`ssr-smoke.mjs`).
 */
export interface SiteTags {
  /** A made-up region; absent for sites with no location. */
  community?: string;
  commissioning: Commissioning;
}

/** Lifecycle stages a site can be in. */
export const COMMISSIONING = ['In service', 'Under construction', 'Planned'] as const;
export type Commissioning = (typeof COMMISSIONING)[number];

/**
 * The layer filter's facets, read from the data itself, per kind of entity
 * (core's `discoverFilterScopes`): substations by voltage (core's default, from
 * `meta.voltageKv`) and every property of their `meta.data`; positions by type,
 * switch state and their `data`; lines by kind and their `data`; bus bars,
 * feeders and towers by their `data`. Nothing here knows the tags above, so an
 * imported grid with its own properties filters by those. Core's `substation`
 * facet is left out: here every substation is its own, so it would just list
 * them all.
 */
export const scopesFor = (layout: CompositeLayout): FilterScopes =>
  discoverFilterScopes(layout, { builtIns: { diagram: [DEFAULT_COMPOSITE_FACETS[0]] } });

/** Every data object a discovery reads, in order: the same list means the same facets. */
function dataObjects(layout: CompositeLayout): unknown[] {
  const out: unknown[] = [];
  for (const c of layout.children) {
    const doc = c.instance.resolved;
    out.push(doc?.meta.data);
    if (doc) for (const el of doc.all()) out.push(el.data);
  }
  for (const l of layout.lines) out.push(l.line.data);
  for (const t of layout.towers ?? []) out.push(t.tower.data);
  return out;
}

/**
 * {@link scopesFor}, remembering its last answer: the same scopes while every
 * entity still holds the same `data` object, so a drag (a new layout, the same
 * documents) reuses them and only a data change looks again. The built-in
 * facets read the live entities, so a changed position type still counts
 * right. One per app (`useState(scopesMemo)`).
 */
export function scopesMemo(): (layout: CompositeLayout) => FilterScopes {
  let last: { datas: unknown[]; scopes: FilterScopes } | null = null;
  return (layout) => {
    const datas = dataObjects(layout);
    if (last && last.datas.length === datas.length && last.datas.every((d, i) => d === datas[i])) return last.scopes;
    last = { datas, scopes: scopesFor(layout) };
    return last.scopes;
  };
}
