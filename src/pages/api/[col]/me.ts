import type { APIRoute } from 'astro';
import { getCollection } from '../../../lib/collections';
import { meOperation, missingAuthResponse } from '../../../lib/auth/operations';

export const prerender = false;

export const GET: APIRoute = async (context) => {
	const collection = getCollection(context.params.col ?? '');
	if (!collection?.auth) return missingAuthResponse();
	return meOperation(context, collection);
};