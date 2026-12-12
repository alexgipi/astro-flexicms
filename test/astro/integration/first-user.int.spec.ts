import { describe, expect, it } from 'vitest';
import { MemoryDatabase } from '../../__helpers/memory-db';
import { getFirstUserState, createFirstUser, firstUserWritableFields } from '@flexicms/core/auth/first-user';
import { getAdminUserCollection } from '@flexicms/core/collections';
import { createFlexicms } from '@flexicms/core/local-api';
import { verifyPassword } from '@flexicms/core/auth/password';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { APIError } from '@flexicms/core/local-api/errors';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * first-user-setup (spec `specs/admin-panel/first-user-setup/`): estado inicial,
 * creación por el pipeline de auth y límites de seguridad del bootstrap.
 *
 * Cobertura R5.1–R5.4: colección vacía/no vacía con `admin.user` explícito y
 * fallback, documentos de otras colecciones, ausencia de colección admin,
 * creación/validación/hooks/hash/verify/Access Control, cierre del bootstrap y
 * concurrencia.
 */

interface BuildOptions {
	adminUser?: string;
	verify?: boolean;
	accessAdmin?: () => boolean;
	withJoin?: boolean;
}

function usersCollection(options: BuildOptions = {}, hooks: Record<string, unknown> = {}): Collection {
	return {
		slug: 'users',
		labels: { singular: 'User', plural: 'Users' },
		auth: options.verify === true
			? {
				verify: {
					generateEmailHTML: ({ token }: { token: string }) => `<p>verify ${token}</p>`,
					generateEmailSubject: () => 'Verify your email',
				},
			}
			: true,
		...(options.accessAdmin ? { access: { admin: options.accessAdmin } } : {}),
		hooks,
		fields: [
			{ name: 'name', type: 'text', label: 'Name', required: true },
			{ name: 'role', type: 'text', label: 'Role', defaultValue: 'admin' },
			{ name: 'secret', type: 'text', label: 'Secret', hidden: true },
			...(options.withJoin === true
				? [{ name: 'user_posts', type: 'join' as const, label: 'User Posts', collection: 'posts', on: 'author', defaultLimit: 5, maxDepth: 0 }]
				: []),
		],
	} as unknown as Collection;
}

const postsCollection: Collection = {
	slug: 'posts',
	labels: { singular: 'Post', plural: 'Posts' },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'author', type: 'relationship', label: 'Author', relationTo: 'users' },
	],
} as unknown as Collection;

function makeConfig(options: BuildOptions = {}, hooks: Record<string, unknown> = {}): { config: FlexiCmsConfig; db: MemoryDatabase } {
	const db = new MemoryDatabase();
	const config = {
		name: 'first-user-test',
		secret: 'first-user-test-secret',
		db,
		collections: [usersCollection(options, hooks), postsCollection],
		...(options.adminUser ? { admin: { user: options.adminUser } } : {}),
	} as unknown as FlexiCmsConfig;
	return { config, db };
}

const validData = { name: 'Ada Admin', email: 'Ada@Example.com', password: 'FlexiTest-2026!' };

describe('first-user-setup: detección del estado inicial (R1)', () => {
	it('colección vacía con admin.user explícito', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		const state = await getFirstUserState(config);
		expect(state.collection?.slug).toBe('users');
		expect(state.empty).toBe(true);
	});

	it('colección vacía con fallback a la primera colección con auth', async () => {
		const { config } = makeConfig();
		expect(getAdminUserCollection(config)?.slug).toBe('users');
		const state = await getFirstUserState(config);
		expect(state.collection?.slug).toBe('users');
		expect(state.empty).toBe(true);
	});

	it('documentos de otras colecciones no afectan al resultado (R1.2)', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		const flexicms = createFlexicms(config);
		await flexicms.create({ collection: 'posts', data: { title: 'Un post no es un usuario' } });
		const state = await getFirstUserState(config);
		expect(state.empty).toBe(true);
	});

	it('la colección no está vacía cuando existe un usuario', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		const flexicms = createFlexicms(config);
		await flexicms.create({ collection: 'users', data: { ...validData, email: 'first@example.com', username: 'first' } });
		const state = await getFirstUserState(config);
		expect(state.empty).toBe(false);
	});

	it('sin colección de auth el bootstrap no se habilita (R1.4)', async () => {
		const db = new MemoryDatabase();
		const config = {
			name: 'no-auth',
			db,
			collections: [postsCollection],
		} as unknown as FlexiCmsConfig;
		const state = await getFirstUserState(config);
		expect(state.collection).toBeUndefined();
		await expect(createFirstUser({ config, data: validData })).rejects.toMatchObject({ status: 404 });
	});
});

