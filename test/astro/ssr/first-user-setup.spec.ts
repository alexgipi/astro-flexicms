import { describe, it, expect } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * first-user-setup (R2/R3/R5.4/R5.6): rutas del Admin, formulario dinámico,
 * i18n y regresiones HTTP. Las comprobaciones de fuente cubren el contrato de
 * las páginas; las HTTP live (con `TEST_LIVE`) prueban redirects y regresión
 * en `/api/*` contra el dev server.
 */

const read = (path: string): string => readFileSync(`../packages/astro/src/${path}`, 'utf8');

describe('first-user-setup: rutas del Admin (R2)', () => {
	it('/admin/login redirige al alta solo durante el estado vacío, conservando el redirect válido', () => {
		const login = read('pages/admin/login.astro');
		assert.ok(login.includes('getFirstUserState'), 'El login debe consultar el estado inicial');
		assert.ok(login.includes('/admin/create-first-user'), 'El login debe redirigir al alta inicial');
		assert.ok(login.includes('Astro.redirect') && login.includes('302'), 'La redirección debe ser 302');
		assert.ok(login.includes('validRedirect'), 'Debe conservar solo un ?redirect= válido');
	});

	it('el middleware solo añade la ruta pública; el resto de rutas no comprueban el vacío', () => {
		const middleware = read('middleware.ts');
		assert.ok(
			middleware.includes("'/admin/create-first-user'"),
			'La ruta del alta debe ser pública para el bootstrap',
		);
		const adminPages = ['pages/admin/index.astro', 'pages/admin/c/[collection].astro'];
		for (const page of adminPages) {
			assert.ok(
				!read(page).includes('getFirstUserState'),
				`${page} no debe comprobar el estado vacío (R2.1)`,
			);
		}
	});

	it('las rutas nuevas están registradas en los injectors de la integración', () => {
		const adminInjector = read('injector/admin.ts');
		assert.ok(
			adminInjector.includes("'/admin/create-first-user'"),
			'La página del alta debe inyectarse como ruta del Admin',
		);
		const apiInjector = read('injector/api.ts');
		assert.ok(
			apiInjector.includes("'/api/admin/create-first-user'"),
			'El endpoint del bootstrap debe inyectarse como ruta de la API',
		);
	});

	it('/admin/create-first-user se cierra tras el bootstrap y responde 404 sin colección auth (R1.4/R2.2)', () => {
		const page = read('pages/admin/create-first-user.astro');
		assert.ok(page.includes("status: 404"), 'Sin colección de auth la ruta no está disponible');
		assert.ok(page.includes("Astro.redirect('/admin', 302)"), 'Con sesión con acceso redirige a /admin');
		assert.ok(page.includes("Astro.redirect('/admin/login', 302)"), 'Sin acceso redirige al login');
		assert.ok(page.includes('getFirstUserState'), 'La página decide por el estado real de la colección');
	});

	it('el alta usa AuthLayout sin logo y con el titleKey nuevo', () => {
		const page = read('pages/admin/create-first-user.astro');
		assert.ok(page.includes('AuthLayout'), 'Debe usar AuthLayout');
		assert.ok(page.includes('titleKey="auth.createFirstUserPageTitle"'), 'El title usa la clave i18n nueva');
		assert.ok(!page.includes('GraphicsLogo') && !page.includes('graphicsLogo'), 'Sin logo (aspecto forgot-password)');
	});
});

