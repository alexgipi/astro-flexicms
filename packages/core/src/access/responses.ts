const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const jsonResponse = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

export { forbiddenResponse, notFoundResponse } from '../api/errors';
