import { describe, expect, it } from 'vitest';
import {
	DEFAULT_BCRYPT_COST,
	hashPassword,
	needsPasswordRehash,
	resolveCollectionPasswordHashing,
	resolvePasswordHashing,
	verifyPassword,
} from '@flexicms/core/auth/password';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { createFlexicms } from '@flexicms/core/local-api';
import type { Collection, FlexiCmsConfig, PasswordHashingConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';

const password = 'FlexiTest-2026!';

const argon2Fast: PasswordHashingConfig = {
	algorithm: 'argon2id',
	argon2id: { memoryCost: 1024, timeCost: 1, parallelism: 1 },
};

const scryptFast: PasswordHashingConfig = {
	algorithm: 'scrypt',
	scrypt: { cost: 1024, blockSize: 8, parallelism: 1 },
};

function usersCollection(override?: PasswordHashingConfig): Collection {
	return {
		slug: 'users',
		labels: { singular: 'User', plural: 'Users' },
		auth: override ? { passwordHashing: override } : true,
		fields: [{ name: 'name', type: 'text', label: 'Name', required: true }],
	};
}

function makeConfig(
	db: MemoryDatabase,
	passwordHashing?: PasswordHashingConfig,
	collectionOverride?: PasswordHashingConfig,
): FlexiCmsConfig {
	return {
		name: 'password-hashing-test',
		secret: 'password-hashing-test-secret',
		db,
		...(passwordHashing ? { passwordHashing } : {}),
		collections: [usersCollection(collectionOverride)],
	} as unknown as FlexiCmsConfig;
}

describe('password hashing: formatos y verificación', () => {
	it('bcrypt por defecto usa coste 12 y prefijo $2b$', async () => {
		const hash = await hashPassword(password);
		expect(hash.startsWith(`$2b$${DEFAULT_BCRYPT_COST}$`)).toBe(true);
		expect(await verifyPassword(password, hash)).toBe(true);
		expect(await verifyPassword('wrong-password', hash)).toBe(false);
	});

	it('bcrypt acepta coste configurable y detecta rehash por coste', async () => {
		const hash = await hashPassword(password, { algorithm: 'bcrypt', bcrypt: { cost: 4 } });
		expect(hash.startsWith('$2b$04$')).toBe(true);
		expect(needsPasswordRehash(hash, resolvePasswordHashing({ algorithm: 'bcrypt', bcrypt: { cost: 4 } }))).toBe(false);
		expect(needsPasswordRehash(hash, resolvePasswordHashing({ algorithm: 'bcrypt', bcrypt: { cost: 6 } }))).toBe(true);
	});

	it('Argon2id genera PHC autodescriptivo y verifica', async () => {
		const hash = await hashPassword(password, argon2Fast);
		expect(hash.startsWith('$argon2id$v=19$m=1024,t=1,p=1$')).toBe(true);
		expect(await verifyPassword(password, hash)).toBe(true);
		expect(await verifyPassword('wrong-password', hash)).toBe(false);

		const policy = resolvePasswordHashing(argon2Fast);
		expect(needsPasswordRehash(hash, policy)).toBe(false);
		const changedMemory: PasswordHashingConfig = {
			algorithm: 'argon2id',
			argon2id: { memoryCost: 2048, timeCost: 1, parallelism: 1 },
		};
		expect(needsPasswordRehash(hash, resolvePasswordHashing(changedMemory))).toBe(true);
	});

	it('scrypt genera string autodescriptivo con sal y verifica en tiempo constante', async () => {
		const hash = await hashPassword(password, scryptFast);
		expect(hash.startsWith('scrypt$1024$8$1$')).toBe(true);
		expect(hash.split('$')).toHaveLength(6);
		expect(await verifyPassword(password, hash)).toBe(true);
		expect(await verifyPassword('wrong-password', hash)).toBe(false);

		const policy = resolvePasswordHashing(scryptFast);
		expect(needsPasswordRehash(hash, policy)).toBe(false);
		const changedP: PasswordHashingConfig = {
			algorithm: 'scrypt',
			scrypt: { cost: 1024, blockSize: 8, parallelism: 2 },
		};
		expect(needsPasswordRehash(hash, resolvePasswordHashing(changedP))).toBe(true);
	});

	it('verifica cualquier formato almacenado y pide rehash al cambiar de algoritmo', async () => {
		const bcryptHash = await hashPassword(password, { algorithm: 'bcrypt', bcrypt: { cost: 4 } });
		const argonHash = await hashPassword(password, argon2Fast);
		const scryptHash = await hashPassword(password, scryptFast);

		for (const hash of [bcryptHash, argonHash, scryptHash]) {
			expect(await verifyPassword(password, hash)).toBe(true);
		}
		expect(needsPasswordRehash(bcryptHash, resolvePasswordHashing(argon2Fast))).toBe(true);
		expect(needsPasswordRehash(argonHash, resolvePasswordHashing(scryptFast))).toBe(true);
		expect(needsPasswordRehash(scryptHash, resolvePasswordHashing({ algorithm: 'bcrypt' }))).toBe(true);
	});

	it('rechaza hashes inválidos o desconocidos sin lanzar', async () => {
		expect(await verifyPassword(password, null)).toBe(false);
		expect(await verifyPassword(password, '')).toBe(false);
		expect(await verifyPassword(password, 'plain-text')).toBe(false);
		expect(await verifyPassword(password, '$2b$not-a-hash')).toBe(false);
		expect(await verifyPassword(password, '$argon2id$broken')).toBe(false);
		expect(await verifyPassword(password, 'scrypt$1024$8$1$salt$hash')).toBe(false);
	});
});

describe('password hashing: resolución global y override por colección', () => {
	it('por defecto resuelve bcrypt con coste por defecto', () => {
		expect(resolvePasswordHashing()).toEqual({ algorithm: 'bcrypt', cost: DEFAULT_BCRYPT_COST });
	});

	it('fusiona opciones por algoritmo y el override de colección pisa solo lo indicado', () => {
		const global: PasswordHashingConfig = {
			algorithm: 'argon2id',
			argon2id: { memoryCost: 8192, timeCost: 2, parallelism: 1 },
		};
		const override: PasswordHashingConfig = { argon2id: { timeCost: 3 } };
		const resolved = resolveCollectionPasswordHashing(
			{ slug: 'users', fields: [], auth: { passwordHashing: override } },
			{ passwordHashing: global },
		);
		expect(resolved).toEqual({ algorithm: 'argon2id', memoryCost: 8192, timeCost: 3, parallelism: 1 });
	});

	it('el override puede cambiar de algoritmo sin tocar la config global', () => {
		const resolved = resolveCollectionPasswordHashing(
			{ slug: 'users', fields: [], auth: { passwordHashing: scryptFast } },
			{ passwordHashing: argon2Fast },
		);
		expect(resolved).toMatchObject({ algorithm: 'scrypt', cost: 1024, blockSize: 8, parallelism: 1 });
	});
});

describe('password hashing: pipeline de auth y rehash al login', () => {
	it('crea usuarios con bcrypt por defecto', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db));
		const email = 'default-bcrypt@example.com';
		await flexicms.create({
			collection: 'users',
			data: { name: 'Default', email, username: 'default-bcrypt', password },
			showHiddenFields: true,
		});
		const [stored] = await db.list('users', { where: { email }, limit: 1 });
		expect(String(stored.password).startsWith(`$2b$${DEFAULT_BCRYPT_COST}$`)).toBe(true);
		expect((await flexicms.login({ collection: 'users', email, password })).user.email).toBe(email);
	});

	it('respeta el algoritmo global (Argon2id) al crear y hacer login', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, argon2Fast));
		const email = 'global-argon@example.com';
		await flexicms.create({
			collection: 'users',
			data: { name: 'Global', email, username: 'global-argon', password },
			showHiddenFields: true,
		});
		const [stored] = await db.list('users', { where: { email }, limit: 1 });
		expect(String(stored.password).startsWith('$argon2id$')).toBe(true);
		expect((await flexicms.login({ collection: 'users', email, password })).user.email).toBe(email);
	});

	it('el override por colección gana sobre la config global (scrypt)', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, argon2Fast, scryptFast));
		const email = 'override-scrypt@example.com';
		await flexicms.create({
			collection: 'users',
			data: { name: 'Override', email, username: 'override-scrypt', password },
			showHiddenFields: true,
		});
		const [stored] = await db.list('users', { where: { email }, limit: 1 });
		expect(String(stored.password).startsWith('scrypt$1024$8$1$')).toBe(true);
		expect((await flexicms.login({ collection: 'users', email, password })).user.email).toBe(email);
	});

	it('rehashea al login correcto cuando cambia la política (bcrypt -> argon2id)', async () => {
		const db = new MemoryDatabase();
		const email = 'rehash@example.com';
		const legacy = createFlexicms(
			makeConfig(db, { algorithm: 'bcrypt', bcrypt: { cost: 4 } }),
		);
		await legacy.create({
			collection: 'users',
			data: { name: 'Rehash', email, username: 'rehash-user', password },
			showHiddenFields: true,
		});
		const [before] = await db.list('users', { where: { email }, limit: 1 });
		expect(String(before.password).startsWith('$2b$04$')).toBe(true);

		const upgraded = createFlexicms(makeConfig(db, argon2Fast));
		const login = await upgraded.login({ collection: 'users', email, password });
		expect(login.user.email).toBe(email);

		const [after] = await db.list('users', { where: { email }, limit: 1 });
		expect(String(after.password).startsWith('$argon2id$')).toBe(true);
		expect(after.password).not.toBe(before.password);
		expect(await verifyPassword(password, String(after.password))).toBe(true);
		expect((await upgraded.login({ collection: 'users', email, password })).user.email).toBe(email);
	});

	it('un login fallido no rehashea ni cambia el hash', async () => {
		const db = new MemoryDatabase();
		const email = 'failed-rehash@example.com';
		const legacy = createFlexicms(makeConfig(db, { algorithm: 'bcrypt', bcrypt: { cost: 4 } }));
		await legacy.create({
			collection: 'users',
			data: { name: 'Failed', email, username: 'failed-rehash', password },
			showHiddenFields: true,
		});
		const [before] = await db.list('users', { where: { email }, limit: 1 });
		const upgraded = createFlexicms(makeConfig(db, argon2Fast));
		await expect(upgraded.login({ collection: 'users', email, password: 'wrong-password' })).rejects.toThrow();
		const [after] = await db.list('users', { where: { email }, limit: 1 });
		expect(after.password).toBe(before.password);
	});
});

