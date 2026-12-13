/**
 * admin/preview/spec R7.2 — endpoint interno y cableo de la integración. Los
 * specs SSR del repo son de contrato por inspección de fuente; aquí además se
 * ejercita el handler `POST` con un `Request` sintético (sin dev server).
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { getFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig, PreviewOptions } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';
import { POST } from '../../../packages/astro/src/pages/api/admin/preview';
import { injectApiRoutes } from '../../../packages/astro/src/injector/api';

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
		const cfg = baseConfig(async () => { throw new Error('boom'); });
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
