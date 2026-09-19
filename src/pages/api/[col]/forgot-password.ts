import type { APIRoute } from 'astro';
import { getCollection } from '../../../lib/collections';
import { forgotPasswordOperation, missingAuthResponse } from '../../../lib/auth/operations';

export const prerender = false;

export const POST: APIRoute = async (context) => {
	const collection = getCollection(context.params.col ?? '');
	if (!collection?.auth) return missingAuthResponse();
	return forgotPasswordOperation(context, collection);
};