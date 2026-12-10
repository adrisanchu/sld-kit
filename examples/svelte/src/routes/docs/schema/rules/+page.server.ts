import { redirect } from '@sveltejs/kit';
import { base } from '$app/paths';

// @sld-kit/schema 0.1.0's JSON Schema descriptions and README link here; the
// rule catalogue lives under Validation now.
export const load = () => {
  redirect(308, `${base}/docs/schema/validation/rules/`);
};
