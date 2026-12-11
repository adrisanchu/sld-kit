import type { ParamMatcher } from '@sveltejs/kit';

/** A docs page's markdown copy: `/docs/<pkg>/<path>.md`. */
export const match: ParamMatcher = (param) => param.endsWith('.md');
