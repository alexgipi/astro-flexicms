import { describe, expect, it } from 'vitest';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MockLanguageModelV4 } from 'ai/test';
import {
	AiToolError,
	createContentTools,
	createFlexiAgent,
	resolveFlexiTools,
	resolveContentToolsOptions,
	type AssistantToolSet,
} from '../src/server/index';

function makeConfig(): FlexiCmsConfig {
	return {
		collections: [
			{
				slug: 'posts',
				admin: { useAsTitle: 'title' },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text' },
					{
						name: 'status',
						type: 'select',
						options: [
							{ label: 'Draft', value: 'draft' },
							{ label: 'Live', value: 'live' },
						],
					},
					{ name: 'internalNote', type: 'text', hidden: true },
					{
						name: 'restricted',
						type: 'text',
						access: { read: () => false },
					},
					{
						name: 'seo',
						type: 'group',
						fields: [
							{ name: 'title', type: 'text' },
							{ name: 'description', type: 'textarea' },
						],
					},
					{
						name: 'relations',
						type: 'relationship',
						relationTo: ['users'],
						hasMany: true,
					},
					{
						name: 'blocks',
						type: 'blocks',
						blocks: [
							{
								slug: 'hero',
								fields: [{ name: 'heading', type: 'text' }],
							},
						],
					},
				],
				versions: { drafts: { autosave: true } },
			},
			{
				slug: 'users',
				auth: true,
				admin: { useAsTitle: 'name' },
				fields: [{ name: 'name', type: 'text' }],
			},
		],
		globals: [
			{
				slug: 'settings',
				label: 'Settings',
				fields: [
					{ name: 'siteName', type: 'text' },
					{ name: 'hiddenGlobal', type: 'text', hidden: true },
				],
				versions: { drafts: true },
			},
			{ slug: 'footer', label: 'Footer', fields: [{ name: 'text', type: 'text' }] },
		],
	} as unknown as FlexiCmsConfig;
}

