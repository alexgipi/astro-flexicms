export function parseBooleanQueryParam(
	params: URLSearchParams,
	name: string,
): { value: boolean | undefined } | { error: string } {
	const raw = params.get(name);
	if (raw === null) return { value: undefined };
	if (raw === 'true') return { value: true };
	if (raw === 'false') return { value: false };
	return { error: `${name} debe ser boolean (true o false)` };
}

export const AUTOSAVE_REVISION_HEADER = 'x-flexicms-autosave-revision';

export function parseAutosaveRevision(
	headers: Headers,
	autosave: boolean | undefined,
): { value: number | undefined } | { error: string } {
	const raw = headers.get(AUTOSAVE_REVISION_HEADER);
	if (raw === null) return { value: undefined };
	if (autosave !== true) return { error: `${AUTOSAVE_REVISION_HEADER} requiere autosave=true` };
	if (!/^\d+$/.test(raw)) return { error: `${AUTOSAVE_REVISION_HEADER} debe ser un entero >= 0` };
	const value = Number(raw);
	if (!Number.isSafeInteger(value)) return { error: `${AUTOSAVE_REVISION_HEADER} debe ser un entero >= 0` };
	return { value };
}
