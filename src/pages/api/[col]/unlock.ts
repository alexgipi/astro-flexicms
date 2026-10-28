import type { APIRoute } from 'astro';
import { getCollection } from '@flexicms/core/collections';
import { missingAuthResponse, unlockOperation } from '@flexicms/core/auth/operations';

export const prerender = false;

export const POST: APIRoute = async (context) => {
	const collection = getCollection(context.params.col ?? '');
	if (!collection?.auth) return missingAuthResponse();
	return unlockOperation(context, collection);
};