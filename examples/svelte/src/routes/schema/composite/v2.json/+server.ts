import { schemaFileResponse } from '$lib/server/docs/schemaFiles';

export const prerender = true;

export const GET = () => schemaFileResponse('composite', 2);