function makeTrashConfig(): FlexiCmsConfig {
	return {
		collections: [
			{
				slug: 'products',
				trash: true,
				admin: { useAsTitle: 'title' },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text' },
				],
			},
			{
				slug: 'posts',
				admin: { useAsTitle: 'title' },
				fields: [{ name: 'title', type: 'text' }],
			},
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

function makeFlexicms(overrides: Record<string, unknown> = {}) {
	const calls: Array<{ op: string; args: any }> = [];
	const flexicms: any = {
		config: makeConfig(),
		async find(args: any) {
			calls.push({ op: 'find', args });
			return {
				docs: [{ id: 'p1', title: 'Hola' }],
				totalDocs: 1,
				limit: args.limit,
				page: args.page ?? 1,
				totalPages: 1,
				unused: true,
			};
		},
		async findByID(args: any) {
			calls.push({ op: 'findByID', args });
			return { id: args.id, title: 'Hola' };
		},
		async count(args: any) {
			calls.push({ op: 'count', args });
			return { totalDocs: 3 };
		},
		async findDistinct(args: any) {
			calls.push({ op: 'findDistinct', args });
			return { field: args.field, values: ['a', 'b'], totalDocs: 2, limit: 10 };
		},
		async create(args: any) {
			calls.push({ op: 'create', args });
			return { id: 'new-1', ...args.data };
		},
		async update(args: any) {
			calls.push({ op: 'update', args });
			return { id: args.id, ...args.data };
		},
		async delete(args: any) {
			calls.push({ op: 'delete', args });
			return { id: args.id };
		},
		async restore(args: any) {
			calls.push({ op: 'restore', args });
			return { id: args.id, deletedAt: null };
		},
		async findGlobal(args: any) {
			calls.push({ op: 'findGlobal', args });
			return { id: 'g1', slug: args.slug, siteName: 'Site' };
		},
		async updateGlobal(args: any) {
			calls.push({ op: 'updateGlobal', args });
			return { id: 'g1', ...args.data };
		},
		...overrides,
	};
	return { flexicms, calls };
}

async function toolEntry(
	tools: AssistantToolSet,
	name: string,
	flexicms: any,
	user: Record<string, unknown> | null = { id: 'admin-1' },
	req: any = { marker: 'req' },
) {
	const entry = tools[name];
	if (!entry) throw new Error(`missing tool ${name}`);
	expect('resolve' in entry).toBe(true);
	const runtime = { flexicms, req, user, source: 'job' as const };
	const resolved = resolveFlexiTools({ [name]: entry }, runtime)!;
	return {
		definition: entry as any,
		resolved: resolved[name] as any,
		run: (input: unknown) =>
			(resolved[name] as any).execute(input, { toolCallId: 'call-1', messages: [] }),
	};
}

describe('contentTools: configuración y defaults', () => {
	it('resuelve defaults y opciones explícitas', () => {
		const config = makeConfig();
		expect(resolveContentToolsOptions(undefined, config)).toEqual({
			read: true,
			write: false,
			delete: false,
			collections: '*',
			globals: '*',
			flowInstructions: true,
		});
		expect(resolveContentToolsOptions(false, config)).toBeNull();
		expect(
			resolveContentToolsOptions(
				{ read: false, collections: ['posts'], globals: [], delete: false },
				config,
			),
		).toEqual({
			read: false,
			write: false,
			delete: false,
			collections: ['posts'],
			globals: [],
			flowInstructions: true,
		});
		expect(
			resolveContentToolsOptions({ flowInstructions: false }, config),
		).toMatchObject({ flowInstructions: false });
		expect(
			createContentTools({ config, options: { collections: [] } }).content_find,
		).toBeUndefined();
	});

	it('rechaza opciones inválidas, scopes inexistentes y delete sin write', () => {
		const config = makeConfig();
		expect(() => resolveContentToolsOptions({ read: 'yes' as any }, config)).toThrow(
			/\[flexicms:ai\] contentTools/,
		);
		expect(() => resolveContentToolsOptions({ unknown: true } as any, config)).toThrow(
			/desconocida/,
		);
		expect(() => resolveContentToolsOptions({ delete: true }, config)).toThrow(/write/);
		expect(() =>
			resolveContentToolsOptions({ collections: ['missing'] }, config),
		).toThrow(/inexistente/);
		expect(() =>
			resolveContentToolsOptions({ collections: ['posts', 'posts'] }, config),
		).toThrow(/repetido/);
		expect(() =>
			resolveContentToolsOptions({ globals: 'nope' as any }, config),
		).toThrow(/globals/);
		expect(() =>
			resolveContentToolsOptions({ flowInstructions: 'yes' as any }, config),
		).toThrow(/flowInstructions/);
	});

	it('por defecto expone solo las tools de lectura (incluido el preflight)', () => {
		const config = makeConfig();
		const tools = createContentTools({ config });
		expect(Object.keys(tools).sort()).toEqual([
			'content_count',
			'content_describe',
			'content_find',
			'content_findByID',
			'content_findDistinct',
			'content_findGlobal',
			'content_validate',
		]);
		expect(createContentTools({ config, options: false })).toEqual({});
	});

	it('respeta scopes de colecciones y globals', () => {
		const config = makeConfig();
		const tools = createContentTools({
			config,
			options: { collections: ['posts'], globals: [] },
		});
		expect(tools.content_findGlobal).toBeUndefined();
		expect(tools.content_find).toBeDefined();
		const schema = (tools.content_find as any).inputSchema;
		expect(schema.safeParse({ collection: 'posts' }).success).toBe(true);
		expect(schema.safeParse({ collection: 'users' }).success).toBe(false);
	});

	it('con write/delete expone las tools de escritura con needsApproval', () => {
		const config = makeConfig();
		const readWrite = createContentTools({ config, options: { write: true } });
		expect(Object.keys(readWrite)).toContain('content_create');
		expect(Object.keys(readWrite)).toContain('content_update');
		expect(Object.keys(readWrite)).toContain('content_updateGlobal');
		expect(Object.keys(readWrite)).not.toContain('content_delete');
		for (const name of ['content_create', 'content_update', 'content_updateGlobal']) {
			expect((readWrite[name] as any).needsApproval).toBe(true);
		}
		const full = createContentTools({
			config,
			options: { write: true, delete: true },
		});
		expect((full.content_delete as any).needsApproval).toBe(true);
	});
});

describe('contentTools: lectura', () => {
	it('content_find propaga runtime, límites, locale, draft y filtros', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig() });
		const req = { marker: 'req' };
		const { run } = await toolEntry(tools, 'content_find', flexicms, { id: 'u1' }, req);
		const result = await run({
			collection: 'posts',
			where: { title: { like: 'hola' } },
			sort: '-createdAt',
			locale: 'es',
			fallbackLocale: 'en',
			draft: true,
		});
		expect((result as any).docs).toHaveLength(1);
		expect(calls[0].op).toBe('find');
		expect(calls[0].args).toMatchObject({
			collection: 'posts',
			limit: 10,
			page: 1,
			depth: 0,
			locale: 'es',
			fallbackLocale: 'en',
			draft: true,
			overrideAccess: false,
			user: { id: 'u1' },
			req,
			sort: [{ field: 'createdAt', direction: 'desc' }],
		});
		expect(calls[0].args.where).toEqual({ title: { like: 'hola' } });

		// Con Drafts, omitir `draft` lee la última versión por defecto.
		await run({ collection: 'posts' });
		expect(calls.at(-1)?.args.draft).toBe(true);
		// `draft: false` explícito mantiene la lectura publicada.
		await run({ collection: 'posts', draft: false });
		expect(calls.at(-1)?.args.draft).toBe(false);
		// Sin Drafts no se envía `draft`.
		await run({ collection: 'users' });
		expect(calls.at(-1)?.args.draft).toBeUndefined();
	});

	it('valida limit/depth/select/draft y errores de Local API seguros', async () => {
		const { flexicms } = makeFlexicms({
			find: async () => {
				const error = new Error('Forbidden') as Error & { status?: number };
				error.status = 403;
				throw error;
			},
		});
		const tools = createContentTools({ config: makeConfig() });
		const { run, resolved } = await toolEntry(tools, 'content_find', flexicms);
		expect((tools.content_find as any).inputSchema.safeParse({ collection: 'posts', limit: 100 }).success).toBe(
			true,
		);
		expect((tools.content_find as any).inputSchema.safeParse({ collection: 'posts', depth: 3 }).success).toBe(
			true,
		);
		await expect(run({ collection: 'posts', draft: false })).rejects.toThrow(/Forbidden/);
		// El modelo puede pedir valores fuera de rango: se acotan en execute en vez
		// de hacer fallar la validación de la llamada en el proveedor.
		const { flexicms: clampFlexicms, calls: clampCalls } = makeFlexicms();
		const clampTools = createContentTools({ config: makeConfig() });
		const clampFind = await toolEntry(clampTools, 'content_find', clampFlexicms);
		await clampFind.run({ collection: 'posts', limit: 100, depth: 9, page: 0 });
		expect(clampCalls.at(-1)?.args).toMatchObject({ limit: 25, depth: 2, page: 1 });
		await expect(run({ collection: 'posts', select: { internalNote: true } })).rejects.toThrow(
			/not selectable/,
		);
		await expect(run({ collection: 'posts', select: { nope: true } })).rejects.toThrow(
			/Unknown select field 'nope'\. Available fields:.*title/,
		);
		await expect(run({ collection: 'posts', select: { sku: true } })).rejects.toThrow(
			/Only fields of 'posts' are selectable; fields of related\/joined collections must be queried/,
		);
		await expect(run({ collection: 'posts', where: { nope: { equals: 'x' } } })).rejects.toThrow(
			/Unknown where field 'nope'\. Available fields:.*title/,
		);
		await expect(run({ collection: 'posts', sort: 'nope' })).rejects.toThrow(
			/Sort field 'nope' is not allowed\. Allowed fields:.*title/,
		);
		expect(resolved.toModelOutput).toBeTypeOf('function');
		const modelOut = await resolved.toModelOutput({
			toolCallId: 'call-1',
			input: { collection: 'posts' },
			output: { docs: [], totalDocs: 0, limit: 10, page: 1, totalPages: 0, unused: true },
		});
		expect(modelOut).toEqual({
			type: 'json',
			value: { docs: [], totalDocs: 0, limit: 10, page: 1, totalPages: 0 },
		});
	});

	it('rechaza draft si la colección no tiene drafts y oculta errores desconocidos', async () => {
		const { flexicms } = makeFlexicms({
			findByID: async () => {
				throw new Error('DB exploded stack at internal');
			},
		});
		const tools = createContentTools({ config: makeConfig() });
		const { run } = await toolEntry(tools, 'content_findByID', flexicms);
		await expect(
			run({ collection: 'users', id: 'u1', draft: true }),
		).rejects.toThrow(/Drafts is not enabled/);
		await expect(run({ collection: 'posts', id: 'p1' })).rejects.toThrow(/Tool execution failed/);
	});

	it('content_findByID, content_findGlobal y content_count usan la Local API', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig() });
		const byId = await toolEntry(tools, 'content_findByID', flexicms);
		expect(await byId.run({ collection: 'posts', id: 'p1', depth: 1, select: { title: true } })).toEqual({
			id: 'p1',
			title: 'Hola',
		});
		expect(calls.at(-1)?.args).toMatchObject({
			depth: 1,
			select: { title: true },
			draft: true,
			overrideAccess: false,
		});

		const global = await toolEntry(tools, 'content_findGlobal', flexicms);
		expect(await global.run({ slug: 'settings', draft: true })).toMatchObject({ slug: 'settings' });
		expect(calls.at(-1)?.args).toMatchObject({ slug: 'settings', draft: true, overrideAccess: false });

		const count = await toolEntry(tools, 'content_count', flexicms);
		expect(await count.run({ collection: 'posts', where: { title: { equals: 'Hola' } } })).toEqual({
			totalDocs: 3,
		});
	});

	it('content_findDistinct exige campo real y propaga límites/locale', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig() });
		const distinct = await toolEntry(tools, 'content_findDistinct', flexicms);
		expect(await distinct.run({ collection: 'posts', field: 'title', limit: 5 })).toMatchObject({
			field: 'title',
			values: ['a', 'b'],
		});
		expect(calls.at(-1)?.args).toMatchObject({ field: 'title', limit: 5, overrideAccess: false });
		await expect(distinct.run({ collection: 'posts', field: 'internalNote' })).rejects.toThrow(
			/not a data field|not available/,
		);
		await expect(distinct.run({ collection: 'posts', field: 'missing' })).rejects.toThrow(
			/Unknown field/,
		);
	});

	it('content_describe filtra hidden y campos sin access.read y devuelve metadatos compactos', async () => {
		const { flexicms } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig() });
		const describe = await toolEntry(tools, 'content_describe', flexicms);
		// Sin scope: catálogo ligero sin campos (no vuelca todo el schema).
		const summary = await describe.run({});
		const postsSummary = summary.collections.find((entry: any) => entry.slug === 'posts');
		expect(postsSummary.useAsTitle).toBe('title');
		expect(postsSummary.fields).toBeUndefined();
		expect(summary.globals.find((entry: any) => entry.slug === 'settings').fields).toBeUndefined();
		// Con scope: metadatos de campos del objeto pedido.
		const result = await describe.run({ collection: 'posts' });
		const posts = result.collections.find((entry: any) => entry.slug === 'posts');
		expect(result.globals).toEqual([]);
		const fieldNames = JSON.stringify(posts.fields);
		expect(fieldNames).toContain('title');
		expect(fieldNames).toContain('seo');
		expect(fieldNames).toContain('relations');
		expect(fieldNames).toContain('blocks');
		expect(fieldNames).not.toContain('internalNote');
		expect(fieldNames).not.toContain('restricted');
		expect(posts.fields.find((f: any) => f.name === 'status').options).toEqual([
			{ value: 'draft', label: 'Draft' },
			{ value: 'live', label: 'Live' },
		]);
		expect(posts.fields.find((f: any) => f.name === 'relations').relationTo).toEqual(['users']);
		const settings = await describe.run({ global: 'settings' });
		expect(JSON.stringify(settings.globals[0].fields)).not.toContain('hiddenGlobal');
	});

	it('content_describe expone localization (locales y defaultLocale) si está configurada', async () => {
		const config = {
			...makeConfig(),
			localization: {
				locales: ['en', { code: 'es', label: 'Español' }],
				defaultLocale: 'en',
			},
		} as FlexiCmsConfig;
		const { flexicms } = makeFlexicms({ config });
		const tools = createContentTools({ config });
		const describe = await toolEntry(tools, 'content_describe', flexicms);
		expect(await describe.run({})).toMatchObject({
			localization: { locales: ['en', 'es'], defaultLocale: 'en' },
		});
		// Sin localization en la config no se añade la clave.
		const plain = await toolEntry(
			createContentTools({ config: makeConfig() }),
			'content_describe',
			makeFlexicms().flexicms,
		);
		expect(await plain.run({})).not.toHaveProperty('localization');
	});
});

