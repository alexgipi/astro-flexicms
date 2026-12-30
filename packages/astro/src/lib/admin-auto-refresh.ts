/** Margen máximo (segundos) antes de `exp` para lanzar el refresco silencioso. */
export const AUTO_REFRESH_MAX_LEAD_SECONDS = 60;

/** Margen de refresco: 60 s o 10% de la vida del token, lo que sea menor (mínimo 1 s). */
export function autoRefreshLeadSeconds(tokenExpiration: number): number {
	const lifetime = Number.isFinite(tokenExpiration) && tokenExpiration > 0 ? tokenExpiration : 0;
	return Math.max(1, Math.min(AUTO_REFRESH_MAX_LEAD_SECONDS, Math.floor(lifetime / 10) || 1));
}

/** Milisegundos hasta el próximo refresco programado a partir de `exp` (segundos Unix). */
export function autoRefreshDelayMs(
	exp: number,
	tokenExpiration: number,
	nowMs: number = Date.now(),
): number {
	const remaining = exp - Math.floor(nowMs / 1000);
	const delaySeconds = Math.max(0, remaining - autoRefreshLeadSeconds(tokenExpiration));
	return Math.min(delaySeconds * 1000, 2_147_483_647);
}

/** `exp` devuelto por `refresh-token`; si la respuesta lo omite, deriva del `tokenExpiration`. */
export function resolveRefreshedExp(
	dataExp: unknown,
	tokenExpiration: number,
	nowMs: number = Date.now(),
): number {
	if (typeof dataExp === 'number' && Number.isFinite(dataExp)) return dataExp;
	return Math.floor(nowMs / 1000) + tokenExpiration;
}

/** Backoff exponencial acotado a 5 min para reintentos de red/5xx. */
export function autoRefreshRetryDelayMs(retryCount: number): number {
	const attempt = Math.max(0, Math.floor(retryCount));
	const seconds = Math.min(300, 5 * 2 ** Math.min(attempt, 6));
	return seconds * 1000;
}
