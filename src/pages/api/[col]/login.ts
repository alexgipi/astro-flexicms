import type { APIRoute } from 'astro';
import { getCollection } from '../../../lib/collections';
import { loginOperation, missingAuthResponse } from '../../../lib/auth/operations';

export const prerender = false;

export const POST: APIRoute = async (context) => {
	const collection = getCollection(context.params.col ?? '');
	if (!collection?.auth) return missingAuthResponse();
	return loginOperation(context, collection);
};