describe('contentTools: trash (trash-aware reads)', () => {
	it('content_describe expone trash: true, defaultColumns y useAsTitle en el resumen ligero', async () => {
		const config = makeTrashConfig();
		const { flexicms } = makeFlexicms({ config });
		const tools = createContentTools({ config });
		const describe = await toolEntry(tools, 'content_describe', flexicms);
		const result = await describe.run({});
		const products = result.collections.find((entry: any) => entry.slug === 'products');
		const posts = result.collections.find((entry: any) => entry.slug === 'posts');
		expect(products.trash).toBe(true);
		expect(products.useAsTitle).toBe('title');
		expect(products.slugField).toBe('slug');
		expect(products.fields).toBeUndefined();
		expect(posts.trash).toBeUndefined();
		expect(posts.fields).toBeUndefined();
		const scoped = await describe.run({ collection: 'products' });
		expect(scoped.collections[0]).toMatchObject({
			slug: 'products',
			trash: true,
			useAsTitle: 'title',
			slugField: 'slug',
		});
		expect(Array.isArray(scoped.collections[0].fields)).toBe(true);
	});

	it('content_find y content_findTrash incluyen metadata de presentación para el widget sin enviarla al modelo', async () => {
		const config = makeTrashConfig();
		const { flexicms } = makeFlexicms({ config });
		const tools = createContentTools({ config });
		const find = await toolEntry(tools, 'content_find', flexicms);
		const output = await find.run({ collection: 'products' });
		expect(output.collection).toEqual({
			slug: 'products',
			useAsTitle: 'title',
			slugField: 'slug',
			trash: true,
		});
		const modelOut = await find.resolved.toModelOutput({
			toolCallId: 'c1',
			input: { collection: 'products' },
			output,
		});
		expect(modelOut).toEqual({
			type: 'json',
			value: { docs: [{ id: 'p1', title: 'Hola' }], totalDocs: 1, limit: 10, page: 1, totalPages: 1 },
		});
		const trash = await toolEntry(tools, 'content_findTrash', flexicms);
		expect((await trash.run({ collection: 'products' })).collection).toEqual({
			slug: 'products',
			useAsTitle: 'title',
			slugField: 'slug',
			trash: true,
		});
	});

	it('expone content_findTrash solo si hay colecciones con trash y exige delete para restore/trash writes', () => {
		const config = makeTrashConfig();
		const readOnly = createContentTools({ config });
		expect(Object.keys(readOnly)).toContain('content_findTrash');
		expect(Object.keys(readOnly)).not.toContain('content_restore');
		expect(Object.keys(createContentTools({ config: makeConfig() }))).not.toContain('content_findTrash');
		const full = createContentTools({ config, options: { write: true, delete: true } });
		for (const name of ['content_restore', 'content_restoreMany', 'content_emptyTrash']) {
			expect((full[name] as any)?.needsApproval).toBe(true);
		}
		expect((createContentTools({ config, options: { write: true } }) as any).content_restore).toBeUndefined();
	});

	it('content_findTrash lista solo la papelera con trash:true + where deletedAt exists', async () => {
		const config = makeTrashConfig();
		const { flexicms, calls } = makeFlexicms({ config });
		const tools = createContentTools({ config });
		const trash = await toolEntry(tools, 'content_findTrash', flexicms);
		await trash.run({ collection: 'products', where: { title: { equals: 'Viejo' } }, limit: 5 });
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'products',
			trash: true,
			limit: 5,
			overrideAccess: false,
		});
		expect(calls.at(-1)?.args.where).toEqual({
			and: [{ title: { equals: 'Viejo' } }, { deletedAt: { exists: true } }],
		});
		expect(
			(tools.content_findTrash as any).inputSchema.safeParse({ collection: 'posts' }).success,
		).toBe(false);
	});

	it('content_count devuelve totalDocs y trashedDocs en colecciones con trash', async () => {
		const config = makeTrashConfig();
		const { flexicms, calls } = makeFlexicms({
			config,
			count: async (args: any) => {
				calls.push({ op: 'count', args });
				return { totalDocs: args.trash === true ? 1 : 3 };
			},
		});
		const tools = createContentTools({ config });
		const count = await toolEntry(tools, 'content_count', flexicms);
		expect(await count.run({ collection: 'products', where: { title: { equals: 'Hola' } } })).toEqual({
			totalDocs: 3,
			trashedDocs: 1,
		});
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'products',
			trash: true,
			overrideAccess: false,
		});
		expect(calls.at(-1)?.args.where).toEqual({
			and: [{ title: { equals: 'Hola' } }, { deletedAt: { exists: true } }],
		});
		// Sin where del usuario, el contador de papelera filtra directo por deletedAt.
		expect(await count.run({ collection: 'products' })).toEqual({
			totalDocs: 3,
			trashedDocs: 1,
		});
		expect(calls.at(-1)?.args.where).toEqual({ deletedAt: { exists: true } });
		// Colección sin trash: un solo contador, sin segunda llamada.
		const before = calls.length;
		expect(await count.run({ collection: 'posts' })).toEqual({ totalDocs: 3 });
		expect(calls.length - before).toBe(1);
		expect(calls.at(-1)?.args.trash).toBeUndefined();
	});

	it('deletedAt se rechaza con un mensaje que dirige a content_findTrash/content_count', async () => {
		const config = makeTrashConfig();
		const { flexicms } = makeFlexicms({ config });
		const tools = createContentTools({ config });
		const find = await toolEntry(tools, 'content_find', flexicms);
		await expect(
			find.run({ collection: 'products', where: { deletedAt: { exists: true } } }),
		).rejects.toThrow(/content_findTrash.*content_count/);
		const count = await toolEntry(tools, 'content_count', flexicms);
		await expect(
			count.run({ collection: 'products', where: { deletedAt: { exists: true } } }),
		).rejects.toThrow(/content_findTrash.*content_count/);
		const distinct = await toolEntry(tools, 'content_findDistinct', flexicms);
		await expect(
			distinct.run({ collection: 'products', field: 'deletedAt' }),
		).rejects.toThrow(/content_findTrash.*content_count/);
		await expect(
			distinct.run({
				collection: 'products',
				field: 'title',
				where: { deletedAt: { exists: true } },
			}),
		).rejects.toThrow(/content_findTrash.*content_count/);
	});

	it('content_restore, content_restoreMany y content_emptyTrash usan la Local API', async () => {
		const config = makeTrashConfig();
		const { flexicms, calls } = makeFlexicms({ config });
		const tools = createContentTools({ config, options: { write: true, delete: true } });
		const restore = await toolEntry(tools, 'content_restore', flexicms);
		await restore.run({ collection: 'products', id: 'p1', restoreAsPublished: true });
		expect(calls.at(-1)?.op).toBe('restore');
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'products',
			id: 'p1',
			restoreAsPublished: true,
			overrideAccess: false,
			user: { id: 'admin-1' },
		});
		const restoreMany = await toolEntry(tools, 'content_restoreMany', flexicms);
		expect(await restoreMany.run({ collection: 'products', ids: ['p1', 'p2'] })).toMatchObject({
			restored: ['p1', 'p2'],
			collection: { slug: 'products', useAsTitle: 'title' },
		});
		expect(calls.filter((call) => call.op === 'restore')).toHaveLength(3);

		const emptyFlexicms = makeFlexicms({
			config,
			delete: async (args: any) => {
				calls.push({ op: 'delete', args });
				return { docs: [{ id: 'p1' }, { id: 'p2' }], errors: [] };
			},
		});
		const empty = await toolEntry(tools, 'content_emptyTrash', emptyFlexicms.flexicms);
		expect(await empty.run({ collection: 'products' })).toMatchObject({
			deleted: ['p1', 'p2'],
			collection: { slug: 'products', useAsTitle: 'title' },
		});
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'products',
			trash: false,
			overrideLock: false,
			overrideAccess: false,
		});
		expect(calls.at(-1)?.args.where).toEqual({ deletedAt: { exists: true } });
		// El schema solo admite colecciones con trash.
		expect(
			(tools.content_restore as any).inputSchema.safeParse({ collection: 'posts', id: 'p1' }).success,
		).toBe(false);
	});

	it('content_delete/content_deleteMany marcan permanent:true como borrado definitivo', async () => {
		const config = makeTrashConfig();
		const { flexicms, calls } = makeFlexicms({ config });
		const tools = createContentTools({ config, options: { write: true, delete: true } });
		const del = await toolEntry(tools, 'content_delete', flexicms);
		await del.run({ collection: 'products', id: 'p1' });
		expect(calls.at(-1)?.args.trash).toBeUndefined();
		await del.run({ collection: 'products', id: 'p1', permanent: true });
		expect(calls.at(-1)?.args.trash).toBe(false);
		expect(
			await del.resolved.toModelOutput({
				toolCallId: 'c1',
				input: { collection: 'products', id: 'p1' },
				output: { id: 'p1' },
			}),
		).toEqual({
			type: 'json',
			value: { deleted: true, collection: 'products', id: 'p1', trashed: true },
		});
		expect(
			await del.resolved.toModelOutput({
				toolCallId: 'c1',
				input: { collection: 'products', id: 'p1', permanent: true },
				output: { id: 'p1' },
			}),
		).toEqual({
			type: 'json',
			value: { deleted: true, collection: 'products', id: 'p1', permanent: true },
		});
		const delMany = await toolEntry(tools, 'content_deleteMany', flexicms);
		await delMany.run({ collection: 'products', ids: ['p1', 'p2'], permanent: true });
		const deleteCalls = calls.filter((call) => call.op === 'delete').slice(-2);
		expect(deleteCalls.every((call) => call.args.trash === false)).toBe(true);
	});
});

