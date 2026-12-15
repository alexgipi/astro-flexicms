import { resolveClientHref, type PreviewPayload } from './preview-client';

export type { PreviewPayload as LivePreviewPayload } from './preview-client';

/**
 * live-preview/spec R2: re-evalúa la URL del iframe en el endpoint interno.
 * Igual que `admin/preview/`, la URL relativa se resuelve contra el origin del
 * Admin; la función de config nunca se serializa a la isla.
 */
export async function fetchLivePreviewUrl(payload: PreviewPayload): Promise<string | null> {
	try {
		const response = await fetch('/api/admin/live-preview/url', {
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
