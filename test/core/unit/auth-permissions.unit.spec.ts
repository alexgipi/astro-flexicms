import { describe, expect, it } from 'vitest';
import type { AccessArgs } from '@flexicms/core/flexi/types';
import { defineConfig } from '@flexicms/core/flexi';
import { computePermissions } from '@flexicms/core/access/permissions';
import { JOBS_STATS_TABLE, JOBS_TABLE } from '@flexicms/core/jobs/table';
import { LOCKS_TABLE } from '@flexicms/core/locks/table';
import { SESSIONS_TABLE } from '@flexicms/core/auth/sessions';
import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * local-api L23 (Access Operation): shape del mapa y ejecución de las access
 * fns sin documento (Payload: `id`/`data`/`doc`/`siblingData` undefined).
 */

const readArgs: AccessArgs[] = [];
const constraint = { role: { equals: 'admin' } };

const config = defineConfig({
	name: 'permissions',
	secret: 'permissions-test-secret',
	admin: { user: 'users' },
	db: new MemoryDatabase(),
	collections: [
		{
			slug: 'users',
			fields: [],
			auth: true,
			access: { admin: ({ req }) => req.user?.role === 'admin' },
		},
		{
			slug: 'posts',
			fields: [],
			versions: { drafts: true },
			access: {
				read: (args) => {
					readArgs.push(args);
					return true;
				},
				update: ({ req }) => (req.user?.role === 'admin' ? true : constraint),
				delete: () => false,
			},
		},
		// Tablas internas: no deben aparecer en el mapa.
		{ slug: JOBS_TABLE, fields: [] },
		{ slug: SESSIONS_TABLE, fields: [] },
		{ slug: LOCKS_TABLE, fields: [] },
	],
	globals: [
		{
			slug: 'settings',
			label: 'Settings',
			fields: [],
			access: { read: () => true },
		},
		{ slug: JOBS_STATS_TABLE, label: 'Jobs stats', fields: [] },
	],
});

describe('local-api L23: computePermissions', () => {
	it('refleja CRUD, admin/unlock/readVersions, globals y canAccessAdmin', async () => {
		const permissions = await computePermissions({ config, user: { id: '1', role: 'admin' } });

		expect(permissions.canAccessAdmin).toBe(true);
		expect(permissions.collections.users).toMatchObject({
			create: { permission: true },
			read: { permission: true },
			update: { permission: true },
			delete: { permission: true },
			admin: { permission: true },
			unlock: { permission: true },
		});
		expect(permissions.collections.posts.read).toEqual({ permission: true });
		expect(permissions.collections.posts.update).toEqual({ permission: true });
		expect(permissions.collections.posts.delete).toEqual({ permission: false });
		expect(permissions.collections.posts.readVersions).toEqual({ permission: true });
		expect(permissions.globals.settings).toEqual({
			read: { permission: true },
			update: { permission: true },
		});
	});

	it('expone los Where como constraint sin evaluarlos contra documentos', async () => {
		const permissions = await computePermissions({ config, user: { id: '2', role: 'editor' } });
		expect(permissions.collections.posts.update).toEqual({ permission: true, where: constraint });
		expect(permissions.canAccessAdmin).toBe(false);
		expect(permissions.collections.users.admin).toEqual({ permission: false });
	});

	it('ejecuta las access fns con id/data/doc/siblingData indefinidos', async () => {
		readArgs.length = 0;
		await computePermissions({ config, user: { id: '1' } });
		expect(readArgs).toHaveLength(1);
		expect(readArgs[0].id).toBeUndefined();
		expect(readArgs[0].data).toBeUndefined();
		expect(readArgs[0].doc).toBeUndefined();
		expect(readArgs[0].siblingData).toBeUndefined();
		expect(readArgs[0].req.user).toEqual({ id: '1' });
		expect(readArgs[0].req.flexicms).toBeDefined();
	});

	it('con usuario anónimo aplica el default Boolean(user) a todo', async () => {
		const permissions = await computePermissions({ config, user: null });
		expect(permissions.canAccessAdmin).toBe(false);
		expect(permissions.collections.users.create).toEqual({ permission: false });
		// El access explícito `read: () => true` se respeta también sin usuario.
		expect(permissions.collections.posts.read).toEqual({ permission: true });
		expect(permissions.globals.settings.read).toEqual({ permission: true });
	});

	it('excluye las colecciones y globals internos del mapa', async () => {
		const permissions = await computePermissions({ config, user: { id: '1', role: 'admin' } });
		for (const slug of [JOBS_TABLE, SESSIONS_TABLE, LOCKS_TABLE]) {
			expect(permissions.collections[slug]).toBeUndefined();
		}
		expect(permissions.globals[JOBS_STATS_TABLE]).toBeUndefined();
	});

	it('canAccessAdmin es false sin colección admin', async () => {
		const withoutAdmin = defineConfig({
			name: 'no-admin',
			secret: 's',
			db: new MemoryDatabase(),
			collections: [{ slug: 'posts', fields: [] }],
		});
		const permissions = await computePermissions({ config: withoutAdmin, user: { id: '1' } });
		expect(permissions.canAccessAdmin).toBe(false);
		expect(permissions.collections.posts.admin).toBeUndefined();
	});
});
