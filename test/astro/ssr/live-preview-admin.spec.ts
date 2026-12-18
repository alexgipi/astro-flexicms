/**
 * live-preview/spec R2/R3/R8 — endpoint interno, inyección de ruta, cableo de
 * las islas y cobertura docs/ejemplo. Los specs SSR del repo comprueban el
 * contrato por inspección de fuente y ejercitan los handlers directamente.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compile } from 'svelte/compiler';
import { getFlexicms } from '@flexicms/core/local-api';
import { createTranslator } from '@flexicms/translations';
import { en } from '@flexicms/translations/languages/en';
import { es } from '@flexicms/translations/languages/es';
import { ca } from '@flexicms/translations/languages/ca';
import { fr } from '@flexicms/translations/languages/fr';
import { DOCUMENT_EVENT_TYPE, LIVE_PREVIEW_MESSAGE_TYPE } from '@flexicms/live-preview';
import type { FlexiCmsConfig, LivePreviewUrlOptions } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';
import { POST } from '../../../packages/astro/src/pages/api/admin/live-preview/url';
import { injectApiRoutes } from '../../../packages/astro/src/injector/api';
import { toCloneableData } from '../../../packages/astro/src/lib/live-preview-clone';
import { createLivePreviewEmitter } from '../../../packages/astro/src/lib/live-preview-emitter';

const root = (...parts: string[]) => `../${parts.join('/')}`;
const read = (path: string): string => readFileSync(root(...path.split('/')), 'utf8');

function baseConfig(url: (options: LivePreviewUrlOptions) => string | null): FlexiCmsConfig {
	return {
		name: 'live-preview-admin-test',
		db: new MemoryDatabase() as unknown as FlexiCmsConfig['db'],
		collections: [
			{ slug: 'pages', fields: [] },
			{ slug: 'posts', fields: [], admin: { livePreview: { url } } },
		],
		globals: [{ slug: 'site', label: 'Site', fields: [] }],
		admin: { livePreview: { url, collections: ['pages'], globals: ['site'] } },
	} as FlexiCmsConfig;
}

async function call(body: unknown, options: { user?: unknown; cookie?: string } = {}): Promise<Response> {
	const request = new Request('http://localhost:4321/api/admin/live-preview/url', {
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

describe('POST /api/admin/live-preview/url (R2)', () => {
	it('exige sesión de Admin y valida el shape', async () => {
		getFlexicms({ config: baseConfig(() => '/preview') });
		expect((await call({ collection: 'pages', doc: {} }, { user: null })).status).toBe(401);
		expect((await call('{no json')).status).toBe(400);
		expect((await call([])).status).toBe(400);
		expect((await call({ doc: {} })).status).toBe(400);
		expect((await call({ collection: 'pages', global: 'site', doc: {} })).status).toBe(400);
		expect((await call({ collection: 42, doc: {} })).status).toBe(400);
		expect((await call({ collection: 'pages', doc: 'no' })).status).toBe(400);
		expect((await call({ collection: 'pages', doc: {}, locale: 7 })).status).toBe(400);
	});

	it('404 si la entidad no habilita livePreview', async () => {
		getFlexicms({ config: baseConfig(() => '/preview') });
		expect((await call({ collection: 'posts', doc: {} })).status).toBe(200);
		expect((await call({ global: 'missing', doc: {} })).status).toBe(404);
		const cfg = baseConfig(() => '/preview');
		cfg.admin = undefined;
		getFlexicms({ config: cfg });
		expect((await call({ collection: 'pages', doc: {} })).status).toBe(404);
	});

	it('resuelve colecciones y globals con doc, locale, req y token; sin serializar la función', async () => {
		const seen: LivePreviewUrlOptions[] = [];
		const cfg = baseConfig((options) => {
			seen.push(options);
			return `/preview/${String(options.data.slug)}?locale=${options.locale ?? ''}`;
		});
		getFlexicms({ config: cfg });
		const collection = await call(
			{ collection: 'pages', id: '1', doc: { slug: 'about' }, locale: 'es' },
			{ cookie: 'flexicms-token=jwt-de-sesion' },
		);
		expect(collection.status).toBe(200);
		expect(await collection.json()).toEqual({ url: '/preview/about?locale=es' });
		expect(seen[0].req.flexicms).toBeDefined();
		expect(seen[0].token).toBe('jwt-de-sesion');

		const global = await call({ global: 'site', doc: { slug: 'site' } });
		expect(await global.json()).toEqual({ url: '/preview/site?locale=' });
		expect(cfg.admin?.livePreview).toBeDefined();
	});

	it('null y excepciones se convierten en url null con warning', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		getFlexicms({ config: baseConfig(() => null) });
		expect(await (await call({ collection: 'pages', doc: {} })).json()).toEqual({ url: null });
		getFlexicms({ config: baseConfig(() => { throw new Error('boom'); }) });
		expect(await (await call({ collection: 'pages', doc: {} })).json()).toEqual({ url: null });
		expect(warn).toHaveBeenCalledOnce();
		warn.mockRestore();
	});
});

describe('R2.5 — inyección de la ruta', () => {
	it('registra /api/admin/live-preview/url como prerender: false', () => {
		const routes: Array<{ pattern: string; entrypoint: URL; prerender?: boolean }> = [];
		injectApiRoutes((route) => { routes.push(route as any); });
		const route = routes.find((r) => r.pattern === '/api/admin/live-preview/url');
		expect(route).toBeDefined();
		expect(route?.prerender).toBe(false);
		expect(existsSync(fileURLToPath(route!.entrypoint))).toBe(true);
	});
});

describe('R3/R4/R5 — islas Admin', () => {
	it('compila DocForm y GlobalView con panel, emisores y popup', () => {
		for (const file of [
			'components/admin/DocForm.svelte',
			'components/admin/GlobalView.svelte',
			'components/admin/LivePreview/LivePreview.svelte',
			'components/admin/LivePreview/LivePreviewPopup.svelte',
		]) {
			const compiled = compile(read(`packages/astro/src/${file}`), { filename: file, generate: 'client' });
			expect(compiled.js.code.length).toBeGreaterThan(100);
		}
		const docform = read('packages/astro/src/components/admin/DocForm.svelte');
		expect(docform).toContain('createLivePreviewEmitter');
		expect(docform).toContain('sendDocumentEvent(saveAction)');
		expect(docform).toContain('sendFormState()');
		expect(docform).toContain('collection-edit--is-live-previewing={livePreviewPanelOpen}');
		expect(docform).toContain('onPopupOpen={handleLivePreviewPopup}');
		const globalView = read('packages/astro/src/components/admin/GlobalView.svelte');
		expect(globalView).toContain('<DocForm');
		expect(globalView).toContain('entity="global"');
		expect(globalView).toContain('{livePreviewEnabled}');
		expect(globalView).toContain('{livePreviewURL}');
	});

	it('el panel usa floating-ui y una sola URL para iframe y enlace externo', () => {
		const panel = read('packages/astro/src/components/admin/LivePreview/LivePreview.svelte');
		const popup = read('packages/astro/src/components/admin/LivePreview/LivePreviewPopup.svelte');
		expect(popup).toContain('computePosition');
		expect(popup).toContain('autoUpdate');
		expect(panel).toContain('<LivePreviewPopup');
		expect(panel).toContain('src={frameUrl}');
		expect(panel).toContain('href={frameUrl || "#"}');
		expect(panel).toContain('oninput={onWidthInput}');
		expect(panel).toContain('oninput={onHeightInput}');
		expect(panel).toContain('selectedBreakpoint = "custom"');
		expect(panel).toContain('scale(${zoom / 100})');
		expect(panel).not.toContain('http://localhost:4321');
		expect(panel).not.toContain('previewSecret=');
	});

	it('el Admin no fuerza reload del iframe: el refresh vive en el frontend (R3.4)', () => {
		// Parity con Payload: RefreshRouteOnSave vive en el consumidor. El Admin
		// solo navega si la URL cambió; forzar `iframe.src` tras cada save
		// provocaba doble refresh y flash en el iframe.
		const emitter = read('packages/astro/src/lib/live-preview-emitter.ts');
		expect(emitter).not.toContain('args.reload');
		expect(emitter).not.toContain('reloadWhenUnchanged');
		const panel = read('packages/astro/src/components/admin/LivePreview/LivePreview.svelte');
		expect(panel).not.toContain('reloadToken');
		expect(panel).not.toContain('iframe.src');
		for (const file of ['DocForm.svelte', 'GlobalView.svelte']) {
			const view = read(`packages/astro/src/components/admin/${file}`);
			expect(view).not.toContain('reloadToken');
		}
		const serverDocs = read('docs-flexicms/live-preview/server-side.md');
		expect(serverDocs).toContain('el Admin no hace nada');
	});

	it('el emisor usa los discriminadores versionados y valida el origin', () => {
		const emitter = read('packages/astro/src/lib/live-preview-emitter.ts');
		expect(emitter).toContain('DOCUMENT_EVENT_TYPE');
		expect(emitter).toContain('LIVE_PREVIEW_MESSAGE_TYPE');
		expect(emitter).toContain('event.origin !== targetOrigin()');
		expect(DOCUMENT_EVENT_TYPE).toBe('flexicms-document-event');
		expect(LIVE_PREVIEW_MESSAGE_TYPE).toBe('flexicms-live-preview');
	});

	it('i18n del toolbar en los cuatro idiomas', () => {
		for (const language of [en, es, ca, fr]) {
			expect(language.form.livePreviewResponsive).toBeTruthy();
			expect(language.form.livePreviewCustom).toBeTruthy();
			expect(language.form.livePreviewZoom).toBeTruthy();
			expect(language.form.livePreviewOpenWindow).toBeTruthy();
		}
		const t = createTranslator({ language: 'es', fallbackLanguage: 'en', translations: { en, es, ca, fr } });
		expect(t('form.livePreviewCustom')).not.toBe('form.livePreviewCustom');
	});
});

describe('R8 — docs, ejemplo y script', () => {
	it('publica docs de los dos modos y ejemplo co-ubicado', () => {
		expect(read('docs-flexicms/live-preview/overview.md')).toContain('Responsive');
		expect(read('docs-flexicms/live-preview/server-side.md')).toContain('isDocumentEvent');
		expect(read('docs-flexicms/live-preview/client-side.md')).toContain('useLivePreview');
		expect(read('docs-flexicms/README.md')).toContain('live-preview/overview.md');
		expect(read('templates/basic/src/components/website/LivePreviewPost.svelte')).toContain('useLivePreview');
		expect(read('templates/basic/src/pages/website/posts/[slug].astro')).toContain('client:load');
		expect(read('templates/basic/src/pages/website/[slug].astro')).toContain('navigate(');
		expect(read('templates/basic/src/pages/website/[slug].astro')).toContain('ClientRouter');
		expect(read('templates/basic/src/layouts/Layout.astro')).toContain('clientRouter');
		expect(read('docs-flexicms/live-preview/server-side.md')).toContain('ClientRouter');
		expect(read('templates/basic/src/collections/posts.ts')).toContain('livePreview:');
	});

	it('registra el script pnpm test:live-preview', () => {
		const pkg = JSON.parse(readFileSync('../package.json', 'utf8'));
		expect(pkg.scripts['test:live-preview']).toContain('live-preview-admin.spec.ts');
	});
});

describe('R4/R5 — serialización del postMessage (DataCloneError de proxies de $state)', () => {
	it('el emisor pasa el form state por toCloneableData antes de postMessage', () => {
		const emitter = read('packages/astro/src/lib/live-preview-emitter.ts');
		expect(emitter).toContain('toCloneableData');
	});

	it('devuelve una copia plana profunda de un objeto plain', () => {
		const data = { title: 'x', nested: { body: 'y', list: [1, 2, { a: 3 }] } };
		const cloneable = toCloneableData(data);
		expect(cloneable).toEqual(data);
		expect(cloneable).not.toBe(data);
		expect((cloneable.nested as Record<string, unknown>)).not.toBe(data.nested);
		// La copia debe ser serializable por structured clone (lo que usa postMessage).
		expect(() => structuredClone(cloneable)).not.toThrow();
	});

	it('desenvuelve proxies (la causa del DataCloneError) en objetos clonables', () => {
		const target = { title: 'x', nested: { body: 'y' } };
		const proxy = new Proxy(target, {});
		// Un proxy no es serializable para postMessage/structuredClone: es el
		// error reportado con el form state de Svelte 5 ($state profundo).
		expect(() => structuredClone(proxy)).toThrow();
		const cloneable = toCloneableData(proxy);
		expect(cloneable).toEqual(target);
		expect(cloneable).not.toBe(proxy);
		expect(() => structuredClone(cloneable)).not.toThrow();
	});

	it('preserva File/Date tal cual y descarta funciones', () => {
		const file = new File(['a'], 'a.png');
		const date = new Date('2026-12-15T00:00:00.000Z');
		const cloneable = toCloneableData({
			file,
			date,
			fn: () => 'no serializable',
			nested: { fn: function notSerializable() { return 1; } },
		});
		expect(cloneable.file).toBe(file);
		expect(cloneable.date).toBe(date);
		expect(cloneable.fn).toBeUndefined();
		expect((cloneable.nested as Record<string, unknown>).fn).toBeUndefined();
		expect(() => structuredClone(cloneable)).not.toThrow();
	});

	it('corta ciclos sin colgar y sin perder los datos', () => {
		const data: Record<string, unknown> = { title: 'x' };
		data.self = data;
		const cloneable = toCloneableData(data);
		expect(cloneable.title).toBe('x');
		expect(cloneable.self).toBe(cloneable);
		expect(() => structuredClone(cloneable)).not.toThrow();
	});
});

describe('R5 — form state vivo vs documento guardado', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('sendFormState envía el estado del form, sendDocumentEvent el guardado', async () => {
		const origin = 'http://localhost:4321';
		const posted: Array<Record<string, unknown>> = [];
		const target = {
			postMessage: (data: Record<string, unknown>) => { posted.push(data); },
		};
		vi.stubGlobal('window', { location: { origin } });
		vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ url: '/preview' }), { status: 200 })));

		const emitter = createLivePreviewEmitter({
			getDocument: () => ({ title: 'GUARDADO' }),
			getFormState: () => ({ title: 'VIVO' }),
			getTarget: () => target as unknown as Window,
			getURL: () => `${origin}/preview`,
			isActive: () => true,
			payload: () => ({ collection: 'posts', doc: { title: 'VIVO' } }),
			setURL: () => {},
		});
		emitter.handleMessage({
			origin,
			data: { type: LIVE_PREVIEW_MESSAGE_TYPE, ready: true, mode: 'client' },
		} as MessageEvent);

		await emitter.sendFormState();
		expect(posted.at(-1)?.data).toEqual({ title: 'VIVO' });
		const fetchesBefore = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
		await emitter.sendFormState();
		expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(fetchesBefore);
		await emitter.sendDocumentEvent('draft');
		expect(posted.at(-1)?.data).toEqual({ title: 'GUARDADO' });
		expect(posted.at(-1)?.action).toBe('draft');
	});

	it('en modo server (default) no emite form state y solo hace ACK al ready', async () => {
		const origin = 'http://localhost:4321';
		const posted: Array<Record<string, unknown>> = [];
		const target = {
			postMessage: (data: Record<string, unknown>) => { posted.push(data); },
		};
		vi.stubGlobal('window', { location: { origin } });
		const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: '/preview' }), { status: 200 }));
		vi.stubGlobal('fetch', fetchSpy);

		const emitter = createLivePreviewEmitter({
			getDocument: () => ({ title: 'GUARDADO' }),
			getFormState: () => ({ title: 'VIVO' }),
			getTarget: () => target as unknown as Window,
			getURL: () => `${origin}/preview`,
			isActive: () => true,
			payload: () => ({ collection: 'posts', doc: { title: 'VIVO' } }),
			setURL: () => {},
		});
		emitter.handleMessage({
			origin,
			data: { type: LIVE_PREVIEW_MESSAGE_TYPE, ready: true, mode: 'server' },
		} as MessageEvent);
		// ACK de handshake sin datos de formulario.
		expect(posted).toHaveLength(1);
		expect(posted[0]).toMatchObject({ type: LIVE_PREVIEW_MESSAGE_TYPE, ack: true });
		expect(posted[0]?.data).toBeUndefined();

		const postedBefore = posted.length;
		await emitter.sendFormState();
		expect(posted).toHaveLength(postedBefore);
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(emitter.ready).toBe(true);
	});

	it('DocForm alimenta el emisor con toBody() como estado vivo', () => {
		const docform = read('packages/astro/src/components/admin/DocForm.svelte');
		expect(docform).toContain('getFormState: () => toBody()');
	});
});
