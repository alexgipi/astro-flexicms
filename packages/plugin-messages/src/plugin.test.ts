import assert from 'node:assert/strict';

import { messagesPlugin } from '@flexicms/plugin-messages';

import { defineConfig, type DatabaseAdapter, type FlexiCmsConfig } from '@flexicms/core/flexi';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';

/**
 * Adapter conforme mínimo (adapter-interface R1.1): `defineConfig` valida el
 * contrato y estos tests no tocan la BD.
 */
const conformingDb: DatabaseAdapter = {
	async tableExists() {
		return false;
	},
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async list() {
		return [];
	},
	async get() {
		return null;
	},
	async count() {
		return 0;
	},
	async create() {
		return {};
	},
	async update() {
		return null;
	},
	async delete() {
		return null;
	},
};

function makeConfig(includeUsers = true): FlexiCmsConfig {
	return {
		name: 'messages-plugin-test',
		db: conformingDb,
		collections: [
			...(includeUsers ? [{ slug: 'users', labels: { singular: 'User', plural: 'Users' }, fields: [] }] : []),
			{ slug: 'pages', labels: { singular: 'Page', plural: 'Pages' }, fields: [] },
		],
	};
}

function test(name: string, run: () => void): void {
	run();
	console.log(`  PASS ${name}`);
}

console.log('\n[@flexicms/plugin-messages] configuración');

test('defineConfig añade Messages y los campos declarados', () => {
	const input = makeConfig();
	const effective = defineConfig({ ...input, plugins: [messagesPlugin()] });
	const messages = effective.collections.find((collection) => collection.slug === 'messages');

	assert.ok(messages);
	assert.deepEqual(messages.labels, { singular: 'Message', plural: 'Messages' });
	assert.deepEqual(messages.fields, [
		{ name: 'sender', type: 'relationship', relationTo: 'users' },
		{ name: 'receiver', type: 'relationship', relationTo: 'users' },
		{ name: 'content', type: 'textarea' },
	]);
	assert.deepEqual(effective.collections.map(({ slug }) => slug), ['users', 'pages', 'messages']);
	assert.deepEqual(validateConfig(effective), []);
});

test('conserva la configuración original y no muta su array de colecciones', () => {
	const input = makeConfig();
	const originalCollections = input.collections;
	const originalPages = input.collections[1];
	const effective = defineConfig({ ...input, plugins: [messagesPlugin()] });

	assert.equal(input.collections, originalCollections);
	assert.deepEqual(input.collections.map(({ slug }) => slug), ['users', 'pages']);
	assert.notEqual(effective.collections, originalCollections);
	assert.equal(effective.collections[1], originalPages);
	assert.equal(effective.name, input.name);
});

test('la validación normal informa si la colección users no está configurada', () => {
	const effective = defineConfig({ ...makeConfig(false), plugins: [messagesPlugin()] });
	const errors = validateConfig(effective);

	assert.ok(errors.some((error) => error.includes("'relationTo' apunta a la colección inexistente 'users'")));
});

test('permite renombrar la colección creada con slugMap.messages', () => {
	const input = makeConfig();
	const effective = defineConfig({ ...input, plugins: [messagesPlugin({ slugMap: { messages: 'mensajes' } })] });
	const messages = effective.collections.find((collection) => collection.slug === 'mensajes');

	assert.ok(messages);
	assert.deepEqual(messages.labels, { singular: 'Message', plural: 'Messages' });
	assert.deepEqual(messages.fields, [
		{ name: 'sender', type: 'relationship', relationTo: 'users' },
		{ name: 'receiver', type: 'relationship', relationTo: 'users' },
		{ name: 'content', type: 'textarea' },
	]);
	assert.deepEqual(effective.collections.map(({ slug }) => slug), ['users', 'pages', 'mensajes']);
});

test('permite apuntar sender/receiver a otra colección existente con usersSlug', () => {
	const input = makeConfig();
	const effective = defineConfig({ ...input, plugins: [messagesPlugin({ usersSlug: 'staff' })] });
	const messages = effective.collections.find((collection) => collection.slug === 'messages');

	assert.ok(messages);
	assert.deepEqual(messages.fields, [
		{ name: 'sender', type: 'relationship', relationTo: 'staff' },
		{ name: 'receiver', type: 'relationship', relationTo: 'staff' },
		{ name: 'content', type: 'textarea' },
	]);
});

test('falla explícitamente si ya existe el slug mapeado', () => {
	const input: FlexiCmsConfig = {
		...makeConfig(),
		collections: [...makeConfig().collections, { slug: 'mensajes', labels: { singular: 'Custom message', plural: 'Custom messages' }, fields: [] }],
	};

	assert.throws(
		() => defineConfig({ ...input, plugins: [messagesPlugin({ slugMap: { messages: 'mensajes' } })] }),
		/\[flexicms:plugin-messages\] La colección 'mensajes' ya existe/,
	);
	assert.equal(input.collections.filter((collection) => collection.slug === 'mensajes').length, 1);
});

test('falla explícitamente si ya existe el slug messages', () => {
	const input: FlexiCmsConfig = {
		...makeConfig(),
		collections: [...makeConfig().collections, { slug: 'messages', labels: { singular: 'Custom message', plural: 'Custom messages' }, fields: [] }],
	};

	assert.throws(
		() => defineConfig({ ...input, plugins: [messagesPlugin()] }),
		/\[flexicms:plugin-messages\] La colección 'messages' ya existe/,
	);
	assert.equal(input.collections.filter((collection) => collection.slug === 'messages').length, 1);
});

console.log('[@flexicms/plugin-messages] Todas las pruebas pasaron.');
