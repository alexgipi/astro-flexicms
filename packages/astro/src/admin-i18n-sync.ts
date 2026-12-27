/** Puente por-isla de cambio de idioma del Admin (i18n R5.8/R5.9). */
export const ADMIN_I18N_CHANGE_EVENT = 'flexicms:admin-language-change';

export interface AdminLanguageChangeDetail {
	language: string;
	instanceId: string;
}

/**
 * Devuelve el idioma a aplicar solo si el evento pertenece a la misma
 * instancia Admin y el idioma está habilitado en el selector.
 */
export function nextAdminLanguageFromChange(
	detail: unknown,
	instanceId: string,
	availableLanguages: readonly string[],
): string | null {
	if (!detail || typeof detail !== 'object') return null;
	const record = detail as Partial<AdminLanguageChangeDetail>;
	if (record.instanceId !== instanceId) return null;
	if (typeof record.language !== 'string' || !availableLanguages.includes(record.language)) {
		return null;
	}
	return record.language;
}
