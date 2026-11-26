import type { DatabaseAdapter } from './types';
import { adapterCapabilities } from './capabilities';

export interface Migration {
	name: string;
	up: (db: DatabaseAdapter) => Promise<void>;
}

export interface MigrationOptions {
	adapter: DatabaseAdapter;
	migrations: Migration[];
	migrationDir?: string;
}

const MIGRATIONS_TABLE = '_flexicms_migrations';

export async function runMigrations(options: MigrationOptions): Promise<string[]> {
	const { adapter, migrations } = options;

	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) {
		await adapter.createTable(MIGRATIONS_TABLE, [{ name: 'name', type: 'text' }]);
	} else {
		await adapter.ensureColumns(MIGRATIONS_TABLE, [{ name: 'name', type: 'text' }]);
	}
	await adapter.migrateTimestamps?.(MIGRATIONS_TABLE);

	const applied = new Set(await listApplied(adapter));
	const ran: string[] = [];

	for (const migration of migrations) {
		if (applied.has(migration.name)) continue;
		// adapter-interface R1.2: capacidad resuelta una sola vez por instancia.
		if (adapterCapabilities(adapter).transactions) {
			await adapter.transaction!(async (tx) => {
				await migration.up(tx);
				await tx.create(MIGRATIONS_TABLE, { name: migration.name });
			});
		} else {
			await migration.up(adapter);
			await adapter.create(MIGRATIONS_TABLE, { name: migration.name });
		}
		ran.push(migration.name);
	}

	return ran;
}

export async function listApplied(adapter: DatabaseAdapter): Promise<string[]> {
	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) return [];
	const rows = await adapter.list(MIGRATIONS_TABLE, {
		sort: [{ field: 'createdAt', direction: 'asc' }],
	});
	return rows.map((r) => String(r.name ?? r.id)).filter((r) => r.length > 0 && r !== '');
}