import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { runLockEndpoint } from '@flexicms/core/locks/endpoint';
import { parseOverrideLock } from '@flexicms/core/locks/rest';
import { ensureLocksTable, getLock } from '@flexicms/core/locks';
import { en } from '@flexicms/translations/languages/en';
import { es } from '@flexicms/translations/languages/es';
import { ca } from '@flexicms/translations/languages/ca';
import { fr } from '@flexicms/translations/languages/fr';
import { injectApiRoutes } from '../../../packages/astro/src/injector/api';
import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * admin/locked-documents/spec R7.2: cableo del Admin + R5/R6. Los specs SSR
 * del repo son de contrato por inspección de fuente y compilación Svelte
 * (no montan AstroContainer); aquí además se ejercita el núcleo de endpoints.
 */
const read = (path: string) => readFileSync(`../packages/astro/src/${path}`, 'utf8');

function compileOK(path: string, generate: 'server' | 'client' = 'server') {
	const source = read(path);
	expect(() => compile(source, { filename: path, generate })).not.toThrow();
	return source;
}

describe('locked-documents — R3 Admin (F4)', () => {
	it('DocForm compila en servidor y cliente y cablea banner, read-only y heartbeat', () => {
		const source = compileOK('components/admin/DocForm.svelte');
		expect(source).toContain('DocumentLockBanner');
		expect(source).toContain('startLockSession');
		expect(source).toContain('isLockConflict');
		expect(source).toContain('disabled={trashed || lockDisabled}');
		expect(source).toContain('if (lockDisabled) return;');
		expect(source).toContain('window.addEventListener("pagehide", releaseLock)');
		compileOK('components/admin/DocForm.svelte', 'client');
	});

	it('GlobalView compila y reenvía el mismo ciclo de lock al global', () => {
		const source = compileOK('components/admin/GlobalView.svelte');
		expect(source).toContain('<DocForm');
		expect(source).toContain('entity="global"');
		expect(source).toContain('{lockState}');
		expect(source).toContain('{lockEndpoint}');
		expect(source).toContain('{lockListURL}');
		expect(source).toContain('{lockDuration}');
		compileOK('components/admin/GlobalView.svelte', 'client');
		const docform = read('components/admin/DocForm.svelte');
		expect(docform).toContain('DocumentLockBanner');
		expect(docform).toContain('startLockSession');
		expect(docform).toContain('disabled={trashed || lockDisabled}');
	});

	it('el banner ofrece exactamente las tres opciones de la referencia', () => {
		const banner = compileOK('components/admin/DocumentLockBanner.svelte');
		for (const key of ['form.lockedBy', 'form.viewReadOnly', 'form.takeOver', 'form.returnToDashboard', 'form.lockLost']) {
			expect(banner).toContain(`t('${key}'`);
		}
		expect(banner).toContain('takeOverLock(endpoint)');
		compileOK('components/admin/DocumentLockBanner.svelte', 'client');
	});

	it('las vistas SSR resuelven el estado del lock y lo pasan a la isla', () => {
		const edit = read('pages/admin/c/[collection]/[id].astro');
		expect(edit).toContain('resolveLockState(flexicmsConfig.db, coll, doc.id as string | number, user)');
		expect(edit).toContain('lockState={lockState}');
		expect(edit).toContain('lockEndpoint={lockEndpoint}');
		const global = read('pages/admin/g/[global].astro');
		expect(global).toContain('resolveLockState(flexicmsConfig.db, g, null, user)');
		expect(global).toContain('lockState={lockState}');
	});

	it('la liberación usa keepalive (sendBeacon no admite DELETE)', () => {
		const client = read('locks-client.ts');
		expect(client).toContain('method: \'DELETE\', keepalive: true');
		expect(client).toContain('setInterval');
		expect(client).toContain('isLockConflict(res.status)');
	});
});

describe('locked-documents — R6 i18n (F4)', () => {
	it('los siete textos están en los cuatro catálogos', () => {
		const keys = [
			'lockedBy', 'viewReadOnly', 'takeOver', 'returnToDashboard',
			'lockedReadOnly', 'lockLost', 'lockAcquired',
		];
		for (const catalog of [en, es, ca, fr]) {
			for (const key of keys) {
				expect(catalog.form, `${key} ausente`).toHaveProperty(key);
			}
		}
	});
});

