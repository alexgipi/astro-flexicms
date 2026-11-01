import { generateImportMapContent } from '../src/import-map/generate';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const cfgPath = path.join(root, 'flexicms.config.ts');

let config: any;
try {
	const mod = await import(pathToFileURL(cfgPath).href);
	config = mod.default ?? mod;
} catch (e) {
	console.error('\x1b[31m[flexicms] no se pudo cargar flexicms.config.ts: ' + (e as Error).message + '\x1b[0m');
	process.exit(1);
}

let content: string;
try {
	content = generateImportMapContent(config as any);
} catch (e) {
	const msg = (e as Error).message;
	console.error('\x1b[31m[flexicms] ' + msg.split('\n')[0] + '\x1b[0m');
	if (msg.includes('\n')) {
		console.error('\x1b[33m' + msg.split('\n').slice(1).join('\n') + '\x1b[0m');
	}
	process.exit(1);
}

const out = path.join(root, 'importMap.js');
const prev = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
if (prev !== content) {
	fs.writeFileSync(out, content);
	console.log('[flexicms] importMap.js updated');
} else {
	console.log('[flexicms] importMap.js unchanged');
}
