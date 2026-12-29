import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { describe, expect, it } from 'vitest';
import { watchFlexicmsConfig } from '../../packages/astro/src/dev-config-reload';
import { getFlexicmsConfig, setFlexicmsConfig } from '../../packages/core/src/collections';
import { getFlexicms } from '../../packages/core/src/local-api';
import type { FlexiCmsConfig } from '../../packages/core/src/flexi/types';

describe('FlexiCMS config hot reload', () => {
	it('recreates the Local API singleton when the shared config changes', () => {
		const previousConfig = getFlexicmsConfig();
		const initialConfig = {
			collections: [{ slug: 'variants', hooks: { beforeChange: [() => ({ hola: true })] } }],
			db: {},
		} as unknown as FlexiCmsConfig;
		const updatedConfig = {
			collections: [{ slug: 'variants', hooks: { beforeChange: [() => ({ holae: true })] } }],
			db: {},
		} as unknown as FlexiCmsConfig;

		try {
			const initialInstance = getFlexicms({ config: initialConfig });
			setFlexicmsConfig(updatedConfig);

			const updatedInstance = getFlexicms();
			expect(updatedInstance).not.toBe(initialInstance);
			expect(updatedInstance.config).toBe(updatedConfig);
			expect(updatedInstance.config.collections[0].hooks?.beforeChange?.[0]({} as any)).toEqual({ holae: true });
		} finally {
			getFlexicms({ config: previousConfig });
		}
	});

	it('updates the SSR FlexiCMS runtime when an imported collection file changes', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'flexicms-config-hot-reload-'));
		const collectionPath = path.join(root, 'variants.ts');
		const configPath = path.join(root, 'flexicms.config.ts');
		const collectionsPath = path.join(root, 'collections-runtime.ts');
		const localApiPath = path.join(root, 'local-api-runtime.ts');
		const runtimeConfigPath = fileURLToPath(new URL('../../packages/astro/src/runtime-config.ts', import.meta.url));
		const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
		let server: Awaited<ReturnType<typeof createServer>> | undefined;

		try {
			await writeFile(collectionPath, `export default { slug: 'variants', hooks: { beforeChange: [() => ({ hola: true })] } };\n`);
			await writeFile(configPath, `import variants from './variants.ts'; export default { collections: [variants] };\n`);
			await writeFile(collectionsPath, `const key = Symbol.for('@flexicms/core/active-config'); export function setFlexicmsConfig(config) { globalThis[key] = config; } export function getFlexicmsConfig() { return globalThis[key]; }\n`);
			await writeFile(localApiPath, `let current; export function getFlexicms({ config }) { current = config; globalThis[Symbol.for('@flexicms/core/active-config')] = config; return { config }; } export function getAppliedConfig() { return current; }\n`);

			server = await createServer({
				configFile: false,
				root,
				logLevel: 'silent',
				resolve: {
					alias: [
						{ find: '@flexicms/config', replacement: configPath },
						{ find: '@flexicms/core/collections', replacement: collectionsPath },
						{ find: '@flexicms/core/local-api', replacement: localApiPath },
					],
				},
				server: { middlewareMode: true, fs: { allow: [root, repositoryRoot] } },
				appType: 'custom',
			});

			const loadedConfigs: any[] = [];
			let resolveInitial!: () => void;
			let resolveReload!: () => void;
			const initialLoad = new Promise<void>((resolve) => { resolveInitial = resolve; });
			const reloaded = new Promise<void>((resolve) => { resolveReload = resolve; });
			const waitFor = async (promise: Promise<void>) => {
				let timeout: NodeJS.Timeout | undefined;
				try {
					await Promise.race([
						promise,
						new Promise<never>((_, reject) => {
							timeout = setTimeout(() => reject(new Error('No se recargó la configuración')), 5000);
						}),
					]);
				} finally {
					if (timeout) clearTimeout(timeout);
				}
			};

			watchFlexicmsConfig(server, configPath, async (config) => {
				loadedConfigs.push(config);
				const runtimeConfig = await server!.ssrLoadModule(runtimeConfigPath) as {
					applyFlexicmsConfig: (nextConfig: unknown) => void;
				};
				runtimeConfig.applyFlexicmsConfig(config);
				if (loadedConfigs.length === 1) resolveInitial();
				if (loadedConfigs.length === 2) resolveReload();
			});

			await waitFor(initialLoad);
			expect(
				server.environments.ssr.moduleGraph.getModulesByFile(collectionPath.replace(/\\/g, '/'))?.size ?? 0,
			).toBeGreaterThan(0);
			const localApi = await server.ssrLoadModule(localApiPath) as {
				getAppliedConfig: () => any;
			};
			expect(localApi.getAppliedConfig().collections[0].hooks.beforeChange[0]()).toEqual({ hola: true });
			const secondRuntimeCopy = await server.ssrLoadModule(`${runtimeConfigPath}?consumer-copy`) as {
				getRuntimeFlexicmsConfig: () => any;
			};
			expect(secondRuntimeCopy.getRuntimeFlexicmsConfig().collections[0].hooks.beforeChange[0]()).toEqual({ hola: true });

			await writeFile(collectionPath, `export default { slug: 'variants', hooks: { beforeChange: [() => ({ holae: true })] } };\n`);
			await waitFor(reloaded);

			expect(loadedConfigs).toHaveLength(2);
			expect(localApi.getAppliedConfig().collections[0].hooks.beforeChange[0]()).toEqual({ holae: true });
			expect(secondRuntimeCopy.getRuntimeFlexicmsConfig().collections[0].hooks.beforeChange[0]()).toEqual({ holae: true });
		} finally {
			await server?.close();
			await rm(root, { recursive: true, force: true });
		}
	});
});
