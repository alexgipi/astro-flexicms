import { describe, expect, it } from 'vitest';
import type { APIContext } from 'astro';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import {
	getAdminAutoLoginConfig,
	isAdminAutoLoginPrefillOnly,
	shouldWarnAdminAutoLoginInProduction,
} from '@flexicms/core/auth/admin-auto';
import { refreshOperation } from '@flexicms/core/auth/operations';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { deleteSession, findSession, SESSIONS_TABLE } from '@flexicms/core/auth/sessions';
import { getCollection } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import type { AdminConfig, Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';

function makeConfig(admin?: AdminConfig, auth: Collection['auth'] = true): FlexiCmsConfig {
	const db = new MemoryDatabase();
	return {
		name: 'admin-auth-options-test',
		secret: 'admin-auth-options-test-secret',
		db,
		admin,
		collections: [
			{
				slug: 'users',
				labels: { singular: 'User', plural: 'Users' },
				auth,
				fields: [{ name: 'name', type: 'text', label: 'Name' }],
			},
		],
	} as unknown as FlexiCmsConfig;
}

function makeCtx(locals: Record<string, unknown>, url = 'http://localhost/api/users/refresh-token'): APIContext {
	return {
		params: {},
		url: new URL(url),
		request: new Request(url, { method: 'POST' }),
		locals: {
			user: null,
			strategy: null,
			sid: null,
			exp: null,
			...locals,
		},
	} as unknown as APIContext;
}

describe('admin.autoRefresh / admin.autoLogin — validación (I1, I5)', () => {
	it('acepta autoRefresh boolean y autoLogin false/objeto válido', () => {
		expect(validateConfig(makeConfig({ autoRefresh: true }))).toEqual([]);
		expect(validateConfig(makeConfig({ autoRefresh: false }))).toEqual([]);
		expect(validateConfig(makeConfig({ autoLogin: false }))).toEqual([]);
		expect(
			validateConfig(makeConfig({ autoLogin: { email: 'dev@example.com', password: 'secret' } })),
		).toEqual([]);
		expect(
			validateConfig(makeConfig({ autoLogin: { username: 'dev', password: 'secret' } })),
		).toEqual([]);
		expect(
			validateConfig(makeConfig({ autoLogin: { email: 'dev@example.com', prefillOnly: true } })),
		).toEqual([]);
	});

	it('rechaza tipos inválidos de autoRefresh', () => {
		const errors = validateConfig(makeConfig({ autoRefresh: 'yes' as unknown as boolean }));
		expect(errors).toContain('admin.autoRefresh debe ser boolean');
	});

	it('valida autoLogin: identidad, password y prefillOnly', () => {
		expect(validateConfig(makeConfig({ autoLogin: true as unknown as false }))).toContain(
			'admin.autoLogin debe ser false o un objeto { email?, username?, password?, prefillOnly? }',
		);
		expect(validateConfig(makeConfig({ autoLogin: {} }))).toEqual(
			expect.arrayContaining([
				"admin.autoLogin requiere 'email' o 'username'",
				"admin.autoLogin.password es obligatorio cuando 'prefillOnly' no es true",
			]),
		);
		expect(validateConfig(makeConfig({ autoLogin: { email: 'dev@example.com' } }))).toContain(
			"admin.autoLogin.password es obligatorio cuando 'prefillOnly' no es true",
		);
		expect(
			validateConfig(makeConfig({ autoLogin: { email: 123 as unknown as string, password: 'x' } })),
		).toContain('admin.autoLogin.email debe ser un string no vacío');
		expect(
			validateConfig(
				makeConfig({
					autoLogin: {
						email: 'dev@example.com',
						password: 'x',
						prefillOnly: 'yes' as unknown as boolean,
					},
				}),
			),
		).toContain('admin.autoLogin.prefillOnly debe ser boolean');
	});

	it('helpers de autoLogin y aviso de producción', () => {
		const disabled = makeConfig({ autoLogin: false });
		expect(getAdminAutoLoginConfig(disabled)).toBeNull();
		expect(isAdminAutoLoginPrefillOnly(disabled)).toBe(false);
		expect(shouldWarnAdminAutoLoginInProduction(disabled, 'production')).toBe(false);

		const prefill = makeConfig({
			autoLogin: { email: 'dev@example.com', password: 'secret', prefillOnly: true },
		});
		expect(getAdminAutoLoginConfig(prefill)).toMatchObject({ email: 'dev@example.com' });
		expect(isAdminAutoLoginPrefillOnly(prefill)).toBe(true);
		expect(shouldWarnAdminAutoLoginInProduction(prefill, 'production')).toBe(true);
		expect(shouldWarnAdminAutoLoginInProduction(prefill, 'development')).toBe(false);
	});
});

describe('refresh-token — hardening de sesiones y exp (I3)', () => {
	async function setup() {
		const config = makeConfig(undefined, { tokenExpiration: 3600 });
		const flexicms = getFlexicms({ config });
		const created = await flexicms.create({
			collection: 'users',
			data: { email: 'dev@example.com', username: 'dev', password: 'FlexiTest-2026!', name: 'Dev' },
		});
		const login = await flexicms.login({
			collection: 'users',
			email: 'dev@example.com',
			password: 'FlexiTest-2026!',
		});
		const collection = getCollection('users', config)!;
		const resolution = await resolveRequestUser(
			new Request('http://localhost/admin', {
				headers: { cookie: `flexicms-token=${encodeURIComponent(login.token)}` },
			}),
			collection,
			config,
			config.db,
		);
		return { config, flexicms, collection, login, resolution, userId: String((created as { id: unknown }).id) };
	}

	it('refresh exitoso renueva token/cookie, extiende sesión y expone exp en la resolución', async () => {
		const { config, collection, login, resolution, userId } = await setup();
		expect(resolution.user).toBeTruthy();
		expect(typeof resolution.exp).toBe('number');
		expect(resolution.exp).toBeGreaterThan(0);

		const oldSession = await findSession(config.db, 'users', resolution.sid!);
		expect(oldSession).toBeTruthy();

		const res = await refreshOperation(
			makeCtx({
				user: resolution.user,
				strategy: 'local-jwt',
				sid: resolution.sid,
				exp: resolution.exp,
			}),
			collection,
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { exp: number; refreshedToken: string; user: { id: string } };
		expect(body.refreshedToken).toBeTypeOf('string');
		expect(body.exp).toBeGreaterThanOrEqual(login.exp);
		expect(body.user.id).toBe(userId);
		expect(res.headers.get('set-cookie')).toContain('flexicms-token=');

		const session = await findSession(config.db, 'users', resolution.sid!);
		expect(session).toBeTruthy();
		expect(new Date(session!.expiration).getTime()).toBeGreaterThanOrEqual(
			new Date(oldSession!.expiration).getTime(),
		);
	});

	it('refresh con sesión eliminada/revocada responde 401 y no emite cookie ni token', async () => {
		const { config, collection, resolution } = await setup();
		await deleteSession(config.db, 'users', resolution.sid!);
		expect(await findSession(config.db, 'users', resolution.sid!)).toBeNull();

		const res = await refreshOperation(
			makeCtx({
				user: resolution.user,
				strategy: 'local-jwt',
				sid: resolution.sid,
				exp: resolution.exp,
			}),
			collection,
		);
		expect(res.status).toBe(401);
		expect(res.headers.get('set-cookie')).toBeNull();
		const rows = await config.db.list(SESSIONS_TABLE, { where: { collection: 'users' } });
		expect(rows).toHaveLength(0);
	});

	it('refresh no extiende una sesión que pertenece a otro usuario', async () => {
		const { config, flexicms, collection, resolution } = await setup();
		await flexicms.create({
			collection: 'users',
			data: { email: 'other@example.com', username: 'other', password: 'FlexiTest-2026!', name: 'Other' },
		});
		const otherLogin = await flexicms.login({
			collection: 'users',
			email: 'other@example.com',
			password: 'FlexiTest-2026!',
		});
		const otherResolution = await resolveRequestUser(
			new Request('http://localhost/admin', {
				headers: { cookie: `flexicms-token=${encodeURIComponent(otherLogin.token)}` },
			}),
			collection,
			config,
			config.db,
		);
		expect(otherResolution.sid).toBeTruthy();
		expect(otherResolution.sid).not.toBe(resolution.sid);

		// Token del primer usuario, pero `sid` de la sesión del segundo.
		const res = await refreshOperation(
			makeCtx({
				user: resolution.user,
				strategy: 'local-jwt',
				sid: otherResolution.sid,
				exp: resolution.exp,
			}),
			collection,
		);
		expect(res.status).toBe(401);
		expect(res.headers.get('set-cookie')).toBeNull();
	});
});
