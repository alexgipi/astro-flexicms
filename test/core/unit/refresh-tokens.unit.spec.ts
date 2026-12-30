import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIContext } from 'astro';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import {
	DEFAULT_REFRESH_TOKEN_EXPIRATION,
	getRefreshTokenExpiration,
	normalizeAuth,
} from '@flexicms/core/auth/fields';
import {
	createAuthToken,
	createRefreshToken,
	decryptRefreshToken,
	encryptRefreshToken,
	redeemRefreshToken,
} from '@flexicms/core';
import {
	ensureSessionsTable,
	findSession,
	SESSIONS_TABLE,
	sessionTableFields,
} from '@flexicms/core/auth/sessions';
import { loginOperation, logoutOperation, refreshOperation } from '@flexicms/core/auth/operations';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { createFlexicms, getFlexicms } from '@flexicms/core/local-api';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';

afterEach(() => {
	vi.useRealTimers();
});

function makeConfig(
	auth: Collection['auth'] = true,
	overrides: Partial<FlexiCmsConfig> = {},
): FlexiCmsConfig {
	const db = new MemoryDatabase();
	return {
		name: 'refresh-tokens-test',
		secret: 'refresh-tokens-test-secret',
		db,
		collections: [
			{
				slug: 'users',
				labels: { singular: 'User', plural: 'Users' },
				auth,
				fields: [{ name: 'name', type: 'text', label: 'Name' }],
			},
		],
		...overrides,
	} as unknown as FlexiCmsConfig;
}

async function seedAndLogin(config: FlexiCmsConfig, email = 'dev@example.com') {
	const flexicms = getFlexicms({ config });
	await flexicms.create({
		collection: 'users',
		data: { email, username: email.split('@')[0], password: 'FlexiTest-2026!', name: 'Dev' },
	});
	const login = await flexicms.login({
		collection: 'users',
		email,
		password: 'FlexiTest-2026!',
	});
	const user = (await config.db.list('users', { where: { email }, limit: 1 }))[0];
	return { flexicms, login, user };
}

function bodyCtx(body: unknown, locals: Record<string, unknown> = {}): APIContext {
	const url = 'http://localhost/api/users/refresh-token';
	return {
		params: {},
		url: new URL(url),
		request: new Request(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		}),
		locals: { user: null, strategy: null, sid: null, exp: null, ...locals },
	} as unknown as APIContext;
}

describe('refreshTokens — configuración y normalización (RT1–RT4)', () => {
	it('normaliza false/true/objeto y la expiración por defecto', () => {
		expect(normalizeAuth(true).refreshTokens).toBe(false);
		expect(normalizeAuth({ refreshTokens: false }).refreshTokens).toBe(false);
		expect(normalizeAuth({ refreshTokens: true }).refreshTokens).toEqual({
			expiration: DEFAULT_REFRESH_TOKEN_EXPIRATION,
		});
		expect(normalizeAuth({ refreshTokens: {} }).refreshTokens).toEqual({
			expiration: DEFAULT_REFRESH_TOKEN_EXPIRATION,
		});
		expect(normalizeAuth({ refreshTokens: { expiration: 60 } }).refreshTokens).toEqual({
			expiration: 60,
		});
		expect(getRefreshTokenExpiration(undefined)).toBe(DEFAULT_REFRESH_TOKEN_EXPIRATION);
		expect(getRefreshTokenExpiration({ refreshTokens: { expiration: 120 } })).toBe(120);
		expect(getRefreshTokenExpiration(true)).toBe(DEFAULT_REFRESH_TOKEN_EXPIRATION);
	});

	it('valida tipos, expiración entera positiva y requisito de useSessions', () => {
		expect(validateConfig(makeConfig({ refreshTokens: true }))).toEqual([]);
		expect(validateConfig(makeConfig({ refreshTokens: { expiration: 3600 } }))).toEqual([]);
		expect(validateConfig(makeConfig({ refreshTokens: {} }))).toEqual([]);
		expect(validateConfig(makeConfig({ refreshTokens: true, useSessions: true }))).toEqual([]);

		expect(validateConfig(makeConfig({ refreshTokens: 'yes' as unknown as boolean }))).toContain(
			'users.auth.refreshTokens debe ser boolean o un objeto { expiration? }',
		);
		expect(validateConfig(makeConfig({ refreshTokens: [] as unknown as boolean }))).toContain(
			'users.auth.refreshTokens debe ser boolean o un objeto { expiration? }',
		);
		for (const expiration of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(
				validateConfig(makeConfig({ refreshTokens: { expiration } })),
			).toContain('users.auth.refreshTokens.expiration debe ser un entero > 0 (segundos)');
		}
		expect(
			validateConfig(
				makeConfig({ refreshTokens: { expiration: '60' as unknown as number } }),
			),
		).toContain('users.auth.refreshTokens.expiration debe ser un entero > 0 (segundos)');

		expect(
			validateConfig(makeConfig({ refreshTokens: true, useSessions: false })),
		).toContain('users.auth.refreshTokens requires useSessions');
		expect(
			validateConfig(makeConfig({ refreshTokens: { expiration: 60 }, useSessions: false })),
		).toContain('users.auth.refreshTokens requires useSessions');
	});
});

