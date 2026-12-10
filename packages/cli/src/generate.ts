import { adapterCapabilities } from '@flexicms/db/capabilities';
import {
	dropColumnCandidates,
	typeChangeCandidates,
	type SchemaChange,
	type WantedColumn,
} from '@flexicms/db/schema-diff';
import { collectionSchemaFields, globalSchemaFields } from '@flexicms/core/collections';
import { emptyValue } from '@flexicms/core/casting';
import { wrapLocalizedDefaults } from '@flexicms/core/localization/fields';
import { injectGlobalSlugFields } from '@flexicms/core/slug';
import { versionsTableName } from '@flexicms/core/versions/store';
import type { FlattenedField } from '@flexicms/core/layout';
import type { Collection, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';

/**
 * Diff config ↔ DB y render del archivo de `migrate:create`
 * (spec `specs/database/migrations/` R2.2, F4).
 *
 * - El generador emite una **snapshot** del esquema al generarla: los campos
 *   efectivos se serializan en el archivo (sin funciones — `validate`,
 *   `hooks`, `access`, `defaultValue` no importan al esquema), igual que
 *   Payload escribe el SQL del estado del momento.
 * - Perfil del adapter (adapter-interface R1.2/R1.3): con introspección real
 *   (`listColumns` + `columnTypeOf`, PostgreSQL) el diff es completo
 *   (creaciones, columnas nuevas, drops y cambios de tipo con su declaración
 *   `destructive`); sin ella (MongoDB, documentos flexibles) solo se
 *   detectan las entidades nuevas y el archivo incluye la plantilla de
 *   transformación de documentos.
 * - Colecciones/globals retirados de la config no se detectan: el contrato del
 *   adapter no expone enumeración de tablas. Workflow: escribe a mano el
 *   `dropTable` correspondiente (o déjalo al `migrate:fresh`).
 */

export type SchemaDiffMode = 'ddl' | 'transformation';

export interface EntityDiff {
	scope: 'collection' | 'global';
	slug: string;
	/** Campos efectivos (mismo pipeline que `ensureSchema`). */
	fields: FlattenedField[];
	/** Store de versions si la entidad lo declara (y el adapter lo soporta). */
	versionsTable: string | null;
	/** La tabla/colección no existe aún: `up` la crea completa. */
	created: boolean;
	/** Solo globals nuevos: doc singleton con los defaults al generar. */
	globalDefaults: Record<string, unknown> | null;
	addedColumns: string[];
	droppedColumns: string[];
	typeChanges: Array<Extract<SchemaChange, { kind: 'typeChange' }>>;
}

export interface SchemaDiffResult {
	/** Solo entidades con cambios (creación o diff de columnas). */
	entities: EntityDiff[];
	/** `dropColumn`/`typeChange` detectados — van al export `destructive` (R4.1). */
	destructive: SchemaChange[];
	/** Sin cambios: `--skip-empty` evita crear la migración (R2.2). */
	empty: boolean;
	mode: SchemaDiffMode;
}

/** Columnas de sistema que `up` nunca debe dropear en el diff. */
const SYSTEM_COLUMNS = ['id', 'createdAt', 'updatedAt', 'created_at', 'updated_at'] as const;

function entityDiff(
	scope: 'collection' | 'global',
	entity: Collection | Global,
	adapter: DatabaseAdapter,
	fields: FlattenedField[],
): EntityDiff {
	const caps = adapterCapabilities(adapter);
	const versionsTable = entity.versions !== undefined
		? (caps.versions ? versionsTableName(adapter, entity, scope) : null)
		: null;
	return {
		scope,
		slug: entity.slug,
		fields,
		versionsTable,
		created: false,
		globalDefaults: null,
		addedColumns: [],
		droppedColumns: [],
		typeChanges: [],
	};
}

/**
 * Diff config ↔ DB (R2.2): por cada colección/global de la config, qué
 * `up` tendría que hacer para llevar la DB al estado de la config.
 */
export async function computeSchemaDiff(config: FlexiCmsConfig, adapter: DatabaseAdapter): Promise<SchemaDiffResult> {
	const caps = adapterCapabilities(adapter);
	const mode: SchemaDiffMode = caps.listColumns && caps.columnTypeOf ? 'ddl' : 'transformation';
	const entities: EntityDiff[] = [];
	const destructive: SchemaChange[] = [];

	const diffEntity = async (
		scope: 'collection' | 'global',
		entity: Collection | Global,
		fields: FlattenedField[],
	): Promise<EntityDiff> => {
		const diff = entityDiff(scope, entity, adapter, fields);
		if (!(await adapter.tableExists(entity.slug))) {
			diff.created = true;
			if (scope === 'global') {
				const globalWithSlugLocks = { ...entity, fields: injectGlobalSlugFields(entity as Global) };
				const defaults = Object.fromEntries(fields.map((f) => [f.name, emptyValue(f)]));
				if (fields.some((field) => field.name === '_status')) defaults._status = 'draft';
				// localization/spec R5.3: defaults `localized` bajo el `defaultLocale`.
				diff.globalDefaults = wrapLocalizedDefaults(globalWithSlugLocks, defaults, config);
			}
			return diff;
		}
		if (mode !== 'ddl') return diff;
		// DDL diff (R4.1 al generar): columnas nuevas/dropeadas + cambios de tipo.
		const existing = await adapter.listColumns!(entity.slug);
		const existingNames = existing.map((entry) => entry.column);
		diff.addedColumns = fields.map((f) => f.name).filter((name) => !existingNames.includes(name));
		diff.droppedColumns = dropColumnCandidates(
			entity.slug,
			existingNames,
			[...SYSTEM_COLUMNS, ...fields.map((f) => f.name)],
		).map((c) => c.column);
		diff.typeChanges = typeChangeCandidates(
			entity.slug,
			existing,
			fields.map((f) => ({
				name: f.name,
				columnType: adapter.columnTypeOf!(f),
				localized: (f as FlattenedField & { localized?: boolean }).localized === true,
			} satisfies WantedColumn)),
		);
		return diff;
	};

	for (const collection of config.collections) {
		const diff = await diffEntity('collection', collection, collectionSchemaFields(collection, config));
		entities.push(diff);
		destructive.push(
			...diff.droppedColumns.map((column) => ({ kind: 'dropColumn' as const, table: diff.slug, column })),
			...diff.typeChanges,
		);
	}
	for (const global of config.globals ?? []) {
		const diff = await diffEntity('global', global, globalSchemaFields(global, config));
		entities.push(diff);
		destructive.push(
			...diff.droppedColumns.map((column) => ({ kind: 'dropColumn' as const, table: diff.slug, column })),
			...diff.typeChanges,
		);
	}

	const withChanges = entities.filter(
		(e) => e.created || e.addedColumns.length > 0 || e.droppedColumns.length > 0 || e.typeChanges.length > 0,
	);
	return { entities: withChanges, destructive, empty: withChanges.length === 0, mode };
}

/** Serializa un valor a literal TS (JSON válido): las funciones se omiten. */
function tsLiteral(value: unknown): string {
	return JSON.stringify(value, (_key, member) => (typeof member === 'function' ? undefined : member), 2) ?? 'null';
}

/** Nombre de la constante de campos del archivo generado (`POSTS_FIELDS`). */
function fieldsConstName(slug: string): string {
	const constant = slug.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
	return `${constant}_FIELDS`;
}

function renderUp(diff: SchemaDiffResult): string {
	const lines: string[] = [];
	if (diff.mode === 'transformation') {
		lines.push(
			'\t// Plantilla de transformación (motor sin introspección de columnas, p. ej.',
			"\t// MongoDB — documentos flexibles: el 'diff' de esquema es transformación",
			'\t// de documentos, igual que en la doc de Payload):',
			'\t// for (const doc of await db.list("posts")) {',
			'\t//   await db.update("posts", doc.id, { title: { es: doc.title } }); // p. ej. simple → localized',
			'\t// }',
			'',
		);
	}
	for (const entity of diff.entities) {
		if (entity.created) {
			lines.push(
				entity.scope === 'collection' ? `\t// Colección nueva "${entity.slug}":` : `\t// Global nuevo "${entity.slug}":`,
				`\tawait db.createTable('${entity.slug}', ${fieldsConstName(entity.slug)});`,
				`\tawait db.ensureIndexes('${entity.slug}', ${fieldsConstName(entity.slug)});`,
			);
			if (entity.versionsTable !== null) {
				lines.push(`\tawait db.ensureVersionStore?.('${entity.versionsTable}');`);
			}
			if (entity.scope === 'global' && entity.globalDefaults !== null) {
				lines.push(
					`\tawait db.create('${entity.slug}', { id: '${entity.slug}', ...${JSON.stringify(entity.globalDefaults)} });`,
				);
			}
			lines.push('');
			continue;
		}
		if (entity.droppedColumns.length > 0) {
			lines.push(
				`\t// Columnas retiradas de "${entity.slug}" (destructivo — ver \`destructive\`):`,
				...entity.droppedColumns.map((column) => `\tawait db.dropColumn?.('${entity.slug}', '${column}');`),
			);
		}
		if (entity.typeChanges.length > 0) {
			lines.push(
				`\t// Cambios de tipo incompatibles en "${entity.slug}" (destructivo — ver \`destructive\`):`,
				...entity.typeChanges.map((c) => `\tawait db.dropColumn?.('${entity.slug}', '${c.column}'); // ${c.from} → ${c.to}`),
			);
		}
		if (entity.addedColumns.length > 0 || entity.droppedColumns.length > 0 || entity.typeChanges.length > 0) {
			lines.push(
				`\t// Columnas nuevas en "${entity.slug}" (${entity.addedColumns.join(', ') || '—'}): \`ensureColumns\` recrea las que falten con el tipo de la config.`,
				`\tawait db.ensureColumns('${entity.slug}', ${fieldsConstName(entity.slug)});`,
				'',
			);
		}
	}
	return lines.join('\n');
}

function renderDown(diff: SchemaDiffResult): string {
	const lines = [
		'\t// La reversión no se genera automáticamente (los datos dropeados no se',
		'\t// recuperan y los defaults de globals son del momento de creación):',
		'\t// documenta la reversión a medida de tu aplicación.',
	];
	for (const entity of diff.entities) {
		if (entity.created) {
			lines.push(`\tawait db.dropTable?.('${entity.slug}');`);
		}
	}
	return lines.join('\n');
}

/** Render del archivo de migración completo (R2.2): snapshot al generar. */
export function renderMigrationFile(diff: SchemaDiffResult): string {
	const sections: string[] = [
		"import type { CollectionField } from '@flexicms/core/flexi/types';",
		"import type { MigrateDownArgs, MigrateUpArgs } from '@flexicms/db';",
	];
	if (diff.destructive.length > 0) {
		sections.push("import type { SchemaChange } from '@flexicms/db/schema-diff';");
	}
	sections.push(
		'',
		'/**',
		' * Migración generada por `flexicms migrate:create` (spec migrations R2.2).',
		' * Snapshot del esquema al generarla — revísala y ajústala antes de aplicar:',
		' * los campos se serializan sin funciones (validate/hooks/access/defaultValue',
		' * no importan al esquema).',
		' */',
	);
	for (const entity of diff.entities) {
		sections.push(
			'',
			`const ${fieldsConstName(entity.slug)} = ${tsLiteral(entity.fields)} as unknown as CollectionField[];`,
		);
	}
	if (diff.destructive.length > 0) {
		sections.push(
			'',
			'/** R4.1 — el runner re-verifica estos cambios contra la DB al aplicar y exige confirmación. */',
			`export const destructive: readonly SchemaChange[] = ${tsLiteral(diff.destructive)};`,
		);
	}
	sections.push(
		'',
		'export async function up({ db }: MigrateUpArgs): Promise<void> {',
		renderUp(diff),
		'}',
		'',
		'export async function down({ db }: MigrateDownArgs): Promise<void> {',
		renderDown(diff),
		'}',
		'',
	);
	return sections.join('\n');
}

/** Líneas de resumen que el CLI imprime al crear la migración. */
export function summarizeSchemaDiff(diff: SchemaDiffResult): string[] {
	if (diff.empty) return ['No schema changes detected.'];
	const lines: string[] = [];
	for (const entity of diff.entities) {
		if (entity.created) {
			lines.push(`  + ${entity.scope === 'collection' ? 'colección' : 'global'} nueva: ${entity.slug}`);
			continue;
		}
		if (entity.addedColumns.length > 0) {
			lines.push(`  + columnas nuevas en ${entity.slug}: ${entity.addedColumns.join(', ')}`);
		}
		if (entity.droppedColumns.length > 0) {
			lines.push(`  - columnas retiradas en ${entity.slug}: ${entity.droppedColumns.join(', ')}`);
		}
		if (entity.typeChanges.length > 0) {
			lines.push(
				`  ~ cambios de tipo en ${entity.slug}: ${entity.typeChanges.map((c) => `${c.column} (${c.from} → ${c.to})`).join(', ')}`,
			);
		}
	}
	return lines;
}
