/**
 * admin/preview/spec R7.2 — endpoint interno y cableo de la integración. Los
 * specs SSR del repo son de contrato por inspección de fuente; aquí además se
 * ejercita el handler `POST` con un `Request` sintético (sin dev server).
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { compile } from 'svelte/compiler';
import { getFlexicms } from '@flexicms/core/local-api';
import { createTranslator } from '@flexicms/translations';
import { en } from '@flexicms/translations/languages/en';
import { es } from '@flexicms/translations/languages/es';
import { ca } from '@flexicms/translations/languages/ca';
import { fr } from '@flexicms/translations/languages/fr';
import type { FlexiCmsConfig, PreviewOptions } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';
import { POST } from '../../../packages/astro/src/pages/api/admin/preview';
import { injectApiRoutes } from '../../../packages/astro/src/injector/api';
import { resolveServerPreview } from '../../../packages/astro/src/lib/preview-server';

const read = (path: string): string => readFileSync(`../packages/astro/src/${path}`, 'utf8');

function baseConfig(preview?: (doc: Record<string, unknown>, options: PreviewOptions) => string | null): FlexiCmsConfig {
	return {
		name: 'preview-endpoint-test',
		db: new MemoryDatabase() as unknown as FlexiCmsConfig['db'],
		collections: [
			{ slug: 'pages', fields: [], ...(preview ? { admin: { preview } } : {}) },
			{ slug: 'posts', fields: [] },
		],
		globals: [{ slug: 'site', label: 'Site', fields: [], ...(preview ? { admin: { preview } } : {}) }],
	} as FlexiCmsConfig;
}

async function call(
	body: unknown,
	options: { user?: unknown; cookie?: string } = {},
): Promise<Response> {
	const request = new Request('http://localhost:4321/api/admin/preview', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(options.cookie ? { cookie: options.cookie } : {}),
		},
		body: typeof body === 'string' ? body : JSON.stringify(body),
	});
	return POST({
		request,
		locals: { user: options.user === undefined ? { id: '1' } : options.user },
	} as any);
}

describe('POST /api/admin/preview (R4)', () => {
	it('exige sesión de Admin (R4.1)', async () => {
		const cfg = baseConfig(() => '/preview');
		getFlexicms({ config: cfg });
		const response = await call({ collection: 'pages', doc: {} }, { user: null });
		expect(response.status).toBe(401);
	});

	it('valida el shape antes de tocar la config (R4.2/R4.3)', async () => {
		const cfg = baseConfig(() => '/preview');
		getFlexicms({ config: cfg });
		expect((await call('{no json')).status).toBe(400);
		expect((await call([])).status).toBe(400);
		expect((await call({ doc: {} })).status).toBe(400);
		expect((await call({ collection: 'pages', global: 'site', doc: {} })).status).toBe(400);
		expect((await call({ collection: 42, doc: {} })).status).toBe(400);
		expect((await call({ collection: 'pages', doc: 'no' })).status).toBe(400);
		expect((await call({ collection: 'pages', doc: {}, locale: 7 })).status).toBe(400);
	});

	it('respond 404 si el slug no existe o no declara admin.preview (R4.3)', async () => {
		const cfg = baseConfig(() => '/preview');
		getFlexicms({ config: cfg });
		expect((await call({ collection: 'missing', doc: {} })).status).toBe(404);
		expect((await call({ global: 'missing', doc: {} })).status).toBe(404);
		expect((await call({ collection: 'posts', doc: {} })).status).toBe(404);
	});

	it('resuelve colecciones y globals con locale, req.flexicms y token de la cookie', async () => {
		const seen: PreviewOptions[] = [];
		const cfg = baseConfig((doc, options) => {
			seen.push(options);
			return `/preview/${String(doc.slug)}?locale=${options.locale ?? ''}`;
		});
		getFlexicms({ config: cfg });
		const collection = await call(
			{ collection: 'pages', id: '1', doc: { slug: 'about' }, locale: 'es' },
			{ cookie: 'flexicms-token=jwt-de-sesion' },
		);
		expect(collection.status).toBe(200);
		expect(await collection.json()).toEqual({ url: '/preview/about?locale=es' });
		expect(seen[0].locale).toBe('es');
		expect(seen[0].token).toBe('jwt-de-sesion');
		expect(seen[0].req.flexicms).toBeDefined();
		expect(seen[0].req.user).toEqual({ id: '1' });

		const global = await call({ global: 'site', doc: { slug: 'site' } });
		expect(global.status).toBe(200);
		expect(await global.json()).toEqual({ url: '/preview/site?locale=' });
	});

	it('devuelve url null sin romper si la función rechaza (R2.3/R4.4)', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const cfg = baseConfig((async () => { throw new Error('boom'); }) as any);
		getFlexicms({ config: cfg });
		const response = await call({ collection: 'pages', doc: {} });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ url: null });
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});

	it('la ruta se inyecta en la integración (R4.5)', () => {
		const routes: Array<{ pattern: string; entrypoint: URL | string; prerender: boolean }> = [];
		injectApiRoutes((route) => {
			routes.push(route as { pattern: string; entrypoint: URL | string; prerender: boolean });
		});
		const route = routes.find((item) => item.pattern === '/api/admin/preview');
		expect(route, '/api/admin/preview no está inyectado').toBeDefined();
		const file = fileURLToPath(route!.entrypoint as URL);
		expect(file.replace(/\\/g, '/')).toContain('pages/api/admin/preview.ts');
		expect(existsSync(file)).toBe(true);
		expect(route!.prerender).toBe(false);
	});

	it('el handler no serializa ni expone la función de config (R4.4)', () => {
		const source = readFileSync('../packages/astro/src/pages/api/admin/preview.ts', 'utf8');
		expect(source).toContain('resolvePreviewUrl');
		expect(source).toContain("jsonError('Se requiere una sesión de Admin', 401)");
		expect(source).not.toContain('preview.toString()');
	});
});

describe('Botón Preview en la vista de edición (R3/R5)', () => {
	it('DocForm: mark-up canónico dentro de __right y antes de guardar', () => {
		const src = read('components/admin/DocForm.svelte');
		expect(() => compile(src, { filename: 'DocForm.svelte', generate: 'server' })).not.toThrow();
		const right = src.indexOf('class="admin-docform-actions__right"');
		const firstPreview = src.indexOf('id="preview-button"');
		const firstSave = src.indexOf('class="admin-docform-save"', firstPreview);
		const secondPreview = src.indexOf('id="preview-button"', firstSave);
		const secondSave = src.indexOf('class="admin-docform-save"', secondPreview + 1);
		expect(right).toBeGreaterThan(-1);
		expect(firstPreview).toBeGreaterThan(right);
		expect(firstPreview).toBeLessThan(firstSave);
		expect(secondPreview).toBeLessThan(secondSave);
		expect(src.match(/id="preview-button"/g)).toHaveLength(2); // ramas drafts / sin drafts
		for (const fragment of [
			'aria-label={t(\'form.preview\')}',
			'class="preview-btn"',
			'target="_blank"',
			'rel="noopener noreferrer"',
			'icon icon--externalLink',
			'M16 10.6667V14.6667',
			'stroke-linecap="square"',
			'fetchPreviewUrl',
			'documentPreviewPayload(documentTarget, doc, locale)',
			'autosaveOptions.interval',
			'previewInitialized',
		]) {
			expect(src, `DocForm debe incluir ${fragment}`).toContain(fragment);
		}
		expect(src).not.toContain('<button id="preview-button"');
		// Fase 0.5 movió los estilos compartidos del botón a admin.css.
		expect(read('styles/admin.css')).toContain('.preview-btn .icon .stroke');
		expect(read('styles/admin.css')).toContain('fill: none;');
		expect(read('styles/admin.css')).toContain('stroke: currentColor;');
	});

	it('GlobalView: reutiliza el botón Preview de DocForm para el global', () => {
		const src = read('components/admin/GlobalView.svelte');
		expect(() => compile(src, { filename: 'GlobalView.svelte', generate: 'server' })).not.toThrow();
		expect(src).toContain('<DocForm');
		expect(src).toContain('entity="global"');
		expect(src).toContain('{previewEnabled}');
		expect(src).toContain('{previewURL}');
		const docForm = read('components/admin/DocForm.svelte');
		// El payload global/colección se construye en el helper compartido.
		const endpoints = read('lib/admin/document-endpoints.ts');
		expect(docForm).toContain('documentPreviewPayload(documentTarget, doc, locale)');
		expect(endpoints).toContain("global: target.slug");
		expect(endpoints).toContain("collection: target.slug");
	});

	it('las vistas SSR resuelven la URL inicial y no serializan la función', () => {
		const collection = read('pages/admin/c/[collection]/[id].astro');
		expect(collection).toContain('resolveServerPreview');
		expect(collection).toContain('collection: coll.slug');
		expect(collection).toContain('previewURL={previewURL}');
		expect(collection).toContain('typeof coll?.admin?.preview === "function"');
		const global = read('pages/admin/g/[global].astro');
		expect(global).toContain('resolveServerPreview');
		expect(global).toContain('global: g.slug');
		expect(global).toContain('previewURL={previewURL}');
	});

	it('resolveServerPreview: URL inicial absoluta, locale y null oculta (R3.2)', async () => {
		const cfg = baseConfig((doc, options) => `/preview/${String(doc.slug)}?locale=${options.locale ?? ''}`);
		getFlexicms({ config: cfg });
		const request = new Request('http://localhost:4321/admin/c/pages/1', {
			headers: { cookie: 'flexicms-token=jwt-de-sesion' },
		});
		const url = await resolveServerPreview({
			collection: 'pages',
			doc: { slug: 'about' },
			locale: 'es',
			request,
			user: { id: '1' },
		});
		expect(url).toBe('http://localhost:4321/preview/about?locale=es');

		getFlexicms({ config: baseConfig(() => null) });
		expect(await resolveServerPreview({ collection: 'pages', doc: {}, request, user: { id: '1' } })).toBeNull();
	});

	it('i18n: form.preview existe en en/es/ca/fr (R5.1)', () => {
		const translations = { en, es, ca, fr };
		for (const language of Object.keys(translations) as Array<keyof typeof translations>) {
			const t = createTranslator({ language, fallbackLanguage: 'en', translations });
			expect(t('form.preview')).not.toBe('form.preview');
		}
		const enT = createTranslator({ language: 'en', fallbackLanguage: 'en', translations });
		expect(enT('form.preview')).toBe('Preview');
	});
});

describe('Documentación, ejemplo y script (R6/R7)', () => {
	it('docs-flexicms/admin/preview.md cubre las dos variantes Astro', () => {
		const docs = readFileSync('../docs-flexicms/admin/preview.md', 'utf8').toLowerCase();
		for (const fragment of [
			'admin.preview', 'draft: true', 'previewsecret', 'getflexicms()',
			'co-located', 'separately', 'templates/basic', 'req.flexicms', 'token',
		]) {
			expect(docs, `la doc debe mencionar ${fragment}`).toContain(fragment);
		}
	});

	it('templates/basic: colección con preview, funnel único y ruta real draft-aware', () => {
		const collection = readFileSync('../templates/basic/src/collections/pages.ts', 'utf8');
		expect(collection).toContain('preview: (doc, { locale })');
		expect(collection).toContain('generatePreviewPath');
		const util = readFileSync('../templates/basic/src/utilities/generatePreviewPath.ts', 'utf8');
		expect(util).toContain('collectionPrefixMap');
		const funnel = readFileSync('../templates/basic/src/pages/website/preview.astro', 'utf8');
		expect(funnel).toContain('Astro.locals.user');
		expect(funnel).toContain("searchParams.set('draft', 'true')");
		const slugPage = readFileSync('../templates/basic/src/pages/website/[slug].astro', 'utf8');
		expect(slugPage).toContain('draft: true');
		expect(slugPage).toContain('getFlexicms()');
		expect(slugPage).toContain('Astro.locals.user');
		const middleware = readFileSync('../templates/basic/src/middleware.ts', 'utf8');
		expect(middleware).toContain('isPreviewRoute');
	});

	it('existe el script pnpm test:preview', () => {
		const pkg = JSON.parse(readFileSync('../package.json', 'utf8')) as { scripts: Record<string, string> };
		expect(pkg.scripts['test:preview']).toContain('admin-preview.spec.ts');
	});
});
