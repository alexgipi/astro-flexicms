import assert from 'node:assert/strict';

import { defineConfig, type FlexiCmsConfig, type FlexiCmsPlugin } from '@flexicms/core/flexi';
import { getRegisteredGlobalBlocks } from '@flexicms/core/flexi/blocks-registry';

const baseEndpoint = { path: '/existing', method: 'get' as const, handler: () => new Response('existing') };
const baseHooks = { afterError: [] };

function makeConfig(): FlexiCmsConfig {
	return {
		name: 'plugins-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [{ slug: 'pages', label: 'Pages', fields: [] }],
		blocks: [{ slug: 'baseBlock', fields: [] }],
		hooks: baseHooks,
		endpoints: [baseEndpoint],
	};
}

function test(name: string, run: () => void): void {
	try {
		run();
		console.log(`  PASS ${name}`);
	} catch (error) {
		console.error(`  FAIL ${name}`);
		throw error;
	}
}

console.log('\n[plugins] defineConfig pipeline');

test('sin plugins preserva la configuración y no expone la propiedad plugins', () => {
	const input = makeConfig();
	const effective = defineConfig(input);
	assert.deepEqual(effective, input);
	assert.equal(effective, input);
	assert.equal('plugins' in effective, false);
	assert.equal(effective.collections, input.collections);
});

test('plugins vacío se consume sin alterar la configuración', () => {
	const input = { ...makeConfig(), plugins: [] };
	const effective = defineConfig(input);
	assert.deepEqual(effective, makeConfig());
	assert.equal('plugins' in effective, false);
});

test('ejecuta plugins en orden y acumula el resultado anterior', () => {
	const observed: string[] = [];
	const first: FlexiCmsPlugin = (config) => {
		assert.equal('plugins' in config, false);
		observed.push('first');
		return {
			...config,
			name: `${config.name}-first`,
			endpoints: [...(config.endpoints ?? []), { path: '/first', method: 'get', handler: () => new Response('first') }],
		};
	};
	const second: FlexiCmsPlugin = (config) => {
		observed.push(`second:${config.name}`);
		return {
			...config,
			name: `${config.name}-second`,
			endpoints: [...(config.endpoints ?? []), { path: '/second', method: 'get', handler: () => new Response('second') }],
		};
	};

	const input = { ...makeConfig(), plugins: [first, second] };
	const effective = defineConfig(input);
	assert.deepEqual(observed, ['first', 'second:plugins-test-first']);
	assert.equal(effective.name, 'plugins-test-first-second');
	assert.deepEqual(effective.endpoints?.map(({ path }) => path), ['/existing', '/first', '/second']);
	assert.equal('plugins' in effective, false);
});

test('factory deshabilitada puede ser un no-op exacto', () => {
	const factory = (options: { enabled: boolean }): FlexiCmsPlugin => (config) =>
		options.enabled ? { ...config, name: `${config.name}-enabled` } : config;
	const input = { ...makeConfig(), plugins: [factory({ enabled: false })] };
	const effective = defineConfig(input);
	assert.equal(effective.name, 'plugins-test');
	assert.equal(effective.collections, input.collections);
	assert.equal('plugins' in effective, false);
});

test('plugin que lanza propaga el error y no registra bloques de config parcial', () => {
	const initialBlocks = [{ slug: 'registeredBeforeFailure', fields: [] }];
	defineConfig({ ...makeConfig(), blocks: initialBlocks });
	const beforeFailure = getRegisteredGlobalBlocks();
	const plugin: FlexiCmsPlugin = (config) => ({
		...config,
		blocks: [...(config.blocks ?? []), { slug: 'partialBlock', fields: [] }],
	});
	const throwingPlugin: FlexiCmsPlugin = () => {
		throw new Error('plugin failed');
	};
	assert.throws(() => defineConfig({ ...makeConfig(), plugins: [plugin, throwingPlugin] }), /plugin failed/);
	assert.equal(getRegisteredGlobalBlocks(), beforeFailure);
});

test('registra bloques añadidos por la configuración ya transformada', () => {
	const addBlock: FlexiCmsPlugin = (config) => ({
		...config,
		blocks: [...(config.blocks ?? []), { slug: 'pluginBlock', fields: [] }],
	});
	const effective = defineConfig({ ...makeConfig(), plugins: [addBlock] });
	assert.deepEqual(effective.blocks?.map(({ slug }) => slug), ['baseBlock', 'pluginBlock']);
	assert.deepEqual(getRegisteredGlobalBlocks().map(({ slug }) => slug), ['baseBlock', 'pluginBlock']);
});

test('las transformaciones de ejemplo copian arrays y preservan estructuras no modificadas', () => {
	const input = makeConfig();
	const appendEndpoint: FlexiCmsPlugin = (config) => ({
		...config,
		endpoints: [...(config.endpoints ?? []), { path: '/added', method: 'get', handler: () => new Response() }],
	});
	const effective = defineConfig({ ...input, plugins: [appendEndpoint] });
	assert.deepEqual(input.endpoints?.map(({ path }) => path), ['/existing']);
	assert.equal(effective.collections, input.collections);
	assert.equal(effective.hooks, input.hooks);
	assert.equal(effective.endpoints?.[0], baseEndpoint);
});

console.log('Plugins core: todos los tests pasaron.');