describe('contentTools: escritura y borrado', () => {
	it('content_create valida data y usa overrideAccess false + user + req', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		const create = await toolEntry(tools, 'content_create', flexicms, { id: 'u1' }, { marker: 'req' });
		await expect(
			create.run({ collection: 'posts', data: { unknownField: 'x' } }),
		).rejects.toThrow(/unknown field/);
		await expect(
			create.run({ collection: 'posts', data: { id: 'hack' } }),
		).rejects.toThrow(/system field/);
		await expect(
			create.run({ collection: 'posts', data: { internalNote: 'x' } }),
		).rejects.toThrow(/not allowed/);
		const result = await create.run({
			collection: 'posts',
			data: { title: 'Nuevo', seo: { title: 'SEO' } },
			locale: 'es',
		});
		expect(result.id).toBe('new-1');
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'posts',
			data: { title: 'Nuevo', seo: { title: 'SEO' } },
			locale: 'es',
			overrideAccess: false,
			user: { id: 'u1' },
			req: { marker: 'req' },
		});
		const modelOut = await create.resolved.toModelOutput({
			toolCallId: 'c1',
			input: { collection: 'posts', data: {} },
			output: { id: 'new-1' },
		});
		expect(modelOut).toEqual({
			type: 'json',
			value: { created: true, collection: 'posts', id: 'new-1' },
		});
	});

	it('content_update/updateGlobal validan autosave y content_delete no acepta where', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({
			config: makeConfig(),
			options: { write: true, delete: true },
		});
		const update = await toolEntry(tools, 'content_update', flexicms);
		await expect(
			update.run({ collection: 'posts', id: 'p1', data: { title: 'x' }, autosave: true, draft: false }),
		).resolves.toBeDefined();
		expect(calls.at(-1)?.args.autosave).toBe(true);

		await expect(
			update.run({ collection: 'posts', id: 'p1', data: {}, status: 'published' }),
		).resolves.toBeDefined();
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'posts',
			id: 'p1',
			data: { _status: 'published' },
			draft: true,
			overrideAccess: false,
		});
		await expect(
			update.run({ collection: 'posts', id: 'p1', data: {}, status: 'draft' }),
		).resolves.toBeDefined();
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'posts',
			id: 'p1',
			data: { _status: 'draft' },
			draft: false,
		});
		await expect(
			update.run({ collection: 'posts', id: 'p1', data: {}, status: 'published', autosave: true }),
		).rejects.toThrow(/status cannot be combined with autosave/);
		await expect(
			update.run({ collection: 'users', id: 'u1', data: {}, status: 'published' }),
		).rejects.toThrow(/Status can only be set when Drafts is enabled/);

		const updateGlobal = await toolEntry(tools, 'content_updateGlobal', flexicms);
		await expect(
			updateGlobal.run({ slug: 'settings', data: { siteName: 'Nuevo' } }),
		).resolves.toBeDefined();
		expect(calls.at(-1)?.args).toMatchObject({
			slug: 'settings',
			data: { siteName: 'Nuevo' },
			overrideAccess: false,
		});
		await expect(
			updateGlobal.run({ slug: 'settings', data: {}, status: 'published' }),
		).resolves.toBeDefined();
		expect(calls.at(-1)?.args).toMatchObject({
			slug: 'settings',
			data: { _status: 'published' },
			draft: true,
		});

		const del = await toolEntry(tools, 'content_delete', flexicms);
		expect((tools.content_delete as any).inputSchema.safeParse({ collection: 'posts', id: 'p1' }).success).toBe(
			true,
		);
		expect(
			(tools.content_delete as any).inputSchema.safeParse({
				collection: 'posts',
				where: { id: { equals: 'p1' } },
			}).success,
		).toBe(false);
		expect(
			(tools.content_delete as any).inputSchema.safeParse({
				collection: 'posts',
				id: 'p1',
				where: { id: { equals: 'p1' } },
			}).success,
		).toBe(false);
		await del.run({ collection: 'posts', id: 'p1' });
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'posts',
			id: 'p1',
			overrideAccess: false,
		});
		expect(calls.at(-1)?.args.where).toBeUndefined();
	});
});

