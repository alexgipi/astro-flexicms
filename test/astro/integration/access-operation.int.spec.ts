import type { APIContext } from 'astro';
import { beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema, setFlexicmsConfig } from '@flexicms/core/collections';
import { getCollection } from '@flexicms/core/flexi/config-helpers';
import { getFlexicms } from '@flexicms/core/local-api';
import { accessOperation } from '@flexicms/core/api/access';
import { meOperation } from '@flexicms/core/auth/operations';
import { localApiAppConfig } from '../../local-api/fixtures/app-config';

/**
 * local-api L23 en HTTP (offline, sin servidor): `/me` refleja permisos y
 * `/api/access` expone el mismo mapa. El middleware ya resolvió `locals.user`.
 */

beforeAll(async () => {
	setFlexicmsConfig(localApiAppConfig);
	getFlexicms({ config: localApiAppConfig });
	await ensureSchema(localApiAppConfig);
});

const ctx = (user: Record<string, unknown> | null): APIContext =>
	({
		params: {},
		url: new URL('http://localhost/api/access'),
		request: new Request('http://localhost/api/access'),
		locals: { user, strategy: user ? 'local-jwt' : undefined, sid: null },
	}) as unknown as APIContext;

const authenticated = { id: 'u1', email: 'admin@example.com', role: 'admin' };

describe('REST: Access Operation', () => {
	it('GET /api/{col}/me incluye el mapa de permisos', async () => {
		const collection = getCollection(localApiAppConfig, 'users')!;
		const res = await meOperation(ctx(authenticated), collection);
		const body = (await res.json()) as Record<string, any>;

		expect(res.status).toBe(200);
		expect(body.user.id).toBe('u1');
		expect(body.permissions.canAccessAdmin).toBe(true);
		expect(body.permissions.collections.posts.read).toEqual({ permission: true });
		expect(body.permissions.globals.site_settings.read).toEqual({ permission: true });
	});

	it('POST /api/access devuelve el mapa para el usuario autenticado', async () => {
		const res = await accessOperation(ctx(authenticated));
		const body = (await res.json()) as Record<string, any>;

		expect(res.status).toBe(200);
		expect(body.canAccessAdmin).toBe(true);
		expect(body.collections.users.create).toEqual({ permission: true });
		expect(body.globals.site_settings.update).toEqual({ permission: true });
	});

	it('sin usuario, /api/access devuelve permisos denegados', async () => {
		const res = await accessOperation(ctx(null));
		const body = (await res.json()) as Record<string, any>;

		expect(res.status).toBe(200);
		expect(body.canAccessAdmin).toBe(false);
		expect(body.collections.users.create).toEqual({ permission: false });
	});
});