describe('first-user-setup: formulario dinámico (R3)', () => {
	it('renderiza los campos de la colección con los componentes del form de documento', () => {
		const page = read('pages/admin/create-first-user.astro');
		const form = read('components/admin/FirstUserForm.svelte');
		assert.ok(page.includes('buildFormMeta'), 'La meta se construye con el builder del form de documento');
		assert.ok(page.includes("f.type !== 'join'"), 'Los campos join se excluyen (R3.2)');
		assert.ok(form.includes('FieldRenderer'), 'El render usa los mismos componentes del form de documento');
		assert.ok(
			page.includes("f.name === 'email' || f.kind === 'password'"),
			'Email y Password son requeridos por defecto (R3.2)',
		);
	});

	it('incluye Confirm Password solo-form con validación de coincidencia', () => {
		const form = read('components/admin/FirstUserForm.svelte');
		assert.ok(form.includes('auth.confirmPassword'), 'Confirm Password con su clave i18n');
		assert.ok(form.includes('auth.passwordMismatch'), 'La validación de coincidencia usa la clave existente');
		assert.ok(form.includes('auth.verifyEmail'), 'Con auth.verify informa de la verificación pendiente (R3.5)');
	});

	it('envía al endpoint acotado del bootstrap, no al CRUD genérico (R4.4)', () => {
		const form = read('components/admin/FirstUserForm.svelte');
		assert.ok(form.includes('/api/admin/create-first-user'), 'POST al endpoint dedicado');
		assert.ok(!form.includes('/api/users'), 'No usa el CRUD genérico por slug');
		const endpoint = read('pages/api/admin/create-first-user.ts');
		assert.ok(endpoint.includes('createFirstUser'), 'El endpoint usa la operación de bootstrap');
		assert.ok(endpoint.includes('handleLocalError'), 'Los errores se formatean como el REST (R3.4)');
	});

	it('sin verificación, el alta inicia sesión directamente: cookie en el endpoint y redirect al destino (ajuste R3.5)', () => {
		const endpoint = read('pages/api/admin/create-first-user.ts');
		assert.ok(endpoint.includes('if (!verifyRequired)'), 'El login solo ocurre sin auth.verify');
		assert.ok(endpoint.includes('getFlexicms().login'), 'Se loguea con el pipeline de login de FlexiCMS');
		assert.ok(endpoint.includes('setTokenCookie'), 'La respuesta fija la cookie flexicms-token');
		const form = read('components/admin/FirstUserForm.svelte');
		assert.ok(form.includes('window.location.assign(redirect)'), 'El form va directo al redirect, no al login');
		assert.ok(!form.includes('loginHref'), 'Ya no existe el paso intermedio por /admin/login');
	});
});

describe('first-user-setup: i18n (R5.6)', () => {
	it('claves nuevas presentes en los 4 idiomas', () => {
		for (const lang of ['en', 'es', 'ca', 'fr']) {
			const source = readFileSync(`../packages/translations/src/languages/${lang}.ts`, 'utf8');
			assert.ok(source.includes('createFirstUserTitle:'), `${lang} debe tener createFirstUserTitle`);
			assert.ok(source.includes('createFirstUserDescription:'), `${lang} debe tener createFirstUserDescription`);
			assert.ok(source.includes('createFirstUserFailed:'), `${lang} debe tener createFirstUserFailed`);
		}
	});

	it('los textos canónicos del contrato están en inglés', () => {
		const en = readFileSync('../packages/translations/src/languages/en.ts', 'utf8');
		assert.ok(en.includes("createFirstUserTitle: 'Welcome'"), 'El título debe ser Welcome');
		assert.ok(
			en.includes("createFirstUserDescription: 'To begin, create your first user.'"),
			'La descripción debe ser To begin, create your first user.',
		);
	});
});

const LIVE = Boolean(process.env.TEST_LIVE);
const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');

describe.skipIf(!LIVE)('first-user-setup: HTTP live (R5.4)', () => {
	it('/admin/login responde 200 o redirige al alta inicial, nunca a otro sitio', async () => {
		const response = await fetch(`${BASE}/admin/login`, { redirect: 'manual' });
		expect([200, 302]).toContain(response.status);
		if (response.status === 302) {
			const location = response.headers.get('location') ?? '';
			expect(location.startsWith('/admin/create-first-user')).toBe(true);
		}
	});

	it('/admin/create-first-user muestra el form vacío o redirige al flujo normal', async () => {
		const response = await fetch(`${BASE}/admin/create-first-user`, { redirect: 'manual' });
		expect([200, 302, 404]).toContain(response.status);
		if (response.status === 302) {
			const location = response.headers.get('location') ?? '';
			expect(location === '/admin' || location === '/admin/login').toBe(true);
		}
	});

	it('el endpoint de bootstrap valida sin crear nada (regresión /api/*)', async () => {
		const invalid = await fetch(`${BASE}/api/admin/create-first-user`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: '{not json',
		});
		expect(invalid.status).toBe(400);

		const empty = await fetch(`${BASE}/api/admin/create-first-user`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({}),
		});
		// Sin datos requeridos: validación 400; bootstrap ya completado: 403.
		expect([400, 403]).toContain(empty.status);
		const body = (await empty.json().catch(() => null)) as { errors?: { message: string }[] } | null;
		if (empty.status === 400) {
			expect(Array.isArray(body?.errors)).toBe(true);
		}
	});
});