/** Config con referencias cruzadas (agent-flows R1): joins, árbol y descriptions. */
function makeRefConfig(): FlexiCmsConfig {
	return {
		collections: [
			{
				slug: 'products',
				admin: {
					useAsTitle: 'title',
					tree: { parentField: 'parent', field: 'title', sortField: 'order' },
				},
				defaultSort: 'order',
				fields: [
					{
						name: 'title',
						type: 'text',
						required: true,
						admin: { description: 'Nombre visible del producto' },
					},
					{ name: 'order', type: 'text', hidden: true },
					{ name: 'parent', type: 'relationship', relationTo: 'products' },
					{ name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true },
					{ name: 'variants', type: 'join', collection: 'variants', on: 'product', maxDepth: 1 },
				],
			},
			{
				slug: 'categories',
				admin: {
					useAsTitle: 'name',
					tree: { parentField: 'parent', field: 'name', sortField: 'name' },
				},
				defaultSort: 'name',
				fields: [
					{ name: 'name', type: 'text', required: true },
					{ name: 'parent', type: 'relationship', relationTo: 'categories' },
					{ name: 'subcategories', type: 'join', collection: 'categories', on: 'parent' },
				],
			},
			{
				slug: 'variants',
				admin: { useAsTitle: 'title' },
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'product', type: 'relationship', relationTo: 'products' },
				],
			},
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

describe('contentTools: describe consciente de referencias (agent-flows R1)', () => {
	it('R1.1: scope por objeto — solo el objeto pidió, sin parámetros todo el catálogo, mutuamente excluyentes', async () => {
		const tools = createContentTools({ config: makeConfig() });
		const flexicms = { config: makeConfig() } as any;
		const describe = await toolEntry(tools, 'content_describe', flexicms);

		const scoped = (await describe.run({ collection: 'posts' })) as any;
		expect(scoped.collections.map((entry: any) => entry.slug)).toEqual(['posts']);
		expect(scoped.globals).toEqual([]);

		const scopedGlobal = (await describe.run({ global: 'settings' })) as any;
		expect(scopedGlobal.collections).toEqual([]);
		expect(scopedGlobal.globals.map((entry: any) => entry.slug)).toEqual(['settings']);

		// Sin parámetros: compatibilidad total con predefined-tools R2.1.
		const all = (await describe.run({})) as any;
		expect(all.collections.map((entry: any) => entry.slug).sort()).toEqual(['posts', 'users']);
		expect(all.globals.map((entry: any) => entry.slug).sort()).toEqual(['footer', 'settings']);

		// collection + global juntos: rechazo de schema (input inválido).
		const definition = tools.content_describe as any;
		expect(definition.inputSchema.safeParse({ collection: 'posts', global: 'settings' }).success).toBe(false);
		expect(definition.inputSchema.safeParse({ collection: 'nope' }).success).toBe(false);
	});

	it('R1.2: los joins son visibles como metadata read-only con pista de escritura y sin valores de documentos', async () => {
		const config = makeRefConfig();
		const tools = createContentTools({ config });
		const describe = await toolEntry(tools, 'content_describe', { config } as any);
		const result = (await describe.run({ collection: 'products' })) as any;
		const products = result.collections[0];
		const variants = products.fields.find((field: any) => field.name === 'variants');
		expect(variants).toMatchObject({
			name: 'variants',
			type: 'join',
			join: { collection: 'variants', on: 'product', maxDepth: 1 },
		});
		expect(String(variants.hint)).toContain("documents in 'variants'");
		expect(String(variants.hint)).toContain("'product'");
		// Sin valores de documentos: describe no lee la colección destino.
		expect(JSON.stringify(variants)).not.toContain('docs');

		// Join auto-referente también visible.
		const categories = (await describe.run({ collection: 'categories' })) as any;
		const subcategories = categories.collections[0].fields.find(
			(field: any) => field.name === 'subcategories',
		);
		expect(subcategories.join).toEqual({ collection: 'categories', on: 'parent' });
	});

	it('R1.3: description de campo, useAsTitle, admin.tree y pista de IDs en relationship', async () => {
		const config = makeRefConfig();
		const tools = createContentTools({ config });
		const describe = await toolEntry(tools, 'content_describe', { config } as any);
		const result = (await describe.run({ collection: 'products' })) as any;
		const products = result.collections[0];

		expect(products.useAsTitle).toBe('title');
		expect(products.tree).toEqual({ parentField: 'parent', field: 'title', sortField: 'order' });

		const title = products.fields.find((field: any) => field.name === 'title');
		expect(title.description).toBe('Nombre visible del producto');

		const categories = products.fields.find((field: any) => field.name === 'categories');
		expect(categories.relationTo).toBe('categories');
		expect(String(categories.hint)).toContain('content_find');

		// Colección sin tree no lo emite.
		const variants = (await describe.run({ collection: 'variants' })) as any;
		expect(variants.collections[0]).not.toHaveProperty('tree');
	});

	it('R1.4: los joins siguen sin ser escribibles en data (assertDataShape se mantiene)', async () => {
		const config = makeRefConfig();
		const tools = createContentTools({ config, options: { write: true } });
		const create = await toolEntry(tools, 'content_create', { config } as any);
		await expect(
			create.run({ collection: 'products', data: { title: 'X', variants: [{ title: 'v' }] } }),
		).rejects.toThrow(/not allowed/);
	});
});

describe('contentTools: preflight y findOrCreate (agent-flows R2/R3)', () => {
	it('R2.1: content_validate create detecta required/options/hasMany sin escribir ni pedir aprobación', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		expect((tools.content_validate as any).needsApproval).toBeUndefined();
		const validate = await toolEntry(tools, 'content_validate', flexicms, { id: 'u1' }, { marker: 'req' });

		const missing = (await validate.run({
			collection: 'posts',
			data: { slug: 'notas' },
		})) as any;
		expect(missing.valid).toBe(false);
		expect(missing.missing).toContain('title');
		expect(missing.invalid).toEqual([]);
		expect(missing.hints.some((hint: string) => hint.includes('draft: true'))).toBe(true);
		expect(calls.filter((call) => call.op === 'create' || call.op === 'update')).toEqual([]);
		expect(calls[0].args).toMatchObject({
			overrideAccess: false,
			user: { id: 'u1' },
			req: { marker: 'req' },
		});

		const invalid = (await validate.run({
			collection: 'posts',
			data: { title: 'X', status: 'nope', relations: 'u1' },
		})) as any;
		expect(invalid.valid).toBe(false);
		expect(invalid.invalid).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ field: 'status' }),
				expect.objectContaining({ field: 'relations' }),
			]),
		);
		expect(calls.filter((call) => call.op === 'create' || call.op === 'update')).toEqual([]);
	});

	it('R2.2/R2.3: relaciones existentes vía Local API, hints de useAsTitle/content_find y shape inválido', async () => {
		const { flexicms } = makeFlexicms();
		const findCalls: any[] = [];
		flexicms.find = async (args: any) => {
			findCalls.push(args);
			return { docs: [{ id: 'u1' }] };
		};
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		const validate = await toolEntry(tools, 'content_validate', flexicms);

		const ok = (await validate.run({
			collection: 'posts',
			data: {
				title: 'X',
				status: 'live',
				relations: [{ relationTo: 'users', value: 'u1' }],
			},
		})) as any;
		expect(ok.valid).toBe(true);
		expect(findCalls[0]).toMatchObject({
			collection: 'users',
			where: { id: { in: ['u1'] } },
			overrideAccess: false,
			disableErrors: true,
		});
		expect(ok.hints.join('\n')).toContain("'users'");
		expect(ok.hints.join('\n')).toContain("useAsTitle: 'name'");
		expect(ok.hints.join('\n')).toContain('content_find');

		flexicms.find = async () => ({ docs: [] });
		const badRef = (await validate.run({
			collection: 'posts',
			data: {
				title: 'X',
				relations: [{ relationTo: 'users', value: 'missing-id' }],
			},
		})) as any;
		expect(badRef.valid).toBe(false);
		expect(
			badRef.invalid.some(
				(issue: any) => issue.field === 'relations' && /unknown or inaccessible/.test(issue.message),
			),
		).toBe(true);

		const shape = (await validate.run({
			collection: 'posts',
			data: { title: 'X', nope: 1 },
		})) as any;
		expect(shape.valid).toBe(false);
		expect(shape.invalid[0].field).toBe('data');
		expect(shape.invalid[0].message).toMatch(/unknown field/);
	});

	it('R2.1 update: con id valida parcial sobre el documento existente sin escribir', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		const validate = await toolEntry(tools, 'content_validate', flexicms);

		const ok = (await validate.run({
			collection: 'posts',
			id: 'p1',
			data: { status: 'live' },
		})) as any;
		expect(ok.valid).toBe(true);
		expect(calls.some((call) => call.op === 'findByID')).toBe(true);
		expect(calls.find((call) => call.op === 'findByID')?.args).toMatchObject({
			collection: 'posts',
			id: 'p1',
			overrideAccess: false,
		});
		expect(calls.filter((call) => call.op === 'update' || call.op === 'create')).toEqual([]);

		const invalid = (await validate.run({
			collection: 'posts',
			id: 'p1',
			data: { status: 'bad' },
		})) as any;
		expect(invalid.valid).toBe(false);
		expect(invalid.invalid).toEqual([
			expect.objectContaining({ field: 'status' }),
		]);

		flexicms.findByID = async () => null;
		await expect(
			validate.run({ collection: 'posts', id: 'missing', data: {} }),
		).rejects.toThrow(/not found/);
	});

	it('R2.1 update parcial: solo valida los campos enviados (paridad con el update de la Local API)', async () => {
		const { flexicms } = makeFlexicms({
			findByID: async (args: any) => ({ id: args.id, title: null, status: 'draft' }),
		});
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		const validate = await toolEntry(tools, 'content_validate', flexicms);

		// El título existente está vacío, pero no forma parte del patch: el
		// update real de la Local API lo admite (p. ej. inventario de un draft).
		const ok = (await validate.run({
			collection: 'posts',
			id: 'p1',
			data: { status: 'live' },
		})) as any;
		expect(ok.valid).toBe(true);
		expect(ok.missing).toEqual([]);

		const bad = (await validate.run({
			collection: 'posts',
			id: 'p1',
			data: { title: null },
		})) as any;
		expect(bad.valid).toBe(false);
		expect(bad.missing).toContain('title');
	});

	it('R2.2/R2.4: access denegado y draft no permitido devuelven errores seguros', async () => {
		const { flexicms } = makeFlexicms();
		const denied = makeFlexicms({
			count: async () => {
				const error = new Error('Forbidden') as Error & { status?: number };
				error.status = 403;
				throw error;
			},
		});
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		const validateDenied = await toolEntry(tools, 'content_validate', denied.flexicms);
		await expect(
			validateDenied.run({ collection: 'posts', data: { title: 'X' } }),
		).rejects.toThrow(/Forbidden/);

		const validate = await toolEntry(tools, 'content_validate', flexicms);
		await expect(
			validate.run({ collection: 'users', data: { name: 'X' }, draft: true }),
		).rejects.toThrow(/Drafts is not enabled/);
	});

	it('R3: findOrCreate con aprobación resuelve hit/miss/múltiples sin elegir en silencio', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		expect((tools.content_findOrCreate as any).needsApproval).toBe(true);
		const findCalls: any[] = [];
		flexicms.find = async (args: any) => {
			findCalls.push(args);
			return { docs: [{ id: 'p1', title: 'Hola', slug: 'hola' }] };
		};
		const foc = await toolEntry(tools, 'content_findOrCreate', flexicms, { id: 'u1' }, { marker: 'req' });

		const hit = (await foc.run({
			collection: 'posts',
			match: { field: 'slug', value: 'hola' },
			data: { title: 'Hola', slug: 'hola' },
		})) as any;
		expect(hit).toMatchObject({ created: false, doc: { id: 'p1', title: 'Hola' } });
		expect(calls.filter((call) => call.op === 'create')).toEqual([]);
		expect(findCalls[0]).toMatchObject({
			collection: 'posts',
			where: { slug: { equals: 'hola' } },
			overrideAccess: false,
			user: { id: 'u1' },
			req: { marker: 'req' },
		});
		const modelOut = await foc.resolved.toModelOutput({
			toolCallId: 'c1',
			input: { collection: 'posts', match: { field: 'slug', value: 'hola' }, data: {} },
			output: { created: false, doc: { id: 'p1' } },
		});
		expect(modelOut).toEqual({ type: 'json', value: { created: false, id: 'p1' } });

		flexicms.find = async () => ({ docs: [] });
		const miss = (await foc.run({
			collection: 'posts',
			match: { field: 'slug', value: 'nuevo' },
			data: { title: 'Nuevo', slug: 'nuevo' },
		})) as any;
		expect(miss).toMatchObject({ created: true, doc: { id: 'new-1', title: 'Nuevo' } });
		expect(calls.at(-1)?.args).toMatchObject({
			collection: 'posts',
			data: { title: 'Nuevo', slug: 'nuevo' },
			overrideAccess: false,
			user: { id: 'u1' },
			req: { marker: 'req' },
		});

		flexicms.find = async () => ({
			docs: [
				{ id: 'p1', title: 'Duplicada' },
				{ id: 'p2', title: 'Duplicada' },
			],
		});
		const createsBefore = calls.filter((call) => call.op === 'create').length;
		await expect(
			foc.run({
				collection: 'posts',
				match: { field: 'title', value: 'Duplicada' },
				data: { title: 'Duplicada' },
			}),
		).rejects.toThrow(/Multiple documents match title=.*p1.*Duplicada.*p2/);
		expect(calls.filter((call) => call.op === 'create').length).toBe(createsBefore);
	});

	it('R3.2/R3.3: valida match.field real, data shape, drafts y access denegado', async () => {
		const { flexicms } = makeFlexicms();
		const refFlexicms = makeFlexicms();
		refFlexicms.flexicms.config = makeRefConfig();
		const refTools = createContentTools({ config: makeRefConfig(), options: { write: true } });
		const refFoc = await toolEntry(refTools, 'content_findOrCreate', refFlexicms.flexicms);
		await expect(
			refFoc.run({
				collection: 'products',
				match: { field: 'missing', value: 'x' },
				data: { title: 'X' },
			}),
		).rejects.toThrow(/Unknown field/);
		await expect(
			refFoc.run({
				collection: 'products',
				match: { field: 'variants', value: 'x' },
				data: { title: 'X' },
			}),
		).rejects.toThrow(/not available|not a data field/);
		await expect(
			refFoc.run({
				collection: 'products',
				match: { field: 'title', value: 'X' },
				data: { title: 'X', nope: true },
			}),
		).rejects.toThrow(/unknown field/);

		const tools = createContentTools({ config: makeConfig(), options: { write: true } });
		const foc = await toolEntry(tools, 'content_findOrCreate', flexicms);
		await expect(
			foc.run({
				collection: 'users',
				match: { field: 'name', value: 'X' },
				data: { name: 'X' },
				draft: true,
			}),
		).rejects.toThrow(/Drafts is not enabled/);

		const denied = makeFlexicms({
			find: async () => {
				const error = new Error('Forbidden') as Error & { status?: number };
				error.status = 403;
				throw error;
			},
		});
		const deniedFoc = await toolEntry(tools, 'content_findOrCreate', denied.flexicms);
		await expect(
			deniedFoc.run({
				collection: 'posts',
				match: { field: 'title', value: 'X' },
				data: { title: 'X' },
			}),
		).rejects.toThrow(/Forbidden/);
	});
});

