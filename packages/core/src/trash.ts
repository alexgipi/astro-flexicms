/**
 * Helpers de papelera (soft delete) compartidos por la Local API, el Admin y el
 * storage de versiones. Una colección con `trash: true` marca sus documentos con
 * `deletedAt` en lugar de borrarlos.
 */

/** `true` cuando el documento está en papelera (tiene `deletedAt` con valor). */
export function isTrashed(
	doc: Record<string, unknown> | null | undefined,
): boolean {
	if (!doc) return false;
	const value = doc.deletedAt;
	if (value === null || value === undefined) return false;
	return String(value).trim() !== '';
}

/** `Where` que matchea los documentos en papelera. */
export function trashedWhere(): Record<string, unknown> {
	return { deletedAt: { exists: true } };
}

/** `Where` que matchea los documentos vivos (nunca tocados por el trash). */
export function notTrashedWhere(): Record<string, unknown> {
	return { deletedAt: { exists: false } };
}
