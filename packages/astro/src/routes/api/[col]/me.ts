import type { APIRoute } from 'astro';
import { getCollection } from '@flexicms/core/collections';
import { meOperation, missingAuthResponse } from '@flexicms/core/auth/operations';

export const prerender = false;

export const GET: APIRoute = async (context) => {
	const collection = getCollection(context.params.col ?? '');
	if (!collection?.auth) return missingAuthResponse();
	return meOperation(context, collection);
};