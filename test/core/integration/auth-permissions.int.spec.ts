import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCms } from '@flexicms/core/local-api';
import { localApiAppConfig } from '../../local-api/fixtures/app-config';

/** local-api L23: `auth()` incluye el mapa de permisos del usuario resuelto. */

const flexicms: FlexiCms = createFlexicms(localApiAppConfig);
const email = `auth-permissions-${randomUUID()}@example.com`;
const password = 'FlexiTest-2026!';
let userId: string;
let token: string;

beforeAll(async () => {
	const user = await flexicms.create({
		collection: 'users',
		data: { name: 'Permissions Test', email, username: `perm-${randomUUID()}`, password },
	});
	userId = String(user.id);
	await flexicms.config.db.update('users', userId, { _verified: true });
	token = String((await flexicms.login({ collection: 'users', email, password })).token);
});

afterAll(async () => {
	await flexicms.config.db.delete('users', userId).catch(() => undefined);
});

describe('local-api L23: auth().permissions', () => {
	it('devuelve el mapa completo para el usuario autenticado', async () => {
		const result = await flexicms.auth({
			collection: 'users',
			headers: new Headers({ Authorization: `JWT ${token}` }),
		});

		expect(result.user?.id).toBe(userId);
		expect(result.permissions).not.toBeNull();
		expect(result.permissions?.canAccessAdmin).toBe(true);
		expect(result.permissions?.collections.users.read).toEqual({ permission: true });
		expect(result.permissions?.collections.posts.read).toEqual({ permission: true });
		expect(result.permissions?.globals.site_settings.read).toEqual({ permission: true });
		// No se exponen campos ocultos en el usuario, pero sí su permiso de lectura.
		expect(result.user && 'password' in result.user).toBe(false);
	});

	it('devuelve permissions: null sin sesión', async () => {
		const anonymous = await flexicms.auth({ collection: 'users', headers: new Headers() });
		expect(anonymous.user).toBeNull();
		expect(anonymous.permissions).toBeNull();
	});
});
