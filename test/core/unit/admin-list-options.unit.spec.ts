import { describe, expect, it } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { resolveAdminListLimit, resolveAdminListPagination, DEFAULT_LIMIT, PER_PAGE_OPTIONS } from '@flexicms/core/pagination';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

function config(admin?: unknown): FlexiCmsConfig {
	return {
		name: 'admin-list-options-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [
			{ slug: 'articles', fields: [], ...(admin === undefined ? {} : { admin: admin as any }) },
		],
	};
}

describe('Collection Admin list options', () => {
	it('preserves defaults and resolves custom page sizes independently per collection', () => {
		expect(resolveAdminListPagination()).toEqual({ defaultLimit: 10, limits: PER_PAGE_OPTIONS });
		expect(resolveAdminListPagination({})).toEqual({ defaultLimit: 10, limits: PER_PAGE_OPTIONS });
		expect(resolveAdminListPagination({ limits: [20, 40] })).toEqual({ defaultLimit: 20, limits: [20, 40] });
		expect(resolveAdminListPagination({ defaultLimit: 40, limits: [20, 40] })).toEqual({ defaultLimit: 40, limits: [20, 40] });
		expect(resolveAdminListPagination({ defaultLimit: 30 })).toEqual({ defaultLimit: 30, limits: PER_PAGE_OPTIONS });
		expect(DEFAULT_LIMIT).toBe(10);
	});

	it('normalizes invalid query limits to each collection default and accepts only its effective options', () => {
		const articles = resolveAdminListPagination({ defaultLimit: 40, limits: [20, 40] });
		const pages = resolveAdminListPagination({ limits: [15, 30] });
		expect(resolveAdminListLimit(20, articles)).toBe(20);
		expect(resolveAdminListLimit(999, articles)).toBe(40);
		expect(resolveAdminListLimit(25, pages)).toBe(15);
		expect(resolveAdminListLimit(30, pages)).toBe(30);
	});

	it('accepts plain and localized descriptions and valid pagination config', () => {
		expect(validateConfig(config({
			description: { en: 'Manage articles', es: 'Administra artículos' },
			pagination: { defaultLimit: 40, limits: [20, 40] },
		}))).toEqual([]);
		expect(validateConfig(config({ description: 'All articles' }))).toEqual([]);
		expect(validateConfig(config({ pagination: { limits: [25, 50] } }))).toEqual([]);
		const multipleCollections: FlexiCmsConfig = {
			...config(),
			collections: [
				{ slug: 'articles', fields: [], admin: { pagination: { defaultLimit: 40, limits: [20, 40] } } },
				{ slug: 'pages', fields: [], admin: { pagination: { limits: [15, 30] } } },
			],
		};
		expect(validateConfig(multipleCollections)).toEqual([]);
		expect(resolveAdminListPagination(multipleCollections.collections[0].admin?.pagination)).toEqual({ defaultLimit: 40, limits: [20, 40] });
		expect(resolveAdminListPagination(multipleCollections.collections[1].admin?.pagination)).toEqual({ defaultLimit: 15, limits: [15, 30] });
	});

	it('reports invalid descriptions and pagination options with collection and option paths', () => {
		const errors = validateConfig(config({
			description: { en: '' },
			pagination: { defaultLimit: 0, limits: [10, 10] },
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringMatching(/collection 'articles'\.admin\.description/),
			expect.stringMatching(/collection 'articles'\.admin\.pagination\.defaultLimit/),
			expect.stringMatching(/collection 'articles'\.admin\.pagination\.limits/),
		]));
	});

	it('rejects empty, non-positive, non-integer and inconsistent limits', () => {
		for (const pagination of [
			{ limits: [] },
			{ limits: [10, -1] },
			{ limits: [10.5] },
			{ limits: [20, 40], defaultLimit: 10 },
			{ defaultLimit: -5 },
		]) {
			expect(validateConfig(config({ pagination })).some((error) => error.includes('.admin.pagination'))).toBe(true);
		}
	});
});
