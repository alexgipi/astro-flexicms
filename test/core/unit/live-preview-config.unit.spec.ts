import { describe, expect, it, vi } from 'vitest';
import {
	resolveLivePreviewConfig,
	validateConfig,
} from '@flexicms/core/flexi/config-helpers';
import { resolveLivePreviewUrl } from '@flexicms/core/flexi/live-preview';
import type {
	FlexiCmsConfig,
	FlexiCmsRequest,
	LivePreviewUrlOptions,
} from '@flexicms/core/flexi/types';

function config(overrides: {
	root?: Record<string, unknown>;
	collectionAdmin?: Record<string, unknown>;
	globalAdmin?: Record<string, unknown>;
} = {}): FlexiCmsConfig {
	return {
		name: 'live-preview-config-test',
		collections: [
			{ slug: 'pages', fields: [], ...(overrides.collectionAdmin ? { admin: overrides.collectionAdmin } : {}) },
		],
		globals: [
			{ slug: 'site', label: 'Site', fields: [], ...(overrides.globalAdmin ? { admin: overrides.globalAdmin } : {}) },
		],
		...(overrides.root
			? { admin: { livePreview: { url: '/preview', ...overrides.root } } as FlexiCmsConfig['admin'] }
			: {}),
		db: {} as FlexiCmsConfig['db'],
	} as FlexiCmsConfig;
}

const req = () => ({ flexicms: {}, user: null, routeParams: {} }) as unknown as FlexiCmsRequest;

describe('live-preview R1.7 — validación', () => {
	it('acepta una config válida con breakpoints y slugs existentes', () => {
		expect(validateConfig(config({
			root: {
				collections: ['pages'],
				globals: ['site'],
				breakpoints: [{ label: 'Mobile', name: 'mobile', width: 375, height: 812 }],
			},
		}))).toEqual([]);
	});

	it('rechaza shapes inválidos en raíz y override de entidad', () => {
		const errors = validateConfig(config({
			root: {
				collections: ['missing'],
				globals: 42,
				breakpoints: [{ label: '', name: 'x', width: 0, height: -1 }],
			},
			collectionAdmin: { livePreview: 7 },
			globalAdmin: { livePreview: { url: 7, breakpoints: 'no' } },
		}));
		expect(errors.some((e) => e.includes("admin.livePreview.collections: la entidad 'missing' no existe"))).toBe(true);
		expect(errors).toContain('admin.livePreview.globals debe ser un array de slugs');
		expect(errors.some((e) => e.includes('breakpoints[0].label'))).toBe(true);
		expect(errors.some((e) => e.includes('breakpoints[0].width'))).toBe(true);
		expect(errors.some((e) => e.includes("collection 'pages'.admin.livePreview debe ser boolean o un objeto"))).toBe(true);
		expect(errors.some((e) => e.includes("global 'site'.admin.livePreview.url debe ser un string o una función"))).toBe(true);
	});
});

describe('live-preview R1.3 — merge root→entity', () => {
	it('hereda URL y breakpoints de la raíz y prevalece el override', () => {
		const cfg = config({
			root: {
				collections: ['pages'],
				breakpoints: [{ label: 'Root', name: 'root', width: 100, height: 200 }],
			},
		});
		expect(resolveLivePreviewConfig(cfg, 'pages')).toEqual({
			url: '/preview',
			breakpoints: [{ label: 'Root', name: 'root', width: 100, height: 200 }],
		});

		const overridden = config({
			root: { collections: ['pages'], breakpoints: [{ label: 'Root', name: 'root', width: 100, height: 200 }] },
			collectionAdmin: { livePreview: { url: '/custom' } },
		});
		expect(resolveLivePreviewConfig(overridden, 'pages')).toEqual({
			url: '/custom',
			breakpoints: [{ label: 'Root', name: 'root', width: 100, height: 200 }],
		});
	});

	it('false deshabilita; true hereda la URL raíz; sin URL no se habilita', () => {
		const cfg = config({
			root: { collections: ['pages'] },
			collectionAdmin: { livePreview: false },
			globalAdmin: { livePreview: true },
		});
		expect(resolveLivePreviewConfig(cfg, 'pages')).toBeNull();
		expect(resolveLivePreviewConfig(cfg, 'site')).toEqual({ url: '/preview' });

		const noRootURL = config({ collectionAdmin: { livePreview: {} } }) as FlexiCmsConfig;
		delete noRootURL.admin;
		expect(resolveLivePreviewConfig(noRootURL, 'pages')).toBeNull();
	});
});

describe('live-preview R2 — resolución de URL', () => {
	const base = { doc: { slug: 'about' }, req: req(), token: 'jwt' };

	it('devuelve la URL string de la config', async () => {
		const cfg = config({ root: { collections: ['pages'] } });
		expect(await resolveLivePreviewUrl({ config: cfg, collection: 'pages', ...base })).toEqual({ url: '/preview' });
	});

	it('pasa data, locale, req y los configs de entidad al resolvedor', async () => {
		const seen: LivePreviewUrlOptions[] = [];
		const cfg = config({
			root: {
				collections: ['pages'],
				url: (options: LivePreviewUrlOptions) => {
					seen.push(options);
					return `/preview/${String(options.data.slug)}?locale=${options.locale ?? ''}`;
				},
			},
		});
		const result = await resolveLivePreviewUrl({
			config: cfg,
			collection: 'pages',
			...base,
			locale: 'es',
		});
		expect(result).toEqual({ url: '/preview/about?locale=es' });
		expect(seen[0].collectionConfig?.slug).toBe('pages');
		expect(seen[0].req.flexicms).toBeDefined();
		expect(seen[0].token).toBe('jwt');
	});

	it('convierte null y errores en url null con warning', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const nullCfg = config({ root: { collections: ['pages'], url: () => null } });
		expect(await resolveLivePreviewUrl({ config: nullCfg, collection: 'pages', ...base })).toEqual({ url: null });

		const throwing = config({
			root: { collections: ['pages'], url: () => { throw new Error('boom'); } },
		});
		expect(await resolveLivePreviewUrl({ config: throwing, collection: 'pages', ...base })).toEqual({ url: null });
		expect(warn).toHaveBeenCalledOnce();
		warn.mockRestore();
	});

	it('globals usan globalConfig y una entidad sin preview devuelve null', async () => {
		let slug = '';
		const cfg = config({
			root: {
				globals: ['site'],
				url: (options: LivePreviewUrlOptions) => {
					slug = options.globalConfig?.slug ?? '';
					return '/preview/site';
				},
			},
		});
		expect(await resolveLivePreviewUrl({ config: cfg, global: 'site', ...base })).toEqual({ url: '/preview/site' });
		expect(slug).toBe('site');
		expect(await resolveLivePreviewUrl({ config: cfg, global: 'missing', ...base })).toEqual({ url: null });
	});
});
