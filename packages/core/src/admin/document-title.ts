/**
 * Calcula el título visible de un documento para el breadcrumb del Admin.
 *
 * Paridad exacta con `DocForm` (src/components/admin/DocForm.svelte):
 * string no vacío → number finito → boolean → fallback (id del documento).
 * Acceso directo a `doc[useAsTitle]` (sin path punteado) para no cambiar
 * comportamiento respecto al form.
 */
export function documentTitle(
	useAsTitle: string | undefined,
	doc: Record<string, unknown> | null | undefined,
	fallback: string,
): string {
	const value = useAsTitle && doc ? doc[useAsTitle] : undefined;
	if (typeof value === "string" && value.trim() !== "") return value;
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	if (typeof value === "boolean") return String(value);
	return fallback;
}