describe('first-user-setup: creación del primer usuario (R3)', () => {
	it('crea el usuario con email normalizado, hash de contraseña y hooks del pipeline', async () => {
		const hookCalls: string[] = [];
		const hooks = {
			beforeChange: [() => { hookCalls.push('beforeChange'); }],
			afterChange: [() => { hookCalls.push('afterChange'); }],
		};
		const { config, db } = makeConfig({ adminUser: 'users', withJoin: true }, hooks);
		const { user, verifyRequired } = await createFirstUser({ config, data: { ...validData, role: 'super' } });

		expect(verifyRequired).toBe(false);
		expect((user as Record<string, unknown>).email).toBe('ada@example.com');
		expect((user as Record<string, unknown>).username).toBe('ada');
		expect((user as Record<string, unknown>).role).toBe('super');
		// El hash vive en la base de datos, nunca en la respuesta (R3.4).
		expect(user).not.toHaveProperty('password');
		const stored = await db.list('users', { limit: 1 });
		expect(stored).toHaveLength(1);
		expect(typeof stored[0].password).toBe('string');
		expect(String(stored[0].password)).not.toBe(validData.password);
		expect(await verifyPassword(validData.password, String(stored[0].password))).toBe(true);
		expect(hookCalls).toEqual(expect.arrayContaining(['beforeChange', 'afterChange']));
	});

	it('filtra campos join, ocultos e internos del payload del cliente (R3.2/R3.4)', async () => {
		const { config } = makeConfig({ adminUser: 'users', withJoin: true });
		const writable = firstUserWritableFields(getAdminUserCollection(config)!);
		expect(writable).not.toContain('user_posts');
		expect(writable).not.toContain('secret');
		expect(writable).not.toContain('_verified');
		expect(writable).toContain('email');
		expect(writable).toContain('password');

		const { user } = await createFirstUser({
			config,
			data: { ...validData, _verified: true, apiKey: 'injected', loginAttempts: 9, secret: 'leak' },
		});
		expect(user).not.toHaveProperty('secret');
		expect((user as Record<string, unknown>)._verified).not.toBe(true);
	});

	it('los errores de validación llegan por campo con status 400 (R3.4)', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		const error = await createFirstUser({ config, data: { email: 'no-name@example.com', password: 'FlexiTest-2026!' } })
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(APIError);
		const apiError = error as APIError & { errors?: { field: string; message: string }[] };
		expect(apiError.status).toBe(400);
		expect(apiError.errors?.some((e) => e.field === 'name')).toBe(true);
	});

	it('con auth.verify: no se inicia sesión antes de verificar (R3.5)', async () => {
		const { config } = makeConfig({ adminUser: 'users', verify: true });
		const { verifyRequired } = await createFirstUser({ config, data: validData });
		expect(verifyRequired).toBe(true);

		const flexicms = createFlexicms(config);
		const stored = await config.db.list('users', { limit: 1 });
		expect(stored[0]._verified).toBe(false);
		expect(typeof stored[0]._verificationToken).toBe('string');
		await expect(
			flexicms.login({ collection: 'users', email: validData.email.toLowerCase(), password: validData.password }),
		).rejects.toMatchObject({ status: 403 });
	});

	it('sin verificación, las credenciales del alta sirven para el login directo (ajuste R3.5)', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		const { verifyRequired } = await createFirstUser({ config, data: validData });
		expect(verifyRequired).toBe(false);

		const flexicms = createFlexicms(config);
		const result = await flexicms.login({
			collection: 'users',
			email: validData.email.toLowerCase(),
			password: validData.password,
		});
		expect(typeof result.token).toBe('string');
		expect(String(result.user.id)).toBe(String((await config.db.list('users', { limit: 1 }))[0].id));
	});

	it('crear el usuario no concede permisos que access.admin deniega (R3.6)', async () => {
		const { config } = makeConfig({ adminUser: 'users', accessAdmin: () => false });
		const { user } = await createFirstUser({ config, data: validData });
		const adminCol = getAdminUserCollection(config)!;
		const access = await resolveAccess({
			owner: adminCol,
			operation: 'admin',
			req: buildAccessRequest(adminCol, user as Record<string, unknown>, config),
		});
		expect(access).toBe(false);
	});

	it('con access.admin por defecto la cuenta puede administrar (R3.6, contraste)', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		const { user } = await createFirstUser({ config, data: validData });
		const adminCol = getAdminUserCollection(config)!;
		const access = await resolveAccess({
			owner: adminCol,
			operation: 'admin',
			req: buildAccessRequest(adminCol, user as Record<string, unknown>, config),
		});
		expect(access).toBe(true);
	});
});

describe('first-user-setup: límites del bootstrap (R4)', () => {
	it('una vez creado el usuario, el estado no está vacío y el alta se rechaza (R4.3)', async () => {
		const { config } = makeConfig({ adminUser: 'users' });
		await createFirstUser({ config, data: validData });

		const state = await getFirstUserState(config);
		expect(state.empty).toBe(false);

		const error = await createFirstUser({ config, data: { ...validData, email: 'second@example.com' } })
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(APIError);
		expect((error as APIError).status).toBe(403);
	});

	it('solicitudes concurrentes crean como máximo un usuario (R4.2)', async () => {
		const { config, db } = makeConfig({ adminUser: 'users' });
		const attempts = Array.from({ length: 8 }, (_, i) =>
			createFirstUser({
				config,
				data: { ...validData, email: `racer-${i}@example.com`, name: `Racer ${i}` },
			}).then(
				() => ({ ok: true }),
				(error: APIError) => ({ ok: false, status: error.status }),
			),
		);
		const results = await Promise.all(attempts);

		const created = results.filter((r) => r.ok);
		expect(created).toHaveLength(1);
		expect(results.filter((r) => !r.ok)).toHaveLength(7);
		expect(await db.count('users')).toBe(1);
	});

	it('la comprobación de vacío no depende del access.read público (R1.3)', async () => {
		const db = new MemoryDatabase();
		const restrictedUsers: Collection = {
			...usersCollection(),
			access: { read: () => false },
		} as unknown as Collection;
		const config = {
			name: 'restricted-read',
			secret: 'first-user-test-secret',
			db,
			collections: [restrictedUsers, postsCollection],
			admin: { user: 'users' },
		} as unknown as FlexiCmsConfig;

		const state = await getFirstUserState(config);
		expect(state.empty).toBe(true);
		const { user } = await createFirstUser({ config, data: validData });
		expect(user).toHaveProperty('id');
	});
});
