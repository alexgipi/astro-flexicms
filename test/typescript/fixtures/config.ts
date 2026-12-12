import { defineConfig } from '@flexicms/core/flexi';
import { defineTask, defineWorkflow } from '@flexicms/core/jobs/define';
import type { DatabaseAdapter, FlexiCmsConfig } from '@flexicms/core/flexi';

/** Adapter conforme mínimo: la generación es pura, nunca conecta a BD. */
const noop = async (): Promise<void> => undefined;
export const fixtureDb = {
	tableExists: noop,
	createTable: noop,
	ensureColumns: noop,
	ensureIndexes: noop,
	list: noop,
	get: noop,
	count: noop,
	create: noop,
	update: noop,
	delete: noop,
} as unknown as DatabaseAdapter;

export const sendEmailTask = defineTask({
	slug: 'send-email',
	interfaceName: 'SendEmailTask',
	inputSchema: [{ name: 'to', type: 'email', required: true }],
	outputSchema: [{ name: 'sent', type: 'checkbox', required: true }],
	handler: async () => ({ output: { sent: true } }),
});

export const nightlyWorkflow = defineWorkflow({
	slug: 'nightly',
	inputSchema: [{ name: 'date', type: 'date', required: true }],
	handler: async () => {},
});

/** Config base de los tests de generación (colecciones, globals, auth, drafts, jobs). */
export const fixtureConfig: FlexiCmsConfig = defineConfig({
	name: 'typescript-fixture',
	db: fixtureDb,
	secret: 'fixture-secret',
	localization: { locales: ['en', 'es'], defaultLocale: 'en' },
	collections: [
		{ slug: 'users', auth: true, fields: [{ name: 'name', type: 'text', required: true }] },
		{
			slug: 'posts',
			versions: { drafts: true },
			fields: [
				{ name: 'title', type: 'text', required: true, localized: true },
				{ name: 'author', type: 'relationship', relationTo: 'users' },
				{
					name: 'tags',
					type: 'select',
					options: [
						{ label: 'Alpha', value: 'alpha' },
						{ label: 'Beta', value: 'beta' },
					],
					hasMany: true,
				},
				{ name: 'coords', type: 'point' },
				{ name: 'meta', type: 'group', interfaceName: 'SharedMeta', fields: [{ name: 'seo', type: 'text' }] },
				{ name: 'items', type: 'array', fields: [{ name: 'qty', type: 'number' }] },
				{ name: 'blocks', type: 'blocks', blocks: [{ slug: 'copy', fields: [{ name: 'body', type: 'text' }] }] },
				{ type: 'row', fields: [{ name: 'rowField', type: 'number' }] },
				{
					type: 'tabs',
					tabs: [{ name: 'side', interfaceName: 'SideTab', fields: [{ name: 'note', type: 'textarea' }] }],
				},
				{ name: 'payload', type: 'json' },
			],
		},
	],
	globals: [{ slug: 'settings', label: 'Settings', fields: [{ name: 'theme', type: 'text' }] }],
	jobs: { tasks: [sendEmailTask], workflows: [nightlyWorkflow] },
});
