import {
  DEFAULT_COMPOSITE_FACETS,
  clearFacets,
  dataFacets,
  type ChildLayout,
  type CompositeFacet,
  type FilterSelection
} from '@sld-kit/core';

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
 * The layer filter's facets, read from the data itself: voltage (core's
 * default, from `meta.voltageKv`), then one facet per property found in any
 * substation's `meta.data` (core's `dataFacets`). Nothing here knows the tags
 * above, so an imported grid with its own properties filters by those. Core's
 * `substation` facet is left out: here every substation is its own, so it
 * would just list them all.
 */
export const facetsFor = (children: readonly ChildLayout[]): CompositeFacet[] => [
  DEFAULT_COMPOSITE_FACETS[0],
  ...dataFacets(children)
];

/**
 * {@link facetsFor}, remembering its last answer: the same facets while every
 * substation still holds the same `meta.data` object, so a drag (a new layout,
 * the same documents) reuses them and only a document change looks again.
 * One per app (`useState(facetsMemo)`).
 */
export function facetsMemo(): (children: readonly ChildLayout[]) => CompositeFacet[] {
  let last: { datas: unknown[]; facets: CompositeFacet[] } | null = null;
  return (children) => {
    const datas = children.map((c) => c.instance.resolved?.meta.data);
    if (last && last.datas.length === datas.length && last.datas.every((d, i) => d === datas[i])) return last.facets;
    last = { datas, facets: facetsFor(children) };
    return last.facets;
  };
}

/**
 * The selection without picks in facets that no longer exist (a property no
 * substation has any more), so they neither filter nor count; the same object
 * when there are none.
 */
export function knownPicks(selection: FilterSelection, facets: readonly CompositeFacet[]): FilterSelection {
  const gone = Object.keys(selection).filter((k) => !facets.some((f) => f.key === k));
  return gone.length ? clearFacets(selection, gone) : selection;
}
