import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { resolvePreviewHref, resolvePreviewUrl } from '@flexicms/core/flexi/preview';
import type {
	Collection,
	FlexiCmsConfig,
	FlexiCmsRequest,
	PreviewFunction,
} from '@flexicms/core/flexi/types';

function config(overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'preview-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [{ slug: 'pages', fields: [] }],
		...overrides,
	};
}

const preview: PreviewFunction = (doc, { locale, req, token }) => {
	// R1.3/R1.4: la función recibe el doc, locale, req.flexicms y token de sesión.
	void req.flexicms.find;
	void locale;
	void token;
	return `/preview/${String(doc.id)}`;
};

describe('Admin preview config (R1)', () => {
	it('acepta preview como función en colecciones y globals', () => {
		const globalPreview: PreviewFunction = async () => null;
		expect(validateConfig(config({
			collections: [{ slug: 'pages', fields: [], admin: { preview } }],
			globals: [{ slug: 'site', label: 'Site', fields: [], admin: { preview: globalPreview } }],
		}))).toEqual([]);
	});

	it('rechaza preview declarado y no-función con el slug del recurso', () => {
		const errors = validateConfig(config({
			collections: [{ slug: 'pages', fields: [], admin: { preview: '/preview' } as any }],
			globals: [{ slug: 'site', label: 'Site', fields: [], admin: { preview: 42 } as any }],
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringMatching(/collection 'pages'\.admin\.preview debe ser una función/),
			expect.stringMatching(/global 'site'\.admin\.preview debe ser una función/),
		]));
	});

	it('tipa la firma (doc, options) y admite retorno síncrono y async', () => {
		const collection: Collection = { slug: 'pages', fields: [], admin: { preview } };
		expectTypeOf(collection.admin?.preview).toEqualTypeOf<PreviewFunction | undefined>();
		expectTypeOf(preview).returns.toEqualTypeOf<
			string | null | undefined | Promise<string | null | undefined>
		>();
	});
});

function requestFor(cfg: FlexiCmsConfig, locale?: string): FlexiCmsRequest {
	return Object.assign(new Request('http://localhost:4321/admin/c/pages/1'), {
		flexicms: { find: () => undefined },
		user: { id: '1' },
		routeParams: {},
		config: cfg,
		...(locale !== undefined ? { locale } : {}),
	}) as unknown as FlexiCmsRequest;
}

describe('resolvePreviewUrl (R2)', () => {
	it('usa URL absolutas tal cual y deja las relativas sin resolver en el helper', async () => {
		const absolute: FlexiCmsConfig = config({
			collections: [{ slug: 'pages', fields: [], admin: { preview: () => 'https://example.com/p/1' } }],
		});
		const relative: FlexiCmsConfig = config({
			collections: [{ slug: 'pages', fields: [], admin: { preview: () => '/preview/pages/1' } }],
		});
		const args = { collection: 'pages', doc: { id: 1 }, req: requestFor(absolute), token: null };
		expect(await resolvePreviewUrl({ config: absolute, ...args })).toEqual({ url: 'https://example.com/p/1' });
		expect(await resolvePreviewUrl({ config: relative, ...args })).toEqual({ url: '/preview/pages/1' });
		expect(resolvePreviewHref('/preview/pages/1', 'http://localhost:4321')).toBe('http://localhost:4321/preview/pages/1');
		expect(resolvePreviewHref('https://example.com/p/1', 'http://localhost:4321')).toBe('https://example.com/p/1');
		expect(resolvePreviewHref(null, 'http://localhost:4321')).toBeNull();
	});

	it('oculta el botón con null/undefined y cuando el recurso no declara preview', async () => {
		const cfg = config({
			collections: [
				{ slug: 'pages', fields: [], admin: { preview: () => null } },
				{ slug: 'posts', fields: [], admin: { preview: async () => undefined } },
				{ slug: 'media', fields: [] },
			],
		});
		for (const collection of ['pages', 'posts', 'media']) {
			expect(await resolvePreviewUrl({ config: cfg, collection, doc: {}, req: requestFor(cfg), token: null })).toEqual({ url: null });
		}
	});

	it('acepta async y entrega locale, req.flexicms y token de sesión', async () => {
		const seen: unknown[] = [];
		const cfg = config({
			collections: [{
				slug: 'pages',
				fields: [],
				admin: {
					preview: async (doc, options) => {
						seen.push([doc, options.locale, options.req.flexicms, options.token]);
						return `/preview/${String(doc.slug)}`;
					},
				},
			}],
		});
		const req = requestFor(cfg, 'es');
		const result = await resolvePreviewUrl({
			config: cfg,
			collection: 'pages',
			doc: { slug: 'about' },
			locale: 'es',
			req,
			token: 'jwt-de-sesion',
		});
		expect(result).toEqual({ url: '/preview/about' });
		expect(seen).toEqual([[{ slug: 'about' }, 'es', req.flexicms, 'jwt-de-sesion']]);
	});

	it('resuelve globals y registra warnings sin romper la vista si la función falla', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const cfg = config({
			globals: [
				{ slug: 'site', label: 'Site', fields: [], admin: { preview: () => '/site' } },
				{ slug: 'broken', label: 'Broken', fields: [], admin: { preview: () => { throw new Error('boom'); } } },
				{ slug: 'rejected', label: 'Rejected', fields: [], admin: { preview: async () => { throw new Error('async boom'); } } },
			],
		});
		expect(await resolvePreviewUrl({ config: cfg, global: 'site', doc: {}, req: requestFor(cfg), token: null })).toEqual({ url: '/site' });
		for (const global of ['broken', 'rejected']) {
			expect(await resolvePreviewUrl({ config: cfg, global, doc: {}, req: requestFor(cfg), token: null })).toEqual({ url: null });
		}
		expect(warn).toHaveBeenCalledTimes(2);
		warn.mockRestore();
	});
});