describe('password hashing: validación de config', () => {
	const baseConfig = (extra: Partial<FlexiCmsConfig>): FlexiCmsConfig =>
		({
			name: 'validate-password-hashing',
			secret: 'validate-password-hashing-secret',
			db: new MemoryDatabase() as unknown as FlexiCmsConfig['db'],
			collections: [usersCollection()],
			...extra,
		}) as FlexiCmsConfig;

	it('acepta configuraciones válidas para los tres algoritmos', () => {
		expect(validateConfig(baseConfig({}))).toEqual([]);
		expect(validateConfig(baseConfig({ passwordHashing: argon2Fast }))).toEqual([]);
		expect(validateConfig(baseConfig({ passwordHashing: scryptFast }))).toEqual([]);
	});

	it('rechaza algoritmo y parámetros inválidos en la config global', () => {
		const errors = validateConfig(
			baseConfig({
				passwordHashing: {
					algorithm: 'md5' as never,
					bcrypt: { cost: 3 },
					argon2id: { memoryCost: 512, timeCost: 0, parallelism: 0 },
					scrypt: { cost: 1000, blockSize: 0, parallelism: 0, maxmem: 1024 },
				},
			}),
		);
		expect(errors.some((error) => error.includes('passwordHashing.algorithm'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.bcrypt.cost'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.argon2id.memoryCost'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.argon2id.timeCost'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.argon2id.parallelism'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.scrypt.cost'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.scrypt.blockSize'))).toBe(true);
		expect(errors.some((error) => error.includes('passwordHashing.scrypt.parallelism'))).toBe(true);
	});

	it('rechaza overrides inválidos en auth.passwordHashing', () => {
		const invalidUsers: Collection = {
			...usersCollection({ algorithm: 'argon2id', argon2id: { memoryCost: 4096 } }),
			auth: { passwordHashing: { algorithm: 'md5' as never } },
		};
		const errors = validateConfig({
			...baseConfig({}),
			collections: [invalidUsers],
		});
		expect(errors.some((error) => error.includes('users.auth.passwordHashing.algorithm'))).toBe(true);
	});

	it('exige maxmem suficiente para scrypt', () => {
		const errors = validateConfig(
			baseConfig({ passwordHashing: { algorithm: 'scrypt', scrypt: { cost: 32768, blockSize: 8, maxmem: 1024 } } }),
		);
		expect(errors.some((error) => error.includes('scrypt.maxmem'))).toBe(true);
	});
});
