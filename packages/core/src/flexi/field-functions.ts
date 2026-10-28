/** Función de campo serializada a `fn.toString()` (R3.3). */
export interface SerializedFieldFunction {
	__flexicmsFn: string;
}

export function isSerializedFieldFunction(value: unknown): value is SerializedFieldFunction {
	return Boolean(
		value &&
			typeof value === 'object' &&
			typeof (value as SerializedFieldFunction).__flexicmsFn === 'string',
	);
}

/** Serializa una función con `fn.toString()`; devuelve `null` si no es función. */
export function serializeFieldFunction(fn: unknown): SerializedFieldFunction | null {
	if (typeof fn !== 'function') return null;
	return { __flexicmsFn: fn.toString() };
}

/**
 * Rehidrata una función serializada con `new Function('return (' + source + ')')()` (R3.3).
 * Devuelve `null` si el valor no es una función serializada o falla la rehidratación.
 */
export function rehydrateFieldFunction<T = unknown>(value: unknown): T | null {
	if (!isSerializedFieldFunction(value)) return null;
	try {
		// eslint-disable-next-line no-new-func
		return new Function(`return (${value.__flexicmsFn})`)() as T;
	} catch {
		if ((import.meta as any).env?.DEV) {
			console.warn('FlexiCMS: no se pudo rehidratar la función de campo', value.__flexicmsFn);
		}
		return null;
	}
}
