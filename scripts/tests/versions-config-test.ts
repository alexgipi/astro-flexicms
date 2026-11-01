import assert from 'node:assert/strict';
import config from '../../flexicms.config';
import type { DatabaseAdapter } from '@flexicms/db';
import { ensureSchema } from '@flexicms/core/collections';
import { mongoAdapter } from '@flexicms/db/mongo';
import { postgresAdapter } from '@flexicms/db/postgres';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import { injectDraftStatusField } from '@flexicms/core/versions/status';

const base = {
	name: 'Versions test',
	collections: [{ slug: 'articles', label: 'Articles', fields: [] }],
	globals: [{ slug: 'settings', label: 'Settings', fields: [] }],
	db: {} as DatabaseAdapter,
} satisfies FlexiCmsConfig;

const checks: string[] = [];
const check = async (name: string, fn: () => void | Promise<void>) => {
	await fn();
	checks.push(name);
};

await check('Versions acepta true y defaults distintos de colección/global', () => {
	const collection = { ...base.collections[0], versions: true as const };
	const global = { ...base.globals![0], versions: true as const };
	assert.deepEqual(normalizeVersionsConfig(collection, 'collection'), {
		enabled: true,
		retentionLimit: 100,
		drafts: { enabled: false, validate: false, localizeStatus: false, schedulePublish: false,
			autosave: { enabled: false, interval: 800, showSaveDraftButton: false } },
	});
	assert.equal(normalizeVersionsConfig(global, 'global').retentionLimit, undefined);
});

await check('Pages activa Versions, Drafts y Autosave en la config del proyecto', () => {
	const pages = config.collections.find((collection) => collection.slug === 'pages');
	assert.ok(pages);
	const normalized = normalizeVersionsConfig(pages, 'collection');
	assert.equal(normalized.enabled, true);
	assert.equal(normalized.drafts.enabled, true);
	assert.equal(normalized.drafts.autosave.enabled, true);
	assert.equal(normalized.drafts.autosave.interval, 800);
});

await check('Drafts y autosave aplican defaults y opciones explícitas', () => {
	const collection = {
		...base.collections[0],
		versions: { maxPerDoc: 0, drafts: { autosave: { interval: 1200, showSaveDraftButton: true } } },
	};
	const normalized = normalizeVersionsConfig(collection, 'collection');
	assert.equal(normalized.retentionLimit, 0);
	assert.equal(normalized.drafts.enabled, true);
	assert.equal(normalized.drafts.validate, false);
	assert.equal(normalized.drafts.autosave.enabled, true);
	assert.equal(normalized.drafts.autosave.interval, 1200);
	assert.equal(normalized.drafts.autosave.showSaveDraftButton, true);
});

await check('validateConfig rechaza opciones inválidas y localizeStatus sin i18n', () => {
	const invalid = {
		...base,
		collections: [{ ...base.collections[0], versions: { maxPerDoc: -1, drafts: { localizeStatus: true, autosave: { interval: 0 } } } }],
	};
	const errors = validateConfig(invalid);
	assert(errors.some((error) => error.includes('maxPerDoc')));
	assert(errors.some((error) => error.includes('localizeStatus')));
	assert(errors.some((error) => error.includes('interval')));
});

await check('Drafts inyecta y fusiona el campo select _status', () => {
	const configured = {
		...base.collections[0],
		fields: [{ name: '_status', type: 'select', label: 'Publication', admin: { description: 'Document state' } }],
		versions: { drafts: true },
	} as unknown as FlexiCmsConfig['collections'][number];
	const effective = injectDraftStatusField(configured, 'collection');
	const status = effective.fields.find((field) => 'name' in field && field.name === '_status');
	assert.equal(status?.type, 'select');
	assert.equal((status as { defaultValue?: unknown }).defaultValue, 'draft');
	assert.deepEqual((status as { options?: unknown }).options, [
		{ label: 'Draft', value: 'draft' }, { label: 'Published', value: 'published' },
	]);
	assert.equal((status as { admin?: { description?: string } }).admin?.description, 'Document state');
	assert(validateConfig({ ...base, collections: [{ ...base.collections[0], fields: [{ name: '_status', type: 'text' }] }] })
		.some((error) => error.includes('_status')));
});

await check('adapters resuelven nombres de store y PostgreSQL permite versionsSuffix', () => {
	const mongo = mongoAdapter({ dbName: 'versions-config-test' });
	assert.equal(mongo.getVersionsTableName?.('articles', 'collection'), '_articles_versions');
	assert.equal(mongo.getVersionsTableName?.('settings', 'global'), '_global_settings_versions');
	const postgres = postgresAdapter({ pool: {}, versionsSuffix: '_history', transactionOptions: false });
	assert.equal(postgres.getVersionsTableName?.('articles', 'collection'), '_articles_history');
	assert.equal(postgres.getVersionsTableName?.('settings', 'global'), '_global_settings_history');
});

await check('ensureSchema crea stores separados para colecciones y globals', async () => {
	const ensured: string[] = [];
	const adapter = {
		tableExists: async () => false,
		createTable: async () => undefined,
		ensureColumns: async () => undefined,
		ensureIndexes: async () => undefined,
		create: async (_name: string, data: Record<string, unknown>) => data,
		getVersionsTableName: (slug: string, scope: 'collection' | 'global') =>
			`_${scope === 'global' ? 'global_' : ''}${slug}_versions`,
		ensureVersionStore: async (name: string) => { ensured.push(name); },
	} as unknown as DatabaseAdapter;
	const config = {
		...base,
		db: adapter,
		collections: [{ ...base.collections[0], versions: true as const }],
		globals: [{ ...base.globals![0], versions: true as const }],
	};
	await ensureSchema(config);
	assert.deepEqual(ensured, ['_articles_versions', '_global_settings_versions']);
});

console.log(`versions config: ${checks.length} checks passed`);
