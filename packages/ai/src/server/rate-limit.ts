/** Almacén enchufable del rate limit por usuario y perfil (R6.2). */
export interface RateLimitStore {
	/** Registra una petición; devuelve `true` si está permitida. */
	consume(key: string, limit: number, windowMs: number): boolean | Promise<boolean>;
}

/**
 * Default en proceso (ventana deslizante de 60s). Limitación documentada:
 * cada instancia del servidor tiene su propio contador (multi-instancia).
 */
export function createMemoryRateLimitStore(options?: { now?: () => number }): RateLimitStore {
	const buckets = new Map<string, number[]>();
	const now = options?.now ?? (() => Date.now());
	return {
		consume(key, limit, windowMs) {
			const current = now();
			const cutoff = current - windowMs;
			const existing = buckets.get(key) ?? [];
			const recent = existing.filter((timestamp) => timestamp > cutoff);
			if (recent.length >= limit) {
				buckets.set(key, recent);
				return false;
			}
			recent.push(current);
			buckets.set(key, recent);
			// Evita crecimiento sin límite de claves inactivas.
			if (buckets.size > 5000) {
				for (const [candidate, timestamps] of buckets) {
					if (!timestamps.some((timestamp) => timestamp > cutoff)) buckets.delete(candidate);
				}
			}
			return true;
		},
	};
}
