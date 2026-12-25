/**
 * Señal de contenido afectado por el asistente (agent-flows R4): custom data
 * part del UI message stream compartido por servidor y host.
 */
export const CHANGED_DATA_PART_NAME = 'flexicms-changed';
export const CHANGED_DATA_PART_TYPE = `data-${CHANGED_DATA_PART_NAME}`;

export interface ChangedContentPayload {
	collections: string[];
	globals: string[];
}

export function isChangedContentPayload(value: unknown): value is ChangedContentPayload {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const record = value as Record<string, unknown>;
	return Array.isArray(record.collections) && Array.isArray(record.globals);
}
