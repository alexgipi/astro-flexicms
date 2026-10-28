import flexicmsConfig from '../flexicms.config';
import { generateImportMapContent } from '@flexicms/core/import-map/generate';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
let content: string;
try {
	content = generateImportMapContent(flexicmsConfig as any);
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