describe('refresh tokens — cifrado y formato (RT6–RT7)', () => {
	const payload = {
		collection: 'users',
		sid: 'sid-1',
		userID: 'user-1',
		refreshCount: 0,
	};

	it('roundtrip v1: opaco con IV aleatorio', () => {
		const config = makeConfig();
		const first = encryptRefreshToken(payload, config);
		const second = encryptRefreshToken(payload, config);
		expect(first.startsWith('v1:')).toBe(true);
		expect(first).not.toBe(second);
		expect(first).not.toContain('user-1');
		expect(decryptRefreshToken(first, config)).toEqual(payload);
		expect(decryptRefreshToken(second, config)).toEqual(payload);
	});

	it('rechaza prefijo desconocido, manipulación, secret distinto y JSON inválido', () => {
		const config = makeConfig();
		const token = encryptRefreshToken(payload, config);
		const tampered = `${token.slice(0, -2)}AA`;
		expect(decryptRefreshToken(`v2:${token.slice(3)}`, config)).toBeNull();
		expect(decryptRefreshToken(tampered, config)).toBeNull();
		expect(decryptRefreshToken(token, makeConfig(undefined, { secret: 'other' }))).toBeNull();
		expect(decryptRefreshToken('v1:abc.def.ghi', config)).toBeNull();
		expect(decryptRefreshToken('not-a-token', config)).toBeNull();
	});

	it('createRefreshToken usa el contador de la sesión', () => {
		const config = makeConfig();
		const token = createRefreshToken({
			collection: 'users',
			session: { sid: 'sid-x', refreshCount: 3 },
			userID: 'user-x',
			config,
		});
		expect(decryptRefreshToken(token, config)).toEqual({
			collection: 'users',
			sid: 'sid-x',
			userID: 'user-x',
			refreshCount: 3,
		});
	});
});

describe('sesiones — columnas de rotación (RT5, RT33)', () => {
	it('sessionTableFields incluye refreshCount y refreshedAt; tabla antigua sigue valiendo', async () => {
		const names = sessionTableFields().map((field) => (field as { name?: string }).name);
		expect(names).toContain('refreshCount');
		expect(names).toContain('refreshedAt');

		const db = new MemoryDatabase();
		const ensureColumns = vi.spyOn(db, 'ensureColumns');
		await db.createTable(SESSIONS_TABLE, [
			{ name: 'user_id', type: 'text' },
			{ name: 'collection', type: 'text' },
			{ name: 'sid', type: 'text' },
			{ name: 'expiration', type: 'date' },
		]);
		await db.create(SESSIONS_TABLE, {
			id: 'legacy-1',
			user_id: 'u1',
			collection: 'users',
			sid: 'sid-legacy',
			expiration: new Date(Date.now() + 60_000),
		});
		await ensureSessionsTable(db);
		await ensureSessionsTable(db);
		expect(ensureColumns).toHaveBeenCalledTimes(2);
		const found = await findSession(db, 'users', 'sid-legacy');
		expect(found).toBeTruthy();
		expect(found!.refreshCount).toBe(0);
		expect(found!.refreshedAt).toBeNull();
	});
});

