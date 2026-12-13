export interface PreviewPayload {
	collection?: string;
	global?: string;
	id?: string | number;
	doc: Record<string, unknown>;
	locale?: string;
}

/** R2.1: la relativa se resuelve contra el origin del documento (en cliente). */
export function resolveClientHref(url: string | null): string | null {
	if (!url) return null;
	try {
		return new URL(url, window.location.origin).toString();
	} catch {
		return null;
	}
}

/**
 * R3.3/R4: única vía de re-evaluación con el estado del formulario sin
 * guardar. La función de config solo se evalúa en el endpoint del servidor.
 */
export async function fetchPreviewUrl(payload: PreviewPayload): Promise<string | null> {
	try {
		const response = await fetch('/api/admin/preview', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload),
		});
		if (!response.ok) return null;
		const body = await response.json() as { url?: unknown };
		return resolveClientHref(typeof body.url === 'string' ? body.url : null);
	} catch {
		return null;
	}
}
