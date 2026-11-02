import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { SESSIONS_TABLE } from '@flexicms/core/auth/sessions';
import { hasAuth, normalizeAuth } from '@flexicms/core/auth/fields';

const MIGRATIONS_TABLE = '_flexicms_migrations';

async function main(): Promise<void> {
	const cfgPath = path.join(process.cwd(), 'flexicms.config.ts');
	const mod = await import(pathToFileURL(cfgPath).href);
	const flexicmsConfig = mod.default ?? mod;
	const db = flexicmsConfig.db;
	if (typeof db.migrateTimestamps !== 'function') {
		console.log('El adaptador no soporta migrateTimestamps. Nada que hacer.');
		return;
	}

	const tables = new Set<string>();
	for (const collection of flexicmsConfig.collections) tables.add(collection.slug);
	for (const global of flexicmsConfig.globals ?? []) tables.add(global.slug);
	const sessionsUsed = flexicmsConfig.collections.some(
		(c: any) => hasAuth(c) && normalizeAuth(c.auth).useSessions,
	);
	if (sessionsUsed) tables.add(SESSIONS_TABLE);
	tables.add(MIGRATIONS_TABLE);

	for (const table of tables) {
		if (!(await db.tableExists(table))) continue;
		await db.migrateTimestamps(table);
		console.log(`Timestamps migrados (created_at/updated_at -> createdAt/updatedAt) en "${table}"`);
	}
}

main()
	.then(() => process.exit(0))
	.catch((error) => {
		console.error('Migración fallida:', error);
		process.exit(1);
	});