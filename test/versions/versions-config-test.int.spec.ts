import { describe, expect, it } from 'vitest';

import { ensureSchema } from '@flexicms/core/collections';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { Collection, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import { injectDraftStatusField } from '@flexicms/core/versions/status';
import type { DatabaseAdapter } from '@flexicms/db';
import { mongoAdapter } from '@flexicms/db/mongo';
import { postgresAdapter } from '@flexicms/db/postgres';

import { consumerPages, versionsBase } from './fixtures/versions-config';

// Migrado de scripts/tests/versions-config-test.ts. La config del consumidor que
// el script tomaba de la antigua raíz vive ahora en `fixtures/versions-config.ts`.
describe('versions: normalización de config', () => {
	it('acepta true y aplica defaults distintos para colección y global', () => {
		const collection: Collection = { ...versionsBase.collections[0], versions: true };
		const global: Global = { ...versionsBase.globals![0], versions: true } as Global;

		expect(normalizeVersionsConfig(collection, 'collection')).toEqual({
			enabled: true,
			retentionLimit: 100,
			drafts: {
				enabled: false,
				validate: false,
				schedulePublish: false,
				autosave: { enabled: false, interval: 800, showSaveDraftButton: false },
			},
		});
		expect(normalizeVersionsConfig(global, 'global').retentionLimit).toBeUndefined();
	});

	it('activa Versions, Drafts y Autosave en la config del consumidor', () => {
		const normalized = normalizeVersionsConfig(consumerPages, 'collection');
		expect(normalized.enabled).toBe(true);
		expect(normalized.drafts.enabled).toBe(true);
		expect(normalized.drafts.autosave.enabled).toBe(true);
		expect(normalized.drafts.autosave.interval).toBe(800);
	});

	it('aplica defaults y opciones explícitas de drafts y autosave', () => {
		const collection: Collection = {
			...versionsBase.collections[0],
			versions: { maxPerDoc: 0, drafts: { autosave: { interval: 1200, showSaveDraftButton: true } } },
		};
		const normalized = normalizeVersionsConfig(collection, 'collection');
		expect(normalized.retentionLimit).toBe(0);
		expect(normalized.drafts.enabled).toBe(true);
		expect(normalized.drafts.validate).toBe(false);
		expect(normalized.drafts.autosave.enabled).toBe(true);
		expect(normalized.drafts.autosave.interval).toBe(1200);
		expect(normalized.drafts.autosave.showSaveDraftButton).toBe(true);
	});

	it('rechaza opciones inválidas y localizeStatus sin i18n', () => {
		const invalid: FlexiCmsConfig = {
			...versionsBase,
			collections: [
				{
					...versionsBase.collections[0],
					versions: { maxPerDoc: -1, drafts: { autosave: { interval: 0 } } },
				},
			],
		};
		const errors = validateConfig(invalid);
		expect(errors.some((error) => error.includes('maxPerDoc'))).toBe(true);
		// localizeStatus retirado en F4 (localization spec): ya no es opción válida.
		expect(errors.some((error) => error.includes('interval'))).toBe(true);
	});
});

describe('versions: campo _status inyectado', () => {
	it('inyecta y fusiona el campo select _status de drafts', () => {
		const configured: Collection = {
			...versionsBase.collections[0],
			fields: [
				{
					name: '_status',
					type: 'select',
					label: 'Publication',
					options: [],
					admin: { description: 'Document state' },
				},
			],
			versions: { drafts: true },
		};
		const effective = injectDraftStatusField(configured, 'collection');
		const status = effective.fields.find((field) => 'name' in field && field.name === '_status') as
			| {
				type?: string;
				defaultValue?: unknown;
				options?: unknown;
				admin?: {
					description?: string;
					position?: string;
					components?: { Field?: string | false };
				};
			}
			| undefined;

		expect(status?.type).toBe('select');
		expect(status?.defaultValue).toBe('draft');
		expect(status?.options).toEqual([
			{ label: 'Draft', value: 'draft' },
			{ label: 'Published', value: 'published' },
		]);
		expect(status?.admin?.description).toBe('Document state');
		expect(status?.admin?.position).toBeUndefined();
		expect(status?.admin?.components?.Field).toBe(false);
	});

	it('oculta el _status inyectado como campo del formulario (Field: false, sin sidebar)', () => {
		const collection: Collection = { ...versionsBase.collections[0], versions: { drafts: true } };
		const effective = injectDraftStatusField(collection, 'collection');
		const status = effective.fields.find((field) => 'name' in field && field.name === '_status') as
			| { admin?: { position?: string; components?: { Field?: string | false } } }
			| undefined;

		expect(status?.admin?.position).toBeUndefined();
		expect(status?.admin?.components?.Field).toBe(false);
	});

	it('rechaza un _status declarado que no sea un select', () => {
		const errors = validateConfig({
			...versionsBase,
			collections: [{ ...versionsBase.collections[0], fields: [{ name: '_status', type: 'text' }] }],
		});
		expect(errors.some((error) => error.includes('_status'))).toBe(true);
	});
});

describe('versions: nombres de store por adapter', () => {
	it('resuelve los nombres de store de Mongo y el versionsSuffix de PostgreSQL', () => {
		const mongo = mongoAdapter({ url: 'mongodb://127.0.0.1:27017', dbName: 'versions-config-test' });
		expect(mongo.getVersionsTableName?.('articles', 'collection')).toBe('_articles_versions');
		expect(mongo.getVersionsTableName?.('settings', 'global')).toBe('_global_settings_versions');

		const postgres = postgresAdapter({ pool: {}, versionsSuffix: '_history', transactionOptions: false });
		expect(postgres.getVersionsTableName?.('articles', 'collection')).toBe('_articles_history');
		expect(postgres.getVersionsTableName?.('settings', 'global')).toBe('_global_settings_history');
	});

	it('ensureSchema crea stores separados para colecciones y globals', async () => {
		const ensured: string[] = [];
		const adapter = {
			tableExists: async () => false,
			createTable: async () => undefined,
			ensureColumns: async () => undefined,
			ensureIndexes: async () => undefined,
			create: async (_name: string, data: Record<string, unknown>) => data,
			getVersionsTableName: (slug: string, scope: 'collection' | 'global') =>
				`_${scope === 'global' ? 'global_' : ''}${slug}_versions`,
			ensureVersionStore: async (name: string) => {
				ensured.push(name);
			},
		} as unknown as DatabaseAdapter;
		const config: FlexiCmsConfig = {
			...versionsBase,
			db: adapter,
			collections: [{ ...versionsBase.collections[0], versions: true }],
			globals: [{ ...versionsBase.globals![0], versions: true } as Global],
		};

		await ensureSchema(config);
		expect(ensured).toEqual(['_articles_versions', '_global_settings_versions']);
	});
});