describe('contentTools: señal de cambios y locks (agent-flows R4)', () => {
	it('R4.1: solo las escrituras efectivas marcan colección/global afectadas', async () => {
		const { flexicms } = makeFlexicms();
		const tools = createContentTools({
			config: makeConfig(),
			options: { write: true, delete: true },
		});
		const changes: Array<{ collection?: string; global?: string }> = [];
		const runtime = {
			flexicms,
			req: { marker: 'req' } as never,
			user: { id: 'u1' },
			source: 'admin-chat' as const,
			markChanged: (target: { collection?: string; global?: string }) => changes.push(target),
		};
		const run = async (name: string, input: Record<string, unknown>) => {
			const resolved = resolveFlexiTools({ [name]: tools[name] }, runtime)!;
			return (resolved[name] as any).execute(input, { toolCallId: 'call-1', messages: [] });
		};

		await run('content_find', { collection: 'posts' });
		expect(changes).toEqual([]);

		await run('content_create', { collection: 'posts', data: { title: 'X' } });
		await run('content_update', { collection: 'posts', id: 'p1', data: { title: 'Y' } });
		await run('content_updateGlobal', { slug: 'settings', data: { siteName: 'S' } });
		await run('content_delete', { collection: 'posts', id: 'p1' });
		expect(changes).toEqual([
			{ collection: 'posts' },
			{ collection: 'posts' },
			{ global: 'settings' },
			{ collection: 'posts' },
		]);

		changes.length = 0;
		flexicms.find = async () => ({ docs: [{ id: 'p1', title: 'Hola' }] });
		await run('content_findOrCreate', {
			collection: 'posts',
			match: { field: 'slug', value: 'hola' },
			data: { title: 'Hola', slug: 'hola' },
		});
		expect(changes).toEqual([]);

		flexicms.find = async () => ({ docs: [] });
		await run('content_findOrCreate', {
			collection: 'posts',
			match: { field: 'slug', value: 'nuevo' },
			data: { title: 'Nuevo', slug: 'nuevo' },
		});
		expect(changes).toEqual([{ collection: 'posts' }]);

		changes.length = 0;
		flexicms.create = async () => {
			const error = new Error('Validation error') as Error & {
				status?: number;
				errors?: Array<{ field: string; message: string }>;
			};
			error.status = 400;
			error.errors = [{ field: 'title', message: 'required' }];
			throw error;
		};
		await expect(
			run('content_create', { collection: 'posts', data: { title: '' } }),
		).rejects.toThrow(/required/);
		expect(changes).toEqual([]);
	});

	it('R4.5: update/updateGlobal/delete pasan overrideLock false y propagan 423 seguro', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = createContentTools({
			config: makeConfig(),
			options: { write: true, delete: true },
		});
		const update = await toolEntry(tools, 'content_update', flexicms, { id: 'u1' });
		const updateGlobal = await toolEntry(tools, 'content_updateGlobal', flexicms);
		const del = await toolEntry(tools, 'content_delete', flexicms);
		await update.run({ collection: 'posts', id: 'p1', data: { title: 'Y' } });
		await updateGlobal.run({ slug: 'settings', data: { siteName: 'S' } });
		await del.run({ collection: 'posts', id: 'p1' });
		for (const op of ['update', 'updateGlobal', 'delete']) {
			const call = [...calls].reverse().find((entry) => entry.op === op);
			expect(call?.args.overrideLock).toBe(false);
		}

		const locked = new Error(
			'This document is currently locked by user other. Unlock it or pass overrideLock: true to proceed.',
		) as Error & { status?: number };
		locked.status = 423;
		flexicms.update = async (args: any) => {
			expect(args.overrideLock).toBe(false);
			throw locked;
		};
		await expect(
			update.run({ collection: 'posts', id: 'p1', data: { title: 'Y' } }),
		).rejects.toThrow(/locked by user other/);

		// Lock propio: con overrideLock false la Local API no bloquea (semántica enforceDocumentLock).
		let ownLockPassed = false;
		flexicms.update = async (args: any) => {
			expect(args.overrideLock).toBe(false);
			expect(args.user).toEqual({ id: 'u1' });
			ownLockPassed = true;
			return { id: args.id, ...args.data };
		};
		await expect(
			update.run({ collection: 'posts', id: 'p1', data: { title: 'Y' } }),
		).resolves.toBeDefined();
		expect(ownLockPassed).toBe(true);
	});
});

