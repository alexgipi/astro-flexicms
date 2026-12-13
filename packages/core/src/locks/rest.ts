import { parseBooleanQueryParam } from '../versions/rest';

/**
 * admin/locked-documents/spec R4.1: `overrideLock` llega como query string o
 * como flag booleano estricto en el body JSON de PATCH/DELETE. El body
 * prevalece sobre la query; un valor no booleano se rechaza con 400.
 */
export function parseOverrideLock(
	params: URLSearchParams,
	body?: Record<string, unknown> | null,
): { value: boolean | undefined } | { error: string } {
	const fromQuery = parseBooleanQueryParam(params, 'overrideLock');
	if ('error' in fromQuery) return fromQuery;
	const fromBody = body?.overrideLock;
	if (fromBody !== undefined) {
		if (typeof fromBody !== 'boolean') return { error: 'overrideLock debe ser boolean (true o false)' };
		return { value: fromBody };
	}
	return { value: fromQuery.value };
}
