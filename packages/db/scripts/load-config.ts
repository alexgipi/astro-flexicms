import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

/** Load the project's FlexiCMS config from `cwd` (TS or JS) with the bundled tsx loader. */
export async function loadProjectConfig(cwd = process.cwd()): Promise<any> {
	const tsPath = path.join(cwd, 'flexicms.config.ts');
	const jsPath = path.join(cwd, 'flexicms.config.js');
	const cfgPath = existsSync(tsPath) ? tsPath : existsSync(jsPath) ? jsPath : null;
	if (!cfgPath) {
		throw new Error(`No se encontró flexicms.config.ts|js en "${cwd}"`);
	}
	const mod = (await tsImport(pathToFileURL(cfgPath).href, {
		parentURL: import.meta.url,
	})) as { default?: unknown };
	let config: any = mod.default ?? mod;
	if (config && typeof config === 'object' && 'default' in config && config.db === undefined) {
		config = config.default;
	}
	return config;
}
