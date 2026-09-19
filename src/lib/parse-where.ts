import qs from 'qs';
import type { Where } from './db';

function normalizeExists(obj: unknown): void {
	if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return;

	for (const [key, value] of Object.entries(obj)) {
		if (key === 'exists' && typeof value === 'string') {
			(obj as Record<string, unknown>)[key] = value === 'true';
		} else {
			normalizeExists(value);
		}
	}
}

export function parseWhere(params: URLSearchParams): { where: Where } | { error: string } {
	const keys = [...params.keys()];
	if (keys.length === 0) return { where: {} };

	if (keys.some((k) => k.startsWith('where['))) {
		const raw = [...params.entries()]
			.filter(([k]) => k.startsWith('where['))
			.map(([k, v]) => `${decodeURIComponent(k)}=${decodeURIComponent(v)}`)
			.join('&');
		const parsed = qs.parse(raw, { depth: 20 });
		const where = (parsed.where ?? parsed) as Where;
		normalizeExists(where);
		return { where };
	}

	const whereRaw = params.get('where');
	if (whereRaw === null) return { where: {} };

	try {
		const obj: unknown = JSON.parse(whereRaw);
		if (typeof obj === 'object' && obj !== null && !Array.isArray(obj)) {
			return { where: obj as Where };
		}
	} catch {
		// not JSON
	}

	return { error: 'where no es JSON válido ni query-string Payload válido' };
}