describe('locked-documents — R5 endpoints (F3)', () => {
	const owner = { slug: 'posts', lockDocuments: { duration: 300 } };
	const user = { id: 'u1' };
	const other = { id: 'u2' };

	it('GET/POST/DELETE del ciclo: solo el dueño renueva y libera', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		expect(await runLockEndpoint({ db, owner, docId: 'p1', user, operation: 'get' })).toMatchObject({
			status: 200, body: { enabled: true, lock: null },
		});
		const acquired = await runLockEndpoint({ db, owner, docId: 'p1', user, operation: 'acquire' });
		expect(acquired.status).toBe(200);
		expect((acquired.body.lock as { user: string }).user).toBe('u1');
		expect((await runLockEndpoint({ db, owner, docId: 'p1', user, operation: 'get' })).body).toMatchObject({ ownedByMe: true });
		expect((await runLockEndpoint({ db, owner, docId: 'p1', user: other, operation: 'get' })).body).toMatchObject({ ownedByMe: false });
		expect((await runLockEndpoint({ db, owner, docId: 'p1', user: other, operation: 'release' })).status).toBe(403);
		expect((await runLockEndpoint({ db, owner, docId: 'p1', user, operation: 'release' })).status).toBe(200);
		expect(await getLock(db, { slug: 'posts', docId: 'p1' })).toBeNull();
	});

	it('take over transfiere el lock y notifica con 423 al que intenta adquirir sin takeover', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		await runLockEndpoint({ db, owner, docId: 'p1', user, operation: 'acquire' });
		expect((await runLockEndpoint({ db, owner, docId: 'p1', user: other, operation: 'acquire' })).status).toBe(423);
		const taken = await runLockEndpoint({ db, owner, docId: 'p1', user: other, operation: 'acquire', takeOver: true });
		expect(taken.status).toBe(200);
		expect((taken.body.lock as { user: string }).user).toBe('u2');
	});

	it('sin sesión no hay ciclo; con lockDocuments: false el endpoint lo declara', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		expect((await runLockEndpoint({ db, owner, docId: 'p1', user: null, operation: 'acquire' })).status).toBe(403);
		const disabled = { slug: 'notes', lockDocuments: false as const };
		expect((await runLockEndpoint({ db, owner: disabled, docId: 'p1', user, operation: 'get' })).body).toEqual({ enabled: false, lock: null });
		expect((await runLockEndpoint({ db, owner: disabled, docId: 'p1', user, operation: 'acquire' })).status).toBe(404);
	});
});

describe('locked-documents — R4 REST (F3)', () => {
	it('parseOverrideLock acepta query y body estricto y rechaza valores no booleanos', () => {
		expect(parseOverrideLock(new URLSearchParams('overrideLock=false'))).toEqual({ value: false });
		expect(parseOverrideLock(new URLSearchParams(''))).toEqual({ value: undefined });
		expect(parseOverrideLock(new URLSearchParams(''), { overrideLock: true })).toEqual({ value: true });
		expect(parseOverrideLock(new URLSearchParams(''), { overrideLock: 'false' })).toMatchObject({ error: expect.stringContaining('overrideLock debe ser boolean') });
		expect(parseOverrideLock(new URLSearchParams('overrideLock=yes'))).toMatchObject({ error: expect.stringContaining('overrideLock debe ser boolean') });
	});

	it('los handlers PATCH/DELETE y globals propagan overrideLock a la Local API', () => {
		const byId = read('pages/api/[col]/[id].ts');
		const collection = read('pages/api/[col].ts');
		const global = read('pages/api/globals/[global].ts');
		for (const source of [byId, collection, global]) {
			expect(source).toContain("from '@flexicms/core/locks/rest'");
			expect(source).toContain('overrideLock: overrideLock.value');
		}
		expect(byId).toContain('delete body.overrideLock');
		expect(global).toContain('delete body.overrideLock');
	});

	it('los endpoints HTTP internos exigen sesión y cubren colección y global', () => {
		const byID = read('pages/api/admin/locks/[slug]/[id].ts');
		const global = read('pages/api/admin/locks/globals/[slug].ts');
		for (const source of [byID, global]) {
			expect(source).toContain('operation: \'acquire\'');
			expect(source).toContain('operation: \'release\'');
			expect(source).toContain('operation: \'get\'');
			expect(source).toContain('user: locals.user ?? null');
		}
		expect(global).toContain('docId: null');
	});

	it('los endpoints del ciclo se inyectan como rutas de la integración', () => {
		const routes: Array<{ pattern: string; entrypoint: URL | string; prerender: boolean }> = [];
		injectApiRoutes((route) => {
			routes.push(route as { pattern: string; entrypoint: URL | string; prerender: boolean });
		});
		const expected = new Map([
			['/api/admin/locks/[slug]/[id]', 'pages/api/admin/locks/[slug]/[id].ts'],
			['/api/admin/locks/globals/[slug]', 'pages/api/admin/locks/globals/[slug].ts'],
		]);
		for (const [pattern, fileSuffix] of expected) {
			const route = routes.find((r) => r.pattern === pattern);
			expect(route, `${pattern} no está inyectado en injectApiRoutes`).toBeDefined();
			const file = fileURLToPath(new URL(route!.entrypoint));
			expect(file.replace(/\\/g, '/').endsWith(fileSuffix)).toBe(true);
			expect(existsSync(file), `${fileSuffix} no existe`).toBe(true);
			expect(route!.prerender).toBe(false);
		}
	});
});