describe('rotación, gracia y reuso (RT8–RT10, RT18–RT19)', () => {
	it('login crea sesión con refreshTokens.expiration y refresh token count 0', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 120 } });
		const { login, user } = await seedAndLogin(config);
		expect(login.refreshToken).toBeTruthy();
		const decoded = decryptRefreshToken(login.refreshToken!, config)!;
		expect(decoded).toMatchObject({
			collection: 'users',
			userID: String(user.id),
			refreshCount: 0,
		});
		const session = await findSession(config.db, 'users', decoded.sid);
		expect(session).toBeTruthy();
		expect(session!.refreshCount).toBe(0);
		expect(session!.refreshedAt).toBeNull();
		expect(new Date(session!.expiration).getTime()).toBe(Date.now() + 120_000);
		expect(login.exp).toBe(Math.floor(Date.now() / 1000) + 3600);
	});

	it('canje vigente incrementa a n+1, extiende sesión y conserva sid', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 120 } });
		const { login } = await seedAndLogin(config);
		const t0 = login.refreshToken!;
		const p0 = decryptRefreshToken(t0, config)!;

		vi.setSystemTime(new Date('2026-01-01T00:01:00Z'));
		const result = await redeemRefreshToken({ config, collection: 'users', refreshToken: t0 });
		expect(result).toBeTruthy();
		expect(result!.collection).toBe('users');
		expect(result!.user.email).toBe('dev@example.com');
		expect(result!.user.password).toBeUndefined();
		const p1 = decryptRefreshToken(result!.refreshToken, config)!;
		expect(p1.sid).toBe(p0.sid);
		expect(p1.userID).toBe(p0.userID);
		expect(p1.refreshCount).toBe(1);

		const session = await findSession(config.db, 'users', p0.sid);
		expect(session!.refreshCount).toBe(1);
		expect(new Date(session!.refreshedAt as Date).getTime()).toBe(Date.now());
		expect(new Date(session!.expiration).getTime()).toBe(Date.now() + 120_000);
	});

	it('token anterior dentro de 30 s se acepta sin avanzar ni extender; fuera de gracia revoca', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 120 } });
		const { login } = await seedAndLogin(config);
		const t0 = login.refreshToken!;
		const p0 = decryptRefreshToken(t0, config)!;

		const first = await redeemRefreshToken({ config, collection: 'users', refreshToken: t0 });
		expect(first).toBeTruthy();
		const afterFirst = await findSession(config.db, 'users', p0.sid);
		const refreshedAt = new Date(afterFirst!.refreshedAt as Date).getTime();
		const expiration = new Date(afterFirst!.expiration).getTime();

		vi.setSystemTime(new Date(refreshedAt + 10_000));
		const concurrent = await redeemRefreshToken({ config, collection: 'users', refreshToken: t0 });
		expect(concurrent).toBeTruthy();
		expect(decryptRefreshToken(concurrent!.refreshToken, config)!.refreshCount).toBe(1);
		const afterGrace = await findSession(config.db, 'users', p0.sid);
		expect(afterGrace!.refreshCount).toBe(1);
		expect(new Date(afterGrace!.refreshedAt as Date).getTime()).toBe(refreshedAt);
		expect(new Date(afterGrace!.expiration).getTime()).toBe(expiration);

		vi.setSystemTime(new Date(refreshedAt + 30_000));
		expect(await redeemRefreshToken({ config, collection: 'users', refreshToken: t0 })).toBeNull();
		expect(await findSession(config.db, 'users', p0.sid)).toBeNull();
	});

	it('generación anterior (n-2) revoca siempre la sesión', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: true });
		const { login } = await seedAndLogin(config);
		const t0 = login.refreshToken!;
		const r1 = await redeemRefreshToken({ config, collection: 'users', refreshToken: t0 });
		const r2 = await redeemRefreshToken({
			config,
			collection: 'users',
			refreshToken: r1!.refreshToken,
		});
		expect(r2).toBeTruthy();
		expect(decryptRefreshToken(r2!.refreshToken, config)!.refreshCount).toBe(2);
		expect(await redeemRefreshToken({ config, collection: 'users', refreshToken: t0 })).toBeNull();
		expect(await findSession(config.db, 'users', decryptRefreshToken(t0, config)!.sid)).toBeNull();
	});

	it('doble canje concurrente devuelve ambos 200 y no incrementa dos veces', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 120 } });
		const { login } = await seedAndLogin(config);
		const t0 = login.refreshToken!;
		const p0 = decryptRefreshToken(t0, config)!;

		const originalUpdate = config.db.update.bind(config.db);
		let waiting = 0;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		config.db.update = async (name, id, data) => {
			if (name === SESSIONS_TABLE && data.refreshCount !== undefined) {
				waiting += 1;
				if (waiting === 2) release();
				await gate;
			}
			return originalUpdate(name, id, data);
		};

		const [a, b] = await Promise.all([
			redeemRefreshToken({ config, collection: 'users', refreshToken: t0 }),
			redeemRefreshToken({ config, collection: 'users', refreshToken: t0 }),
		]);
		expect(a).toBeTruthy();
		expect(b).toBeTruthy();
		expect(decryptRefreshToken(a!.refreshToken, config)!.refreshCount).toBe(1);
		expect(decryptRefreshToken(b!.refreshToken, config)!.refreshCount).toBe(1);
		let session = await findSession(config.db, 'users', p0.sid);
		expect(session!.refreshCount).toBe(1);

		// Pasada la gracia, cualquiera de los dos tokens emitidos sigue sirviendo.
		vi.setSystemTime(new Date(Date.now() + 60_000));
		const next = await redeemRefreshToken({ config, collection: 'users', refreshToken: a!.refreshToken });
		expect(next).toBeTruthy();
		expect(decryptRefreshToken(next!.refreshToken, config)!.refreshCount).toBe(2);
		session = await findSession(config.db, 'users', p0.sid);
		expect(session!.refreshCount).toBe(2);
	});

	it('sesión expirada, usuario en trash/no verificado, colección incorrecta y secret rotado no canjean', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 60 } });
		const { login, user } = await seedAndLogin(config);
		const token = login.refreshToken!;
		const sid = decryptRefreshToken(token, config)!.sid;

		// Colección incorrecta (no existe/no coincide): no revoca la sesión.
		await expect(
			redeemRefreshToken({ config, collection: 'admins', refreshToken: token }),
		).rejects.toThrow();
		expect(await findSession(config.db, 'users', sid)).toBeTruthy();

		// Usuario en papelera.
		await config.db.update('users', String(user.id), { deletedAt: new Date() });
		expect(await redeemRefreshToken({ config, collection: 'users', refreshToken: token })).toBeNull();
		await config.db.update('users', String(user.id), { deletedAt: null });

		// Usuario no verificado con verify activo.
		const verifyConfig = makeConfig({ verify: true, refreshTokens: true });
		const verifyFlexicms = getFlexicms({ config: verifyConfig });
		const verifyUser = await verifyFlexicms.create({
			collection: 'users',
			data: {
				email: 'verify@example.com',
				username: 'verify',
				password: 'FlexiTest-2026!',
				name: 'Verify',
			},
		});
		await verifyConfig.db.update('users', String(verifyUser.id), { _verified: true });
		const verifiedLogin = await verifyFlexicms.login({
			collection: 'users',
			email: 'verify@example.com',
			password: 'FlexiTest-2026!',
		});
		await verifyConfig.db.update('users', String(verifyUser.id), { _verified: false });
		expect(
			await redeemRefreshToken({
				config: verifyConfig,
				collection: 'users',
				refreshToken: verifiedLogin.refreshToken!,
			}),
		).toBeNull();

		// Secret distinto (rotación) invalida el token sin borrar la sesión.
		const rotated = makeConfig(undefined, { secret: 'rotated-secret' });
		Object.assign(rotated, { db: config.db });
		expect(await redeemRefreshToken({ config: rotated, collection: 'users', refreshToken: token })).toBeNull();
		expect(await findSession(config.db, 'users', sid)).toBeTruthy();

		// Sesión expirada.
		vi.setSystemTime(new Date(Date.now() + 65_000));
		expect(await redeemRefreshToken({ config, collection: 'users', refreshToken: token })).toBeNull();
		expect(await findSession(config.db, 'users', sid)).toBeNull();
	});
});

