import { DEFAULT_COMPOSITE_FACETS, type CompositeFacet } from '@sld-kit/core';
import { openFeeders } from './topology';

/**
 * What this app tags each substation with, in its document's `meta.data` (the
 * library roundtrips it and never reads it). Entirely fictional, like the rest
 * of the example: the layer filter's facets read it back (see `FACETS`). The
 * demo grid's tags are written out in `fixture.ts`; the sample batch derives
 * its own (`samples/sampleBatch.ts`). Those two import only the types here, so
 * they still run under Node's type stripping (`ssr-smoke.mjs`).
 */
export interface SiteTags {
  /** A made-up region; absent for sites with no location. */
  community?: string;
  commissioning: Commissioning;
}

/** Lifecycle order, which is also the order the filter lists them in. */
export const COMMISSIONING = ['In service', 'Under construction', 'Planned'] as const;
export type Commissioning = (typeof COMMISSIONING)[number];

/** A substation's tags, read back from its document. */
const tagsOf = (c: Parameters<CompositeFacet['value']>[0]) => c.instance.resolved?.meta.data as SiteTags | undefined;
const byOrder = (order: readonly string[]) => (a: string, b: string) => order.indexOf(a) - order.indexOf(b);

/**
 * Whether every feeder of a substation is energised is NOT a tag: it follows
 * from its switches (a bay's open / closed `state`, toggled in Operate), the
 * same topology that greys out cut-off lines (`openFeeders`). Derived per
 * drawing, which the layout reuses until the document changes, so it's
 * worked out once per change, and the filter follows the switches live.
 */
const FEEDERS = ['All connected', 'Some disconnected'] as const;
const feedersByDrawing = new WeakMap<object, (typeof FEEDERS)[number]>();
function feedersState(c: Parameters<CompositeFacet['value']>[0]) {
  const doc = c.instance.resolved;
  if (!doc || !c.layout) return null;
  let state = feedersByDrawing.get(c.layout);
  if (!state) {
    state = openFeeders(doc).size ? 'Some disconnected' : 'All connected';
    feedersByDrawing.set(c.layout, state);
  }
  return state;
}

/**
 * The layer filter's facets: voltage (core's default, from `meta.voltageKv`),
 * this app's own tags, and the feeders' state derived from the switches. Core's `substation` facet is left out: here every
 * substation is its own, so it would just list them all.
 */
export const FACETS: CompositeFacet[] = [
  DEFAULT_COMPOSITE_FACETS[0],
  { key: 'community', label: 'Community', value: (c) => tagsOf(c)?.community },
  {
    key: 'commissioning',
    label: 'Commissioning',
    value: (c) => tagsOf(c)?.commissioning,
    compare: byOrder(COMMISSIONING)
  },
  { key: 'feeders', label: 'Feeders', value: feedersState, compare: byOrder(FEEDERS) }
];
