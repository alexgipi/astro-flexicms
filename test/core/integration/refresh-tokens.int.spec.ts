import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIContext } from 'astro';
import { decryptRefreshToken } from '@flexicms/core/auth/refresh-tokens';
import { loginOperation, logoutOperation, refreshOperation } from '@flexicms/core/auth/operations';
import { resolveRequestUser } from '@flexicms/core/auth/strategies';
import { SESSIONS_TABLE } from '@flexicms/core/auth/sessions';
import { getFlexicms } from '@flexicms/core/local-api';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';

afterEach(() => {
	vi.useRealTimers();
});

function makeConfig(overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'refresh-tokens-int-test',
		secret: 'refresh-tokens-int-test-secret',
		db: new MemoryDatabase(),
		collections: [
			{
				slug: 'users',
				labels: { singular: 'User', plural: 'Users' },
				auth: {
					tokenExpiration: 3600,
					refreshTokens: { expiration: 86_400 },
				},
				fields: [{ name: 'name', type: 'text', label: 'Name' }],
			},
		],
		...overrides,
	} as unknown as FlexiCmsConfig;
}

function requestCtx(body: unknown, locals: Record<string, unknown> = {}): APIContext {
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

async function setup(overrides: Partial<FlexiCmsConfig> = {}) {
	const config = makeConfig(overrides);
	const flexicms = getFlexicms({ config });
	await flexicms.create({
		collection: 'users',
		data: {
			email: 'dev@example.com',
			username: 'dev',
			password: 'FlexiTest-2026!',
			name: 'Dev',
		},
	});
	const collection = config.collections[0] as Collection;
	const loginRes = await loginOperation(
		{
			params: {},
			url: new URL('http://localhost/api/users/login'),
			request: new Request('http://localhost/api/users/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'dev@example.com', password: 'FlexiTest-2026!' }),
			}),
			locals: { user: null, strategy: null, sid: null, exp: null },
		} as unknown as APIContext,
		collection,
	);
	const login = (await loginRes.json()) as {
		token: string;
		refreshToken: string;
		exp: number;
		user: Record<string, unknown>;
	};
	return { config, flexicms, collection, login };
}

describe('refresh tokens — integración REST/Local API', () => {
	it('login REST → access token expirado → refresh 200 → nuevo token válido; reuso 403 revoca', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const { config, collection, login } = await setup();
		expect(login.refreshToken).toBeTruthy();

		vi.setSystemTime(new Date('2026-01-01T03:00:00Z'));
		const expired = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { authorization: `JWT ${login.token}` },
			}),
			collection,
			config,
			config.db,
		);
		expect(expired.user).toBeNull();

		const refreshed = await refreshOperation(
			requestCtx({ refreshToken: login.refreshToken }),
			collection,
		);
		expect(refreshed.status).toBe(200);
		const body = (await refreshed.json()) as {
			refreshedToken: string;
			refreshToken: string;
			exp: number;
			message: string;
			user: Record<string, unknown>;
		};
		expect(body.message).toBe('Token refresh successful');
		expect(body.user.collection).toBe('users');
		expect(refreshed.headers.get('set-cookie')).toContain('flexicms-token=');

		const valid = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { authorization: `JWT ${body.refreshedToken}` },
			}),
			collection,
			config,
			config.db,
		);
		expect(valid.user?.email).toBe('dev@example.com');

		// Pasada la gracia, el token usado es reuso: 403 y sesión revocada.
		vi.setSystemTime(new Date('2026-01-01T03:00:31Z'));
		const reuse = await refreshOperation(
			requestCtx({ refreshToken: login.refreshToken }),
			collection,
		);
		expect(reuse.status).toBe(403);
		const afterRevoke = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { authorization: `JWT ${body.refreshedToken}` },
			}),
			collection,
			config,
			config.db,
		);
		expect(afterRevoke.user).toBeNull();
	});

	it('doble refresco concurrente: ambos 200, contador absoluto 1 y tokens válidos pasada la gracia', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const { config, collection, login } = await setup();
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

		const [first, second] = await Promise.all([
			refreshOperation(requestCtx({ refreshToken: login.refreshToken }), collection),
			refreshOperation(requestCtx({ refreshToken: login.refreshToken }), collection),
		]);
		expect(first.status).toBe(200);
		expect(second.status).toBe(200);
		const firstBody = (await first.json()) as { refreshToken: string };
		const secondBody = (await second.json()) as { refreshToken: string };
		const sid = decryptRefreshToken(login.refreshToken, config)!.sid;
		const rows = await config.db.list(SESSIONS_TABLE, { where: { sid } });
		expect(rows[0].refreshCount).toBe(1);

		vi.setSystemTime(new Date(Date.now() + 60_000));
		for (const token of [firstBody.refreshToken, secondBody.refreshToken]) {
			const res = await refreshOperation(requestCtx({ refreshToken: token }), collection);
			expect(res.status).toBe(200);
		}
	});

	it('Local API login/redeem, logout y removeTokenFromResponses', async () => {
		vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
		const { config, flexicms, collection } = await setup();
		const login = await flexicms.login({
			collection: 'users',
			email: 'dev@example.com',
			password: 'FlexiTest-2026!',
		});
		expect(login.refreshToken).toBeTypeOf('string');
		const redeemed = await flexicms.redeemRefreshToken({
			collection: 'users',
			refreshToken: login.refreshToken!,
		});
		expect(redeemed?.refreshToken).toBeTypeOf('string');
		expect(redeemed?.user.password).toBeUndefined();

		const resolution = await resolveRequestUser(
			new Request('http://localhost/api/users/me', {
				headers: { authorization: `JWT ${login.token}` },
			}),
			collection,
			config,
			config.db,
		);
		await logoutOperation(
			{
				params: {},
				url: new URL('http://localhost/api/users/logout'),
				request: new Request('http://localhost/api/users/logout', { method: 'POST' }),
				locals: { user: resolution.user, strategy: 'local-jwt', sid: resolution.sid },
			} as unknown as APIContext,
			collection,
		);
		expect(
			await flexicms.redeemRefreshToken({
				collection: 'users',
				refreshToken: redeemed!.refreshToken,
			}),
		).toBeNull();

		const removeConfig = makeConfig();
		removeConfig.collections[0].auth = {
			tokenExpiration: 3600,
			refreshTokens: true,
			removeTokenFromResponses: true,
		};
		const removeFlexicms = getFlexicms({ config: removeConfig });
		await removeFlexicms.create({
			collection: 'users',
			data: { email: 'remove@example.com', username: 'remove', password: 'FlexiTest-2026!', name: 'R' },
		});
		const removeLogin = await removeFlexicms.login({
			collection: 'users',
			email: 'remove@example.com',
			password: 'FlexiTest-2026!',
		});
		expect(removeLogin.refreshToken).toBeTypeOf('string');
		const collection2 = removeConfig.collections[0] as Collection;
		const res = await refreshOperation(
			requestCtx({ refreshToken: removeLogin.refreshToken! }),
			collection2,
		);
		const body = (await res.json()) as Record<string, unknown>;
		expect(body.refreshToken).toBeUndefined();
		expect(body.refreshedToken).toBeUndefined();
		expect(res.headers.get('set-cookie')).toContain('flexicms-token=');
	});
});
