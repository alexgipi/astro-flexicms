import { Pool } from 'pg';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import type { CollectionField } from '@flexicms/core/flexi';
import { flattenContainerFields } from '@flexicms/core/layout';
import { legacyTextArray } from './migrate-hasmany-arrays-utils';

const URI = process.env.DATABASE_URL ?? 'postgres://postgres:Play69!!@127.0.0.1:5432/flexicms';

const hasManyTarget = (field: CollectionField): string | null => {
	if (!field.hasMany) return null;
	switch (field.type) {
		case 'select':
			return 'TEXT[]';
		case 'relationship':
			return Array.isArray(field.relationTo) ? null : 'TEXT[]';
		case 'upload':
			return Array.isArray(field.relationTo) ? null : 'TEXT[]';
		case 'number':
			return 'DOUBLE PRECISION[]';
		default:
			return null;
	}
};

/** jsonb -> equivalente JS para una columna array (mismo criterio que el USING CASE). */
const jsonbToArray = (value: unknown): string[] | number[] | null => {
	if (value === null || value === undefined) return null;
	if (Array.isArray(value)) return value.map((v) => String(v));
	if (typeof value === 'object' && value !== null) return Object.keys(value as Record<string, unknown>);
	return null;
};

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

async function main(): Promise<void> {
	const cfgPath = path.join(process.cwd(), 'flexicms.config.ts');
	const mod = await import(pathToFileURL(cfgPath).href);
	const flexicmsConfig = mod.default ?? mod;
	const pool = new Pool({ connectionString: URI });

	const plans: {
		table: string;
		column: string;
		target: string;
		tmp: string;
		allowLegacyText: boolean;
	}[] = [];
	for (const collection of flexicmsConfig.collections) {
		for (const field of flattenContainerFields(collection.fields)) {
			const target = hasManyTarget(field);
			if (target) {
				plans.push({
					table: collection.slug,
					column: field.name,
					target,
					tmp: `${field.name}__array_tmp`,
					allowLegacyText: field.type === 'upload' || field.type === 'relationship',
				});
			}
		}
	}
	for (const global of flexicmsConfig.globals ?? []) {
		for (const field of flattenContainerFields(global.fields)) {
			const target = hasManyTarget(field);
			if (target) {
				plans.push({
					table: global.slug,
					column: field.name,
					target,
					tmp: `${field.name}__array_tmp`,
					allowLegacyText: field.type === 'upload' || field.type === 'relationship',
				});
			}
		}
	}

	if (plans.length === 0) {
		console.log('No hay campos hasMany que migrar.');
		await pool.end();
		return;
	}

	for (const plan of plans) {
		const table = ident(plan.table);
		const column = ident(plan.column);
		const tmp = ident(plan.tmp);
		const cols = await pool.query(
			'SELECT udt_name FROM information_schema.columns WHERE table_name = $1 AND column_name = $2',
			[plan.table, plan.column],
		);
		if (cols.rows.length === 0) {
			console.log(`  ${plan.table}.${plan.column}: columna no existe, se creará como ${plan.target} en el push`);
			continue;
		}
		const current = cols.rows[0].udt_name;
		const targetType =
			plan.target === 'TEXT[]'
				? '_text'
				: plan.target === 'DOUBLE PRECISION[]'
					? '_float8'
					: 'jsonb';
		if (current === targetType) {
			console.log(`  ${plan.table}.${plan.column}: ya es ${current}, sin cambios`);
			continue;
		}
		if (
			current !== 'jsonb' &&
			current !== 'float8' &&
			!(plan.target === 'TEXT[]' && current === 'text' && plan.allowLegacyText)
		) {
			console.log(`  ${plan.table}.${plan.column}: tipo inesperado ${current}, se omite`);
			continue;
		}

		const rows = await pool.query(`SELECT id, ${column} FROM ${table}`);
		await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${tmp} ${plan.target}`);

		for (const row of rows.rows) {
			const value =
				current === 'jsonb'
					? jsonbToArray(row[plan.column])
					: current === 'text'
						? legacyTextArray(row[plan.column])
						: row[plan.column] === null || row[plan.column] === undefined
							? null
							: [row[plan.column]];
			await pool.query(`UPDATE ${table} SET ${tmp} = $1 WHERE id = $2`, [value, row.id]);
		}

		await pool.query(`ALTER TABLE ${table} DROP COLUMN ${column}`);
		await pool.query(`ALTER TABLE ${table} RENAME COLUMN ${tmp} TO ${column}`);
		console.log(`  ${plan.table}.${plan.column}: ${current} -> ${plan.target} (${rows.rowCount} filas)`);
	}

	await pool.end();
}

main()
	.then(() => process.exit(0))
	.catch((error) => {
		console.error('Migración fallida:', error);
		process.exit(1);
	});