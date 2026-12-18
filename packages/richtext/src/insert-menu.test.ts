import { describe, expect, it } from 'vitest';

import {
	buildInsertMenuGroups,
	filterInsertMenuGroups,
	flattenInsertItems,
	hasInsertableItems,
	normalizeInsertQuery,
} from './insert-menu';

const LABELS = {
	h1: 'Título 1',
	h2: 'Título 2',
	h3: 'Título 3',
	h4: 'Título 4',
	h5: 'Título 5',
	h6: 'Título 6',
	'fields.insertGroupLists': 'Listas',
	'fields.insertGroupBasic': 'Básico',
	'fields.insertGroupBlocks': 'Bloques',
};

const BLOCKS = [
	{ slug: 'richContent', label: 'Rich Content' },
	{ slug: 'cta', label: 'Llamada a la acción' },
];

function groups(options: Parameters<typeof buildInsertMenuGroups>[0] = {}) {
	return buildInsertMenuGroups({ labels: LABELS, ...options });
}

function ids(query: string, options: Parameters<typeof buildInsertMenuGroups>[0] = {}) {
	return flattenInsertItems(filterInsertMenuGroups(groups(options), query)).map((item) => item.id);
}

describe('buildInsertMenuGroups (R5.10)', () => {
	it('agrupa Lists/Basic/Blocks en orden, sin paragraph ni controles inline', () => {
		const result = groups({ blocks: BLOCKS });
		expect(result.map((g) => g.id)).toEqual(['lists', 'basic', 'blocks']);
		expect(result.map((g) => g.label)).toEqual(['Listas', 'Básico', 'Bloques']);
		const all = flattenInsertItems(result);
		expect(all.map((i) => i.id)).not.toContain('paragraph');
		for (const inline of ['bold', 'italic', 'link', 'hardBreak']) {
			expect(all.map((i) => i.id)).not.toContain(inline);
		}
		expect(result[0].items.map((i) => i.id)).toEqual(['orderedList', 'bulletList']);
		expect(result[1].items.map((i) => i.id)).toEqual([
			'h1',
			'h2',
			'h3',
			'h4',
			'h5',
			'h6',
			'blockquote',
			'codeBlock',
			'horizontalRule',
		]);
		expect(result[2].items.map((i) => i.id)).toEqual(['block:richContent', 'block:cta']);
		expect(result[2].items[0].label).toBe('Rich Content');
		expect(result[2].items[0].blockSlug).toBe('richContent');
	});

	it('deriva del schema efectivo: omite features deshabilitadas y grupos vacíos', () => {
		const result = groups({
			features: ['h2', 'blockquote', 'bulletList'],
			blocks: [],
		});
		expect(result.map((g) => g.id)).toEqual(['lists', 'basic']);
		expect(result[0].items.map((i) => i.id)).toEqual(['bulletList']);
		expect(result[1].items.map((i) => i.id)).toEqual(['h2', 'blockquote']);
		expect(hasInsertableItems(result)).toBe(true);

		const noBlocksFeature = groups({ features: ['bold', 'italic'], blocks: BLOCKS });
		// Sin features de bloque no hay Lists ni Basic; los bloques declarados sí forman Blocks.
		expect(noBlocksFeature.map((g) => g.id)).toEqual(['blocks']);
	});

	it('sin bloques no existe el grupo Blocks', () => {
		const result = groups({ features: ['h1'], blocks: [] });
		expect(result.map((g) => g.id)).toEqual(['basic']);
	});
});

describe('filtro sin input visible (R5.10)', () => {
	it('normaliza minúsculas, diacríticos y separadores', () => {
		expect(normalizeInsertQuery('Título 1')).toBe('titulo1');
		expect(normalizeInsertQuery('HEADING-1')).toBe('heading1');
		expect(normalizeInsertQuery('bullet_list')).toBe('bulletlist');
		expect(ids('titulo1')).toEqual(['h1']);
		expect(ids('Título 1')).toEqual(['h1']);
		expect(ids('titulo_1')).toEqual(['h1']);
	});

	it('query vacía devuelve todo', () => {
		const all = ids('', { blocks: BLOCKS });
		expect(all).toEqual([
			'orderedList',
			'bulletList',
			'h1',
			'h2',
			'h3',
			'h4',
			'h5',
			'h6',
			'blockquote',
			'codeBlock',
			'horizontalRule',
			'block:richContent',
			'block:cta',
		]);
	});

	it('cumple los ejemplos del contrato', () => {
		expect(ids('h1')).toEqual(['h1']);
		for (const query of ['he', 'hea', 'head', 'headi', 'headin', 'heading', 'headings']) {
			expect(ids(query), query).toEqual(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
		}
		expect(ids('heading1')).toEqual(['h1']);
		expect(ids('titulo1')).toEqual(['h1']);
		expect(ids('list')).toEqual(['orderedList', 'bulletList']);
		expect(ids('lists')).toEqual(['orderedList', 'bulletList']);
		expect(ids('ul')).toEqual(['bulletList']);
		expect(ids('rich', { blocks: BLOCKS })).toEqual(['block:richContent']);
	});

	it('sin resultados devuelve grupos vacíos y conserva el menú abierto', () => {
		expect(filterInsertMenuGroups(groups({ blocks: BLOCKS }), 'zzzz')).toEqual([]);
		expect(ids('zzzz')).toEqual([]);
	});

	it('prioriza exacto > prefijo > subsecuencia conservando el orden en empates', () => {
		// `quote` exacto gana a una subsecuencia dentro del mismo grupo.
		expect(ids('quote')).toEqual(['blockquote']);
		// `code` exacto gana a `codeBlock` (prefijo) en Basic.
		expect(ids('code')).toEqual(['codeBlock']);
		// `h1` exacto gana y solo devuelve Heading 1.
		expect(ids('h1')).toEqual(['h1']);
		const filtered = filterInsertMenuGroups(groups(), 'h1');
		expect(filtered[0].items[0].id).toBe('h1');
		// Orden de declaración en empates.
		expect(ids('list')).toEqual(['orderedList', 'bulletList']);
	});

	it('indexa slug y label de bloques y los alias block/blocks', () => {
		expect(ids('cta', { blocks: BLOCKS })).toEqual(['block:cta']);
		expect(ids('llamada', { blocks: BLOCKS })).toEqual(['block:cta']);
		expect(ids('blocks', { blocks: BLOCKS })).toEqual(['block:richContent', 'block:cta']);
	});
});
