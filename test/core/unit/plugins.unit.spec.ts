import { describe, it, expect } from 'vitest';

import { defineConfig, type DatabaseAdapter, type FlexiCmsConfig, type FlexiCmsPlugin } from '@flexicms/core/flexi';
import { getRegisteredGlobalBlocks } from '@flexicms/core/flexi/blocks-registry';

const baseEndpoint = { path: '/existing', method: 'get' as const, handler: () => new Response('existing') };
const baseHooks = { afterError: [] };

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

function makeConfig(): FlexiCmsConfig {
	return {
		name: 'plugins-test',
		db: conformingDb,
		collections: [{ slug: 'pages', labels: { singular: 'Page', plural: 'Pages' }, fields: [] }],
		blocks: [{ slug: 'baseBlock', fields: [] }],
		hooks: baseHooks,
		endpoints: [baseEndpoint],
	};
}

describe('plugins', () => {
	it('sin plugins preserva la configuración y no expone la propiedad plugins', () => {
		const input = makeConfig();
		const effective = defineConfig(input);
		expect(effective).toEqual(input);
		expect(effective).toBe(input);
		expect('plugins' in effective).toBe(false);
		expect(effective.collections).toBe(input.collections);
	});

	it('plugins vacío se consume sin alterar la configuración', () => {
		const input = { ...makeConfig(), plugins: [] };
		const effective = defineConfig(input);
		expect(effective).toEqual(makeConfig());
		expect('plugins' in effective).toBe(false);
	});

	it('ejecuta plugins en orden y acumula el resultado anterior', () => {
		const observed: string[] = [];
		const first: FlexiCmsPlugin = (config) => {
			expect('plugins' in config).toBe(false);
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
		expect(observed).toEqual(['first', 'second:plugins-test-first']);
		expect(effective.name).toBe('plugins-test-first-second');
		expect(effective.endpoints?.map(({ path }) => path)).toEqual(['/existing', '/first', '/second']);
		expect('plugins' in effective).toBe(false);
	});

	it('factory deshabilitada puede ser un no-op exacto', () => {
		const factory = (options: { enabled: boolean }): FlexiCmsPlugin => (config) =>
			options.enabled ? { ...config, name: `${config.name}-enabled` } : config;
		const input = { ...makeConfig(), plugins: [factory({ enabled: false })] };
		const effective = defineConfig(input);
		expect(effective.name).toBe('plugins-test');
		expect(effective.collections).toBe(input.collections);
		expect('plugins' in effective).toBe(false);
	});

	it('plugin que lanza propaga el error y no registra bloques de config parcial', () => {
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
		expect(() => defineConfig({ ...makeConfig(), plugins: [plugin, throwingPlugin] })).toThrow(/plugin failed/);
		expect(getRegisteredGlobalBlocks()).toBe(beforeFailure);
	});

	it('registra bloques añadidos por la configuración ya transformada', () => {
		const addBlock: FlexiCmsPlugin = (config) => ({
			...config,
			blocks: [...(config.blocks ?? []), { slug: 'pluginBlock', fields: [] }],
		});
		const effective = defineConfig({ ...makeConfig(), plugins: [addBlock] });
		expect(effective.blocks?.map(({ slug }) => slug)).toEqual(['baseBlock', 'pluginBlock']);
		expect(getRegisteredGlobalBlocks().map(({ slug }) => slug)).toEqual(['baseBlock', 'pluginBlock']);
	});

	it('las transformaciones de ejemplo copian arrays y preservan estructuras no modificadas', () => {
		const input = makeConfig();
		const appendEndpoint: FlexiCmsPlugin = (config) => ({
			...config,
			endpoints: [...(config.endpoints ?? []), { path: '/added', method: 'get', handler: () => new Response() }],
		});
		const effective = defineConfig({ ...input, plugins: [appendEndpoint] });
		expect(input.endpoints?.map(({ path }) => path)).toEqual(['/existing']);
		expect(effective.collections).toBe(input.collections);
		expect(effective.hooks).toBe(input.hooks);
		expect(effective.endpoints?.[0]).toBe(baseEndpoint);
	});
});
