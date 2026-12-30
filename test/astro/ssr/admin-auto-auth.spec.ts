import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { getCollection } from '@flexicms/core/collections';
import { createFlexicms } from '@flexicms/core/local-api';
import { en } from '@flexicms/translations/languages/en';
import { es } from '@flexicms/translations/languages/es';
import { ca } from '@flexicms/translations/languages/ca';
import { fr } from '@flexicms/translations/languages/fr';
import {
	attemptAdminAutoLogin,
	isAdminAutoLoginPath,
	resolveAdminAutoLoginTarget,
	sanitizeAdminRedirect,
} from '../../../packages/astro/src/lib/admin-auto-login';
import {
	autoRefreshDelayMs,
	autoRefreshLeadSeconds,
	autoRefreshRetryDelayMs,
	resolveRefreshedExp,
} from '../../../packages/astro/src/lib/admin-auto-refresh';
import type { AdminAutoLoginConfig, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';

const read = (path: string) => readFileSync(`../packages/astro/src/${path}`, 'utf8');

function makeConfig(autoLogin?: false | AdminAutoLoginConfig): FlexiCmsConfig {
	const db = new MemoryDatabase();
	return {
		name: 'admin-auto-auth-test',
		secret: 'admin-auto-auth-test-secret',
		db,
		...(autoLogin !== undefined ? { admin: { autoLogin } } : {}),
		collections: [
			{
				slug: 'users',
				labels: { singular: 'User', plural: 'Users' },
				auth: true,
				fields: [{ name: 'name', type: 'text', label: 'Name' }],
			},
		],
	} as unknown as FlexiCmsConfig;
}

async function seedUser(config: FlexiCmsConfig) {
	const flexicms = createFlexicms(config);
	await flexicms.create({
		collection: 'users',
		data: { email: 'dev@example.com', username: 'dev', password: 'FlexiTest-2026!', name: 'Dev' },
	});
	return flexicms;
}

function compileOK(path: string, generate: 'server' | 'client') {
	const source = read(path);
	expect(() => compile(source, { filename: path, generate })).not.toThrow();
	return source;
}

describe('autoLogin (I4–I6)', () => {
	it('modo completo autentica en middleware, setea cookie y redirige al destino', async () => {
		const config = makeConfig({ email: 'dev@example.com', password: 'FlexiTest-2026!' });
		const flexicms = await seedUser(config);
		const collection = getCollection('users', config)!;
		const res = await attemptAdminAutoLogin({
			config,
			collection,
			request: new Request('http://localhost/admin/c/posts'),
			target: '/admin/c/posts?page=2',
			flexicms,
		});
		expect(res).toBeInstanceOf(Response);
		expect(res!.status).toBe(302);
		expect(res!.headers.get('location')).toBe('/admin/c/posts?page=2');
		expect(res!.headers.get('cache-control')).toBe('no-store');
		expect(res!.headers.get('set-cookie')).toContain('flexicms-token=');
		expect(res!.headers.get('set-cookie')).toContain('HttpOnly');
	});

	it('prefillOnly no inicia sesión y credenciales inválidas no lanzan ni redirigen', async () => {
		const prefillConfig = makeConfig({
			email: 'dev@example.com',
			password: 'FlexiTest-2026!',
			prefillOnly: true,
		});
		const prefillFlexicms = await seedUser(prefillConfig);
		expect(
			await attemptAdminAutoLogin({
				config: prefillConfig,
				collection: getCollection('users', prefillConfig)!,
				request: new Request('http://localhost/admin/c/posts'),
				target: '/admin/c/posts',
				flexicms: prefillFlexicms,
			}),
		).toBeNull();

		const wrongConfig = makeConfig({ email: 'dev@example.com', password: 'wrong-password' });
		const wrongFlexicms = await seedUser(wrongConfig);
		expect(
			await attemptAdminAutoLogin({
				config: wrongConfig,
				collection: getCollection('users', wrongConfig)!,
				request: new Request('http://localhost/admin/c/posts'),
				target: '/admin/c/posts',
				flexicms: wrongFlexicms,
			}),
		).toBeNull();
	});

	it('no aplica a rutas de logout/reset/verify ni a un destino /admin/login', async () => {
		const config = makeConfig({ email: 'dev@example.com', password: 'FlexiTest-2026!' });
		const flexicms = await seedUser(config);
		const collection = getCollection('users', config)!;
		for (const path of ['/admin/logout', '/admin/forgot-password', '/admin/reset/token', '/admin/verify/token', '/admin/unauthorized', '/admin/create-first-user']) {
			expect(isAdminAutoLoginPath(path)).toBe(false);
		}
		expect(isAdminAutoLoginPath('/admin')).toBe(true);
		expect(isAdminAutoLoginPath('/admin/login')).toBe(true);
		expect(isAdminAutoLoginPath('/admin/c/posts')).toBe(true);

		expect(
			await attemptAdminAutoLogin({
				config,
				collection,
				request: new Request('http://localhost/admin/login'),
				target: '/admin/login',
				flexicms,
			}),
		).toBeNull();
	});

	it('resuelve destinos seguros y sanea open redirects/loops', () => {
		expect(sanitizeAdminRedirect('/admin/c/posts?x=1')).toBe('/admin/c/posts?x=1');
		expect(sanitizeAdminRedirect('https://evil.example')).toBe('/admin');
		expect(sanitizeAdminRedirect('//evil.example')).toBe('/admin');
		expect(sanitizeAdminRedirect('/\\evil')).toBe('/admin');
		expect(sanitizeAdminRedirect('/admin/login')).toBe('/admin');
		expect(
			resolveAdminAutoLoginTarget('/admin/login', '?redirect=%2Fadmin%2Fc%2Fposts', new URLSearchParams('redirect=/admin/c/posts')),
		).toBe('/admin/c/posts');
		expect(resolveAdminAutoLoginTarget('/admin/c/posts', '?page=2', new URLSearchParams('page=2'))).toBe(
			'/admin/c/posts?page=2',
		);
	});
});

describe('autoRefresh — cálculo de intervalo y cableado (I1–I3)', () => {
	it('margen de refresco: 60 s o 10% de la vida del token', () => {
		expect(autoRefreshLeadSeconds(3600)).toBe(60);
		expect(autoRefreshLeadSeconds(100)).toBe(10);
		expect(autoRefreshLeadSeconds(5)).toBe(1);
	});

	it('delay hasta el refresco, exp derivado y backoff', () => {
		const nowMs = 1_000_000_000_000;
		const nowSeconds = Math.floor(nowMs / 1000);
		expect(autoRefreshDelayMs(nowSeconds + 100, 3600, nowMs)).toBe(40_000);
		expect(autoRefreshDelayMs(nowSeconds - 5, 3600, nowMs)).toBe(0);
		expect(resolveRefreshedExp(123456, 3600, nowMs)).toBe(123456);
		expect(resolveRefreshedExp(undefined, 3600, nowMs)).toBe(nowSeconds + 3600);
		expect(autoRefreshRetryDelayMs(0)).toBe(5_000);
		expect(autoRefreshRetryDelayMs(1)).toBe(10_000);
		expect(autoRefreshRetryDelayMs(10)).toBe(300_000);
	});

	it('el componente cliente refresca en segundo plano sin recargar y redirige si la sesión es inválida', () => {
		const source = compileOK('components/admin/AutoRefresh.svelte', 'server');
		compileOK('components/admin/AutoRefresh.svelte', 'client');
		expect(source).toContain('/refresh-token');
		expect(source).toContain("method: 'POST'");
		expect(source).toContain("credentials: 'same-origin'");
		expect(source).toContain('visibilitychange');
		expect(source).toContain('res.status === 401 || res.status === 403');
		expect(source).toContain('/admin/login?redirect=');
		expect(source).toContain('autoRefreshRetryDelayMs');
		expect(source).not.toContain('location.reload');
	});

	it('AdminLayout monta AutoRefresh solo con sesión y admin.autoRefresh', () => {
		const layout = read('layouts/AdminLayout.astro');
		expect(layout).toContain('AutoRefresh');
		expect(layout).toContain('flexicmsConfig.admin?.autoRefresh');
		expect(layout).toContain('Astro.locals.strategy === "local-jwt"');
		expect(layout).toContain('getAdminUserCollection(flexicmsConfig)');
		expect(layout).toContain('Astro.locals.exp');
		expect(layout).toContain('tokenExpirationSeconds');
		expect(layout).toContain('client:load');
	});
});

describe('autoLogin — wiring Admin (I4–I6)', () => {
	it('middleware intenta autoLogin completo cuando no hay sesión y expone locals.exp', () => {
		const middleware = read('middleware.ts');
		expect(middleware).toContain('getAdminAutoLoginConfig(config)');
		expect(middleware).toContain('attemptAdminAutoLogin');
		expect(middleware).toContain('warnAdminAutoLoginInProduction(config)');
		expect(middleware).toContain('context.locals.exp = resolution.exp ?? null');
	});

	it('LoginForm y la página de login aplican prefillOnly sin auto-autenticar', () => {
		const form = compileOK('components/admin/LoginForm.svelte', 'server');
		compileOK('components/admin/LoginForm.svelte', 'client');
		expect(form).toContain('prefill');
		expect(form).toContain('prefill?.email');
		expect(form).toContain('prefill?.password');
		expect(form).toContain("t('auth.username')");
		expect(form).toContain('fetch(`/api/${collection}/login`');

		const page = read('pages/admin/login.astro');
		expect(page).toContain('autoLogin?.prefillOnly === true');
		expect(page).toContain('loginPrefill');
		expect(page).toContain('prefill={loginPrefill}');
	});

	it('autoLogin passwords no se pasan al formulario si no es prefillOnly', () => {
		const page = read('pages/admin/login.astro');
		expect(page).toContain("autoLogin?.prefillOnly === true");
		expect(page).not.toContain('autoLogin.password}');
	});

	it('traducción auth.username presente en los 4 idiomas', () => {
		for (const catalog of [en, es, ca, fr]) {
			expect(catalog.auth).toHaveProperty('username');
			expect(String(catalog.auth.username).length).toBeGreaterThan(0);
		}
	});
});
