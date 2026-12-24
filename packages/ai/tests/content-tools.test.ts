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
		});
		expect(resolveContentToolsOptions(false, config)).toBeNull();
		expect(
			resolveContentToolsOptions(
				{ read: false, collections: ['posts'], globals: [], delete: false },
				config,
			),
		).toEqual({ read: false, write: false, delete: false, collections: ['posts'], globals: [] });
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
	});

	it('por defecto expone solo las seis tools de lectura', () => {
		const config = makeConfig();
		const tools = createContentTools({ config });
		expect(Object.keys(tools).sort()).toEqual([
			'content_count',
			'content_describe',
			'content_find',
			'content_findByID',
			'content_findDistinct',
			'content_findGlobal',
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
			/Unknown select field/,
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
		expect(calls.at(-1)?.args).toMatchObject({ depth: 1, select: { title: true }, overrideAccess: false });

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
		const result = await describe.run({});
		const posts = result.collections.find((entry: any) => entry.slug === 'posts');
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
		const settings = result.globals.find((entry: any) => entry.slug === 'settings');
		expect(JSON.stringify(settings.fields)).not.toContain('hiddenGlobal');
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

		const updateGlobal = await toolEntry(tools, 'content_updateGlobal', flexicms);
		await expect(
			updateGlobal.run({ slug: 'settings', data: { siteName: 'Nuevo' } }),
		).resolves.toBeDefined();
		expect(calls.at(-1)?.args).toMatchObject({
			slug: 'settings',
			data: { siteName: 'Nuevo' },
			overrideAccess: false,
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
