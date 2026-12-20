import { describe, expect, it } from 'vitest';
import {
	attachRelationshipTreePaths,
	computeTreeLevels,
	computeTreePaths,
	formatTreeCell,
	isTreeSortActive,
	resolveTreeField,
	TREE_LEVEL_MARKER,
} from '@flexicms/core/admin/collection-tree';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';

describe('collection tree (spec admin-panel/collection-tree)', () => {
	it('calcula niveles por cadena de parent, con huérfanos y ciclos', () => {
		const nodes = [
			{ id: 'root' },
			{ id: 'a', parent: 'root' },
			{ id: 'b', parent: 'a' },
			{ id: 'orphan', parent: 'missing' },
			{ id: 'cycle1', parent: 'cycle2' },
			{ id: 'cycle2', parent: 'cycle1' },
		];
		const levels = computeTreeLevels(nodes, 'parent');
		expect(levels).toEqual({
			root: 0,
			a: 1,
			b: 2,
			orphan: 0,
			cycle1: 0,
			cycle2: 0,
		});
		// Objetos poblados y IDs numéricos se normalizan igual.
		expect(computeTreeLevels([{ id: 7 }, { id: 8, parent: { id: 7 } }], 'parent')).toEqual({ 7: 0, 8: 1 });
	});

	it('construye rutas raíz → documento con etiquetas, huérfanos y ciclos', () => {
		const nodes = [
			{ id: 'root', title: 'Clothing' },
			{ id: 'pants', parent: 'root', title: 'Pants' },
			{ id: 'men', parent: 'pants', title: 'Men' },
			{ id: 'orphan', parent: 'missing', title: 'Hats' },
			{ id: 'cycle1', parent: 'cycle2', title: 'C1' },
			{ id: 'cycle2', parent: 'cycle1', title: 'C2' },
		];
		const paths = computeTreePaths(nodes, 'parent', 'title');
		expect(paths.root).toEqual([{ id: 'root', label: 'Clothing' }]);
		expect(paths.men).toEqual([
			{ id: 'root', label: 'Clothing' },
			{ id: 'pants', label: 'Pants' },
			{ id: 'men', label: 'Men' },
		]);
		expect(paths.orphan).toEqual([{ id: 'orphan', label: 'Hats' }]);
		expect(paths.cycle1).toEqual([{ id: 'cycle1', label: 'C1' }]);
		expect(computeTreePaths([{ id: 7, title: 'Root' }, { id: 8, parent: { id: 7 }, title: 'Child' }], 'parent', 'title')).toEqual({
			7: [{ id: '7', label: 'Root' }],
			8: [{ id: '7', label: 'Root' }, { id: '8', label: 'Child' }],
		});
	});

	it('adjunta __flexicmsTreePath a relaciones pobladas con árbol activo (SSR)', async () => {
		const nodes = [
			{ id: 'root', title: 'Clothing' },
			{ id: 'pants', title: 'Pants', parent: 'root' },
			{ id: 'men', title: 'Men', parent: 'pants' },
		];
		const flexicms = {
			find: async () => ({ docs: nodes }),
		} as unknown as Parameters<typeof attachRelationshipTreePaths>[0];
		const config = {
			collections: [
				{
					slug: 'categories',
					defaultSort: 'order',
					fields: [],
					admin: { useAsTitle: 'title', tree: { parentField: 'parent', sortField: 'order' } },
				},
			],
		} as unknown as Parameters<typeof attachRelationshipTreePaths>[1];
		const owner = {
			fields: [{ name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true }],
		} as unknown as Parameters<typeof attachRelationshipTreePaths>[2];
		const doc = {
			id: 'p1',
			categories: [
				{ id: 'men', title: 'Men' },
				{ id: 'root', title: 'Clothing' },
			],
		};
		const result = await attachRelationshipTreePaths(flexicms, config, owner, doc);
		const categories = result.categories as Array<{ __flexicmsTreePath?: Array<{ label: string }> }>;
		expect(categories[0].__flexicmsTreePath?.map((segment) => segment.label)).toEqual(['Clothing', 'Pants', 'Men']);
		expect(categories[1].__flexicmsTreePath?.map((segment) => segment.label)).toEqual(['Clothing']);
	});

	it('prefija los guiones solo a partir del nivel 1', () => {
		expect(TREE_LEVEL_MARKER).toBe('— ');
		expect(formatTreeCell('Clothing', 0)).toBe('Clothing');
		expect(formatTreeCell('T-shirts', 1)).toBe('— T-shirts');
		expect(formatTreeCell('Men', 2)).toBe('— — Men');
	});

	it('resuelve la columna destino con field → useAsTitle → primera visible', () => {
		const base: Collection = {
			slug: 'categories',
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'parent', type: 'relationship', relationTo: 'categories' },
			],
			admin: { tree: { parentField: 'parent', sortField: 'order' } },
		};
		expect(resolveTreeField(base, ['id', 'title'])).toBe('id', 'sin field ni useAsTitle cae a la primera columna visible');
		expect(resolveTreeField({ ...base, admin: { ...base.admin, useAsTitle: 'title' } }, ['id', 'title'])).toBe('title');
		expect(resolveTreeField({ ...base, admin: { ...base.admin, tree: { parentField: 'parent', sortField: 'order', field: 'slug' } } })).toBe('slug');
		expect(resolveTreeField({ ...base, admin: { useAsTitle: 'title' } })).toBeUndefined();
	});

	it('solo activa el árbol con el sort jerárquico y sin sort explícito', () => {
		const tree: Collection = {
			slug: 'categories',
			defaultSort: 'order',
			fields: [],
			admin: { tree: { parentField: 'parent', sortField: 'order' } },
		};
		expect(isTreeSortActive(tree)).toBe(true);
		expect(isTreeSortActive(tree, [])).toBe(true);
		expect(isTreeSortActive(tree, ['title'])).toBe(false);
		expect(isTreeSortActive(tree, true)).toBe(false);
		expect(isTreeSortActive({ ...tree, defaultSort: 'createdAt' })).toBe(false);
		expect(isTreeSortActive({ ...tree, defaultSort: 'order,-title' })).toBe(true);
		expect(isTreeSortActive({ ...tree, defaultSort: undefined })).toBe(false);
		expect(isTreeSortActive({ ...tree, admin: undefined })).toBe(false);
	});

	it('valida parentField self-referencial singular, campo destino y sortField coherente', () => {
		const config = (admin: unknown, defaultSort = 'order'): FlexiCmsConfig => ({
			name: 'tree-test',
			db: {} as FlexiCmsConfig['db'],
			collections: [{
				slug: 'categories',
				defaultSort,
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'order', type: 'text' },
					{ name: 'parent', type: 'relationship', relationTo: 'categories' },
					{ name: 'other', type: 'relationship', relationTo: 'posts' },
					{ name: 'many', type: 'relationship', relationTo: 'categories', hasMany: true },
				],
				admin: admin as never,
			}, { slug: 'posts', fields: [] }],
		});
		expect(validateConfig(config({ tree: { parentField: 'parent', field: 'title', sortField: 'order' } }))).toEqual([]);
		expect(validateConfig(config({ useAsTitle: 'title', tree: { parentField: 'parent', sortField: 'order' } }))).toEqual([]);
		expect(validateConfig(config({ tree: { parentField: 'other', sortField: 'order' } })).some((e) => e.includes('propia colección'))).toBe(true);
		expect(validateConfig(config({ tree: { parentField: 'many', sortField: 'order' } })).some((e) => e.includes('singular'))).toBe(true);
		expect(validateConfig(config({ tree: { parentField: 'missing', sortField: 'order' } })).some((e) => e.includes('singular'))).toBe(true);
		expect(validateConfig(config({ tree: { parentField: 'parent', field: 'missing', sortField: 'order' } })).some((e) => e.includes('.field'))).toBe(true);
		expect(validateConfig(config({ tree: { parentField: 'parent' } })).some((e) => e.includes('.sortField'))).toBe(true);
		expect(validateConfig(config({ tree: { parentField: 'parent', sortField: 'title' } })).some((e) => e.includes('.sortField'))).toBe(true);
		expect(validateConfig(config({ tree: { parentField: 'parent', sortField: 'order' } }, 'createdAt')).some((e) => e.includes('.sortField'))).toBe(true);
	});
});
