/**
 * live-preview/spec R4/R5: Svelte 5 envuelve los `$state` profundos en
 * Proxies que el algoritmo de structured clone de `window.postMessage` no
 * puede serializar (`DataCloneError`). Este helper devuelve una copia plana
 * profunda recorriendo el objeto: los proxies se leen de forma transparente
 * (sus traps devuelven los valores reales) y la copia resultante ya es un
 * objeto plain clonable.
 *
 * Sin dependencia de los exports de `svelte` (`snapshot` no está disponible
 * en el entry de SSR/Node, y este módulo se importa durante el SSR de las
 * islas): funciona igual en navegador, SSR y vitest.
 *
 * - `File`/`Blob`/`Date`/`RegExp` pasan tal cual: postMessage los clona de
 *   forma nativa y así se preserva su identidad.
 * - Las funciones se descartan (no son serializables y no tienen sentido en
 *   el estado de un documento).
 * - Los ciclos se cortan con un `WeakMap` de visitados.
 */
export function toCloneableData(data: Record<string, unknown>): Record<string, unknown> {
	return unwrap(data, new WeakMap<object, unknown>()) as Record<string, unknown>;
}

function unwrap(value: unknown, seen: WeakMap<object, unknown>): unknown {
	if (value === null || typeof value !== 'object') {
		return typeof value === 'function' ? undefined : value;
	}
	if (seen.has(value)) return seen.get(value);

	if (Array.isArray(value)) {
		const copy: unknown[] = [];
		seen.set(value, copy);
		for (const item of value) copy.push(unwrap(item, seen));
		return copy;
	}

	// Objetos exóticos que postMessage clona de forma nativa: pasan tal cual.
	if (
		value instanceof File ||
		value instanceof Blob ||
		value instanceof Date ||
		value instanceof RegExp
	) {
		return value;
	}

	const copy: Record<string, unknown> = {};
	seen.set(value, copy);
	for (const key of Object.keys(value)) {
		const item = unwrap((value as Record<string, unknown>)[key], seen);
		if (item !== undefined) copy[key] = item;
	}
	return copy;
}
