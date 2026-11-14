import { describe, expect, it, vi } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { isAdminResourceHidden, isHiddenAdminResourcePath } from '../../../packages/astro/src/lib/admin-navigation';
import { buildGroupedAdminNavigation } from '../../../packages/astro/src/lib/admin-navigation-model';

function config(overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'navigation-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [{ slug: 'posts', fields: [] }],
		globals: [{ slug: 'settings', label: 'Settings', fields: [] }],
		...overrides,
	};
}

describe('Admin navigation config', () => {
	it('accepts navigation options on collections and globals', () => {
		expect(validateConfig(config({
			collections: [{ slug: 'posts', fields: [], admin: { group: { en: 'Content', es: 'Contenido' }, hidden: (user) => user?.role === 'blocked' } }],
			globals: [{ slug: 'settings', label: 'Settings', fields: [], admin: { group: 'Content', hidden: false } }],
		}))).toEqual([]);
	});

	it('merges collection and global links by localized group label', () => {
		const groups = buildGroupedAdminNavigation(
			[
				{ slug: 'posts', labels: { plural: { en: 'Posts', es: 'Artículos' } }, admin: { group: { en: 'Content', es: 'Contenido' } } },
				{ slug: 'pages', admin: { group: false } },
				{ slug: 'media', admin: { group: undefined } },
			],
			[{ slug: 'settings', label: 'Settings', admin: { group: { en: 'Content', es: 'Contenido' } } }],
			'es',
			'en',
		);
		expect(groups).toHaveLength(1);
		expect(groups[0].label).toBe('Contenido');
		expect(groups[0].entries).toEqual([
			{ kind: 'collection', slug: 'posts', label: 'Artículos', href: '/admin/c/posts' },
			{ kind: 'global', slug: 'settings', label: 'Settings', href: '/admin/g/settings' },
		]);
		expect(groups[0].preferenceIDs).toHaveLength(1);
		expect(groups[0].legacyLabels).toEqual(['Content', 'Contenido']);
	});

	it('keeps preference IDs stable when localized groups merge or split by language', () => {
		const collections = [
			{ slug: 'posts', admin: { group: { en: 'Content', es: 'Contenido' } } },
			{ slug: 'media', admin: { group: { en: 'Content', es: 'Multimedia' } } },
		];
		const english = buildGroupedAdminNavigation(collections, [], 'en', 'en');
		const spanish = buildGroupedAdminNavigation(collections, [], 'es', 'en');
		expect(english).toHaveLength(1);
		expect(spanish).toHaveLength(2);
		expect(english[0].preferenceIDs).toHaveLength(2);
		expect(spanish.flatMap((section) => section.preferenceIDs).sort()).toEqual(english[0].preferenceIDs);
	});

	it('rejects invalid groups and hidden values with resource and property names', () => {
		const errors = validateConfig(config({
			collections: [{ slug: 'posts', fields: [], admin: { group: { en: 4 }, hidden: 'yes' } as any }],
			globals: [{ slug: 'settings', label: 'Settings', fields: [], admin: { group: {}, hidden: 1 } as any }],
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringMatching(/collection 'posts'\.admin\.group/),
			expect.stringMatching(/collection 'posts'\.admin\.hidden/),
			expect.stringMatching(/global 'settings'\.admin\.group/),
			expect.stringMatching(/global 'settings'\.admin\.hidden/),
		]));
	});

	it('fails closed and caches the hidden callback once per SSR request', () => {
		const hidden = vi.fn(() => true);
		const resource = { slug: 'posts', fields: [], admin: { hidden } } as any;
		const requestLocals = {};
		expect(isAdminResourceHidden(resource, null, requestLocals)).toBe(true);
		expect(isAdminResourceHidden(resource, null, requestLocals)).toBe(true);
		expect(hidden).toHaveBeenCalledTimes(1);

		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const broken = { ...resource, slug: 'broken', admin: { hidden: () => { throw new Error('callback failed'); } } };
			expect(isAdminResourceHidden(broken, null)).toBe(true);
			expect(error).toHaveBeenCalledOnce();
		} finally {
			error.mockRestore();
		}
	});

	it('protects nested collection/global routes without applying to API paths', () => {
		const value = config({
			collections: [{ slug: 'posts', fields: [], admin: { hidden: true } }],
			globals: [{ slug: 'settings', label: 'Settings', fields: [], admin: { hidden: true } }],
		});
		for (const path of [
			'/admin/c/posts', '/admin/c/posts/create', '/admin/c/posts/1',
			'/admin/c/posts/trash', '/admin/c/posts/1/versions/2',
			'/admin/g/settings', '/admin/g/settings/versions/2',
		]) expect(isHiddenAdminResourcePath(value, path, null)).toBe(true);
		expect(isHiddenAdminResourcePath(value, '/api/posts', null)).toBe(false);
		expect(isHiddenAdminResourcePath(value, '/admin/c/unknown', null)).toBe(false);
	});
});