describe('contentTools: jobs y toModelOutput', () => {
	it('se resuelven en un job con runtime source job y respetan su toModelOutput', async () => {
		const { flexicms } = makeFlexicms();
		const tools = createContentTools({ config: makeConfig() });
		const model = new MockLanguageModelV4({
			doGenerate: [
				{
					content: [
						{
							type: 'tool-call',
							toolCallId: 'call-1',
							toolName: 'content_count',
							input: JSON.stringify({ collection: 'posts' }),
						},
					],
					finishReason: { unified: 'tool-calls', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 1, text: 1, reasoning: undefined },
					},
					warnings: [],
				},
				{
					content: [{ type: 'text', text: 'Hecho' }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 1, text: 1, reasoning: undefined },
					},
					warnings: [],
				},
			],
		});
		const agent = createFlexiAgent({
			model,
			tools,
			runtime: { flexicms, user: { id: 'job-user' }, source: 'job' },
		});
		const result = await agent.generate({ prompt: 'Cuenta posts' });
		expect(result.text).toBe('Hecho');
		const secondCall = JSON.stringify(model.doGenerateCalls[1]?.prompt);
		expect(secondCall).toContain('totalDocs');
		expect(secondCall).not.toContain('already shown');
	});

	it('AiToolError mantiene mensajes seguros', () => {
		const error = new AiToolError('Safe message');
		expect(error.safe).toBe(true);
	});
});