describe('plugins, Local API y ruta HTTP (RT26–RT28, RT15–RT22)', () => {
	it('createAuthToken/redeemRefreshToken funcionan sin flag activo; useSessions:false no emite', async () => {
		const config = makeConfig(true);
		const flexicms = getFlexicms({ config });
		const user = await flexicms.create({
			collection: 'users',
			data: { email: 'plugin@example.com', username: 'plugin', password: 'FlexiTest-2026!', name: 'Plugin' },
		});
		const created = await createAuthToken({
			config,
			collection: 'users',
			user,
			shouldCreateRefreshToken: true,
		});
		expect(created.refreshToken).toBeTruthy();
		const decrypted = decryptRefreshToken(created.refreshToken!, config)!;
		expect(decrypted.refreshCount).toBe(0);
		const session = await findSession(config.db, 'users', decrypted.sid);
		expect(new Date(session!.expiration).getTime()).toBeGreaterThan(
			Date.now() + (DEFAULT_REFRESH_TOKEN_EXPIRATION - 5) * 1000,
		);

		const redeemed = await redeemRefreshToken({
			config,
			collection: 'users',
			refreshToken: created.refreshToken!,
		});
		expect(redeemed).toBeTruthy();
		expect(decryptedRefreshTokenCount(redeemed!.refreshToken, config)).toBe(1);

		const noSessions = makeConfig({ useSessions: false });
		const flexicmsNoSessions = createFlexicms(noSessions);
		const user2 = await flexicmsNoSessions.create({
			collection: 'users',
			data: { email: 'nosessions@example.com', username: 'ns', password: 'FlexiTest-2026!', name: 'NS' },
		});
		const noToken = await createAuthToken({
			config: noSessions,
			collection: 'users',
			user: user2,
			shouldCreateRefreshToken: true,
		});
		expect(noToken.refreshToken).toBeUndefined();
		expect(noToken.sid).toBeUndefined();
	});

	it('Local API login devuelve refreshToken y redeemRefreshToken lo canjea sin cookies', async () => {
		const config = makeConfig({ refreshTokens: true, removeTokenFromResponses: true });
		const { flexicms, login } = await seedAndLogin(config);
		expect(login.token).toBeTruthy();
		expect(login.refreshToken).toBeTruthy();
		const redeemed = await flexicms.redeemRefreshToken({
			collection: 'users',
			refreshToken: login.refreshToken!,
		});
		expect(redeemed).toBeTruthy();
		expect(redeemed!.collection).toBe('users');
		expect(redeemed!.user.password).toBeUndefined();
		expect(redeemed!.token).toBeTypeOf('string');
		expect(redeemed!.refreshToken).not.toBe(login.refreshToken);
		expect(await flexicms.redeemRefreshToken({ collection: 'users', refreshToken: 'v1:bad.bad.bad' })).toBeNull();
	});

	it('ruta HTTP refresh-token funciona con access token expirado, responde 403 en reuso y 401 sin body token', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 86_400 } });
		const { login } = await seedAndLogin(config);
		const collection = config.collections[0];
		const oldRefresh = login.refreshToken!;

		// Access token caducado: locals sin usuario; la ruta de refresh token no lo exige.
		vi.setSystemTime(new Date('2026-01-01T03:00:00Z'));
		const res = await refreshOperation(bodyCtx({ refreshToken: oldRefresh }), collection);
		expect(res.status).toBe(200);
		const body = (await res.json()) as Record<string, unknown>;
		expect(body.message).toBe('Token refresh successful');
		expect(body.refreshedToken).toBeTypeOf('string');
		expect(body.refreshToken).toBeTypeOf('string');
		expect((body.user as Record<string, unknown>).collection).toBe('users');
		expect(res.headers.get('set-cookie')).toContain('flexicms-token=');

		// Reuso fuera de gracia ⇒ 403 genérico y sesión revocada.
		vi.setSystemTime(new Date('2026-01-01T03:01:00Z'));
		const reuse = await refreshOperation(bodyCtx({ refreshToken: oldRefresh }), collection);
		expect(reuse.status).toBe(403);
		const reuseBody = (await reuse.json()) as { errors: Array<{ message: string }> };
		expect(reuseBody.errors[0].message).toBe('Token refresh failed');

		// Sin refreshToken en body: flujo actual 401 sin locals.user.
		const noToken = await refreshOperation(bodyCtx({}), collection);
		expect(noToken.status).toBe(401);
	});

	it('hooks refresh reciben usuario resuelto, conservan refreshToken en reemplazo y no corren en token inválido', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const seen: Array<{ id: unknown; refreshToken?: string }> = [];
		let afterRefreshToken: string | undefined;
		const config = getFlexicms({
			config: makeConfig({ tokenExpiration: 3600, refreshTokens: true }),
		}).config;
		const collection = config.collections[0] as Collection;
		collection.hooks = {
			refresh: [
				({ user }) => {
					seen.push({ id: user?.id });
					return { custom: true };
				},
			],
			afterRefresh: [
				({ token }) => {
					afterRefreshToken = token;
				},
			],
		};
		const { login, user } = await seedAndLogin(config);
		const res = await refreshOperation(bodyCtx({ refreshToken: login.refreshToken! }), collection);
		expect(res.status).toBe(200);
		const body = (await res.json()) as Record<string, unknown>;
		expect(body.custom).toBe(true);
		expect(body.refreshToken).toBeTypeOf('string');
		expect(seen).toEqual([{ id: String(user.id) }]);
		expect(afterRefreshToken).toBeUndefined();

		// Token inválido no ejecuta hooks refresh.
		const invalid = await refreshOperation(bodyCtx({ refreshToken: 'v1:bad.bad.bad' }), collection);
		expect(invalid.status).toBe(403);
		expect(seen).toHaveLength(1);

		// Respuesta por defecto ejecuta afterRefresh.
		collection.hooks = {
			afterRefresh: [
				({ token }) => {
					afterRefreshToken = token;
				},
			],
		};
		const next = await refreshOperation(bodyCtx({ refreshToken: body.refreshToken as string }), collection);
		expect(next.status).toBe(200);
		expect(afterRefreshToken).toBeTypeOf('string');
	});

	it('removeTokenFromResponses elimina refreshToken en HTTP pero la Local API lo conserva', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ refreshTokens: true, removeTokenFromResponses: true });
		const flexicms = getFlexicms({ config });
		const created = await flexicms.create({
			collection: 'users',
			data: { email: 'remove@example.com', username: 'remove', password: 'FlexiTest-2026!', name: 'Remove' },
		});
		expect(created.id).toBeTruthy();
		const login = await flexicms.login({
			collection: 'users',
			email: 'remove@example.com',
			password: 'FlexiTest-2026!',
		});
		expect(login.refreshToken).toBeTruthy();

		const collection = config.collections[0];
		const res = await refreshOperation(bodyCtx({ refreshToken: login.refreshToken! }), collection);
		expect(res.status).toBe(200);
		const body = (await res.json()) as Record<string, unknown>;
		expect(body.refreshedToken).toBeUndefined();
		expect(body.exp).toBeUndefined();
		expect(body.refreshToken).toBeUndefined();
		expect(res.headers.get('set-cookie')).toContain('flexicms-token=');
	});

	it('login REST incluye refreshToken, respeta removeTokenFromResponses y login por username', async () => {
		const config = makeConfig({ refreshTokens: true, loginWithUsername: true });
		const flexicms = getFlexicms({ config });
		await flexicms.create({
			collection: 'users',
			data: { email: 'rest@example.com', username: 'restuser', password: 'FlexiTest-2026!', name: 'REST' },
		});
		const collection = config.collections[0];
		const res = await loginOperation(
			{
				params: {},
				url: new URL('http://localhost/api/users/login'),
				request: new Request('http://localhost/api/users/login', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ username: 'rest', password: 'FlexiTest-2026!' }),
				}),
				locals: { user: null, strategy: null, sid: null, exp: null },
			} as unknown as APIContext,
			collection,
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as Record<string, unknown>;
		expect(body.token).toBeTypeOf('string');
		expect(body.refreshToken).toBeTypeOf('string');

		const removeConfig = makeConfig({ refreshTokens: true, removeTokenFromResponses: true });
		getFlexicms({ config: removeConfig });
		await getFlexicms().create({
			collection: 'users',
			data: { email: 'norest@example.com', username: 'norest', password: 'FlexiTest-2026!', name: 'NoREST' },
		});
		const removed = await loginOperation(
			{
				params: {},
				url: new URL('http://localhost/api/users/login'),
				request: new Request('http://localhost/api/users/login', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ email: 'norest@example.com', password: 'FlexiTest-2026!' }),
				}),
				locals: { user: null, strategy: null, sid: null, exp: null },
			} as unknown as APIContext,
			removeConfig.collections[0],
		);
		expect(removed.status).toBe(200);
		const removedBody = (await removed.json()) as Record<string, unknown>;
		expect(removedBody.token).toBeUndefined();
		expect(removedBody.exp).toBeUndefined();
		expect(removedBody.refreshToken).toBeUndefined();
		expect(removed.headers.get('set-cookie')).toContain('flexicms-token=');

		const local = await getFlexicms().login({
			collection: 'users',
			email: 'norest@example.com',
			password: 'FlexiTest-2026!',
		});
		expect(local.refreshToken).toBeTypeOf('string');
	});

	it('logout, logout?allSessions, reset-password y borrado revocan los refresh tokens', async () => {
		const config = makeConfig({ refreshTokens: true });
		const { flexicms, login, user } = await seedAndLogin(config);
		const collection = config.collections[0];
		const request = new Request('http://localhost/api/users/me', {
			headers: { authorization: `JWT ${login.token}` },
		});
		const resolution = await resolveRequestUser(request, collection, config, config.db);
		expect(resolution.user).toBeTruthy();
		const logoutRes = await logoutOperation(
			{
				params: {},
				url: new URL('http://localhost/api/users/logout'),
				request: new Request('http://localhost/api/users/logout', { method: 'POST' }),
				locals: {
					user: resolution.user,
					strategy: 'local-jwt',
					sid: resolution.sid,
				},
			} as unknown as APIContext,
			collection,
		);
		expect(logoutRes.status).toBe(200);
		expect(await flexicms.redeemRefreshToken({ collection: 'users', refreshToken: login.refreshToken! })).toBeNull();

		// allSessions invalida todas las sesiones del usuario.
		const loginA = await flexicms.login({ collection: 'users', email: 'dev@example.com', password: 'FlexiTest-2026!' });
		const loginB = await flexicms.login({ collection: 'users', email: 'dev@example.com', password: 'FlexiTest-2026!' });
		const resB = await resolveRequestUser(
			new Request('http://localhost/api/users/me', { headers: { authorization: `JWT ${loginB.token}` } }),
			collection,
			config,
			config.db,
		);
		await logoutOperation(
			{
				params: {},
				url: new URL('http://localhost/api/users/logout?allSessions=true'),
				request: new Request('http://localhost/api/users/logout?allSessions=true', { method: 'POST' }),
				locals: { user: resB.user, strategy: 'local-jwt', sid: resB.sid },
			} as unknown as APIContext,
			collection,
		);
		expect(await flexicms.redeemRefreshToken({ collection: 'users', refreshToken: loginA.refreshToken! })).toBeNull();
		expect(await flexicms.redeemRefreshToken({ collection: 'users', refreshToken: loginB.refreshToken! })).toBeNull();

		// reset-password revoca las sesiones existentes.
		const loginC = await flexicms.login({ collection: 'users', email: 'dev@example.com', password: 'FlexiTest-2026!' });
		const { signResetToken } = await import('@flexicms/core/auth/jwt');
		const resetToken = await signResetToken(collection, user, 60_000, config);
		await flexicms.resetPassword({
			collection: 'users',
			token: resetToken,
			password: 'NewPassword-2026!',
		});
		expect(await flexicms.redeemRefreshToken({ collection: 'users', refreshToken: loginC.refreshToken! })).toBeNull();

		// El refresh token no se acepta como Bearer/cookie ni en /me.
		const loginD = await flexicms.login({ collection: 'users', email: 'dev@example.com', password: 'NewPassword-2026!' });
		const asBearer = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { authorization: `JWT ${loginD.refreshToken}` },
			}),
			collection,
			config,
			config.db,
		);
		expect(asBearer.user).toBeNull();
		const asCookie = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { cookie: `flexicms-token=${encodeURIComponent(loginD.refreshToken!)}` },
			}),
			collection,
			config,
			config.db,
		);
		expect(asCookie.user).toBeNull();
	});

	it('flujo por access token/cookie sigue intacto y extiende con refreshTokens.expiration si está activo', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const config = makeConfig({ tokenExpiration: 3600, refreshTokens: { expiration: 86_400 } });
		const { login } = await seedAndLogin(config);
		const collection = config.collections[0];
		const resolution = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { authorization: `JWT ${login.token}` },
			}),
			collection,
			config,
			config.db,
		);
		const res = await refreshOperation(
			bodyCtx(
				{},
				{
					user: resolution.user,
					strategy: 'local-jwt',
					sid: resolution.sid,
					exp: resolution.exp,
				},
			),
			collection,
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as Record<string, unknown>;
		expect(body.refreshedToken).toBeTypeOf('string');
		expect(body.refreshToken).toBeUndefined();
		const session = await findSession(config.db, 'users', resolution.sid!);
		expect(new Date(session!.expiration).getTime()).toBe(Date.now() + 86_400_000);
	});

	it('refresh token de otra colección responde 403 sin revocar la sesión original', async () => {
		const config = makeConfig({ refreshTokens: true });
		const admins = {
			slug: 'admins',
			labels: { singular: 'Admin', plural: 'Admins' },
			auth: true,
			fields: [],
		} as unknown as Collection;
		config.collections.push(admins);
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const { login } = await seedAndLogin(config);
		const res = await refreshOperation(bodyCtx({ refreshToken: login.refreshToken! }), admins);
		expect(res.status).toBe(403);
		const sid = decryptRefreshToken(login.refreshToken!, config)!.sid;
		expect(await findSession(config.db, 'users', sid)).toBeTruthy();
	});
});

function decryptedRefreshTokenCount(token: string, config: FlexiCmsConfig): number | undefined {
	return decryptRefreshToken(token, config)?.refreshCount;
}
