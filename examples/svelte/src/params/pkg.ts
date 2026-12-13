import type { ParamMatcher } from '@sveltejs/kit';
import { isDocPkg } from '$lib/docs/packages';

/** `/docs/<pkg>/…` exists only for the documented packages. */
export const match: ParamMatcher = (param) => isDocPkg(param);
