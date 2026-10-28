import { discoverComponents } from './discover';
import { aliasFor, normalizeRef } from './normalize';
import type { FlexiCmsConfig } from '../flexi/types';

export interface GenerateOptions {
	projectRoot: string;
}

export function generateImportMapContent(config: FlexiCmsConfig): string {
	const discovered = discoverComponents(config);

	const imports: string[] = [];
	const entries: string[] = [];

	discovered.forEach((d, i) => {
		const ref = normalizeRef(d.raw);
		const alias = aliasFor(ref, i);
		const importPath = d.modulePath.startsWith('/') ? `.${d.modulePath}` : d.modulePath;
		if (d.exportName === 'default') {
			imports.push(`import ${alias} from '${importPath}';`);
		} else {
			imports.push(`import { ${d.exportName} as ${alias} } from '${importPath}';`);
		}
		entries.push(`\t'${d.normalizedKey}': ${alias},`);
	});

	const body = [
		...imports,
		'',
		'export const importMap = {',
		...entries,
		'};',
		'',
	].join('\n');

	return body;
}