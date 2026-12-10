import type { ParamMatcher } from '@sveltejs/kit';

/** `/docs/<pkg>/…` exists only for the documented packages. */
export const match: ParamMatcher = (param) => param === 'schema' || param === 'core';
