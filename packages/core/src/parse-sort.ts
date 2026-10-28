import type { SortKey } from '@flexicms/db';

/**
 * Convierte un string de sort Payload (`'createdAt'`, `'-title'`, `'a,-b,c'`)
 * en `SortKey[]` (fields/join `sort`/`defaultSort` y REST `?sort=`).
 * Devuelve `{ error }` si algún segmento está vacío.
 */
export function parseSortParam(sortRaw: string[]): { sort: SortKey[] } | { error: string } {
	const keys = sortRaw.flatMap((raw) =>
		raw
			.split(',')
			.map((s) => s.trim())
			.filter((s) => s !== ''),
	);
	const sort: SortKey[] = [];
	for (const key of keys) {
		const desc = key.startsWith('-');
		const field = key.replace(/^-/, '').trim();
		if (field === '') return { error: 'sort inválido' };
		sort.push({ field, direction: desc ? 'desc' : 'asc' });
	}
	if (sort.length === 0) return { error: 'sort vacío' };
	return { sort };
}