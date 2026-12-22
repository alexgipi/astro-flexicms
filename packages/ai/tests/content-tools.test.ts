import { describe, expect, it } from 'vitest';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { contentTools } from '../src/server/index';

function makeFields() {
	return [
		{ name: 'title', type: 'text' },
		{
			name: 'seo',
			type: 'group',
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'description', type: 'text' },
			],
		},
		{
			name: 'gallery',
			type: 'array',
			fields: [{ name: 'url', type: 'text' }],
		},
		{
			name: 'blocks',
			type: 'blocks',
			blocks: [{ slug: 'hero', fields: [{ name: 'heading', type: 'text' }] }],
		},
		{ name: 'rich', type: 'richText' },
		{ name: 'relations', type: 'relationship', relationTo: 'users' },
		{ name: 'joined', type: 'join', collection: 'users', on: 'id' },
		{ name: 'help', type: 'ui' },
	] as any[];
}

function makeFlexicms(overrides: Record<string, unknown> = {}) {
	const calls: Array<{ op: string; args: any }> = [];
	let currentDoc: Record<string, unknown> | null = {
		id: 'doc-1',
		title: 'Old',
		seo: { title: 'Old SEO', description: 'Keep me' },
		gallery: [{ url: 'old' }],
	};
	const flexicms: any = {
		config: {
			collections: [
				{
					slug: 'posts',
					fields: makeFields(),
					versions: { drafts: true },
				},
			],
			globals: [
				{
					slug: 'settings',
					label: 'Settings',
					fields: [
						{ name: 'siteName', type: 'text' },
						{ name: 'seo', type: 'group', fields: [{ name: 'title', type: 'text' }, { name: 'description', type: 'text' }] },
					],
					versions: { drafts: true },
				},
			],
		} as FlexiCmsConfig,
		async find(args: any) {
			calls.push({ op: 'find', args });
			return { docs: [{ id: 'doc-1', title: 'Old' }], totalDocs: 1 };
		},
		async findByID(args: any) {
			calls.push({ op: 'findByID', args });
			return currentDoc;
		},
		async count(args: any) {
			calls.push({ op: 'count', args });
			return { totalDocs: 3 };
		},
		async create(args: any) {
			calls.push({ op: 'create', args });
			return { id: 'new-1', ...args.data };
		},
		async update(args: any) {
			calls.push({ op: 'update', args });
			return { id: args.id, ...args.data };
		},
		async findGlobal(args: any) {
			calls.push({ op: 'findGlobal', args });
			return {
				id: 'global-1',
				siteName: 'Old site',
				seo: { title: 'Old global SEO', description: 'Keep global' },
			};
		},
		async updateGlobal(args: any) {
			calls.push({ op: 'updateGlobal', args });
			return { id: 'global-1', ...args.data };
		},
		...overrides,
	};
	return {
		flexicms,
		calls,
		setCurrentDoc(doc: Record<string, unknown> | null) {
			currentDoc = doc;
		},
	};
}

function findTool(tools: any[], name: string) {
	const tool = tools.find((candidate) => candidate.name === name);
	if (!tool) throw new Error(`tool ${name} not found`);
	return tool;
}

async function runTool(
	definition: any,
	flexicms: any,
	input: unknown,
	user: Record<string, unknown> | null = { id: 'admin-1' },
) {
	const runtime = { flexicms, req: { marker: 'req' } as any, user };
	const sdk = definition.toSdkTool(runtime) as any;
	return await sdk.execute(input, { toolCallId: 'call-1', messages: [] });
}

describe('contentTools: catálogo y allowlist', () => {
	it('genera las 7 tools content_* (sin delete) con allowlist y aprobaciones', () => {
		const tools = contentTools({
			collections: ['posts'],
			globals: ['settings'],
			operations: ['find', 'findByID', 'count', 'create', 'update', 'getGlobal', 'updateGlobal'],
		});
		expect(tools.map((tool) => tool.name)).toEqual([
			'content_find',
			'content_findByID',
			'content_count',
			'content_create',
			'content_update',
			'content_getGlobal',
			'content_updateGlobal',
		]);
		expect(tools.some((tool: any) => tool.name === 'content_delete')).toBe(false);
		for (const tool of tools) {
			expect(tool.scope).toBe('admin');
			expect(tool.kind).toBe('server');
		}
		expect(findTool(tools, 'content_create').requiresApproval).toBe(true);
		expect(findTool(tools, 'content_update').requiresApproval).toBe(true);
		expect(findTool(tools, 'content_updateGlobal').requiresApproval).toBe(true);
		expect(findTool(tools, 'content_find').requiresApproval).toBe(false);
		expect(findTool(tools, 'content_findByID').requiresApproval).toBe(false);
		expect(findTool(tools, 'content_count').requiresApproval).toBe(false);
		expect(findTool(tools, 'content_getGlobal').requiresApproval).toBe(false);
	});

	it('solo genera las operaciones permitidas y respeta allowlists', () => {
		const tools = contentTools({
			collections: ['posts'],
			operations: ['find'],
		});
		expect(tools.map((tool: any) => tool.name)).toEqual(['content_find']);
		const schema = tools[0].input as any;
		expect(schema.safeParse({ collection: 'posts' }).success).toBe(true);
		expect(schema.safeParse({ collection: 'users' }).success).toBe(false);
		expect(schema.safeParse({ collection: 'posts', limit: 21 }).success).toBe(false);
		expect(schema.safeParse({ collection: 'posts', depth: 3 }).success).toBe(false);
	});

	it('scope por defecto admin y opción scope: site para el catálogo', () => {
		const adminTools = contentTools({ collections: ['posts'], operations: ['find'] });
		expect(adminTools[0].scope).toBe('admin');
		const siteTools = contentTools({
			collections: ['posts'],
			operations: ['find'],
			scope: 'site',
		});
		expect(siteTools[0].scope).toBe('site');
		expect(() =>
			contentTools({ collections: ['posts'], operations: ['find'], scope: 'other' as any }),
		).toThrow(/scope/);
	});

	it('rechaza configuración inválida y operación delete', () => {
		expect(() => contentTools({ collections: [], operations: ['find'] })).toThrow(
			/\[flexicms:ai\] contentTools/,
		);
		expect(() =>
			contentTools({ collections: ['posts'], operations: [] as any }),
		).toThrow(/operations/);
		expect(() =>
			contentTools({ collections: ['posts'], operations: ['delete' as any] }),
		).toThrow(/no soportada/);
		expect(() =>
			contentTools({ collections: ['posts'], operations: ['getGlobal'] }),
		).toThrow(/globals/);
		expect(() =>
			contentTools({ collections: ['posts', 'posts'], operations: ['find'] }),
		).toThrow(/repetido/);
		expect(() =>
			contentTools({ collections: ['posts'], globals: ['settings'], operations: ['update'] }),
		).not.toThrow();
	});
});

describe('contentTools: lecturas', () => {
	it('content_find aplica defaults, overrideAccess:false y valida where/sort', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ collections: ['posts'], operations: ['find'] });
		const find = findTool(tools, 'content_find');
		const user = { id: 'admin-1' };
		const result = await runTool(
			find,
			flexicms,
			{
				collection: 'posts',
				where: { title: { equals: 'Old' }, relations: { equals: 'user-1' } },
				sort: '-createdAt,title',
			},
			user,
		);
		expect(result).toEqual({ docs: [{ id: 'doc-1', title: 'Old' }], totalDocs: 1 });
		expect(calls[0].op).toBe('find');
		expect(calls[0].args).toMatchObject({
			collection: 'posts',
			limit: 10,
			depth: 0,
			page: 1,
			overrideAccess: false,
			user,
			sort: [
				{ field: 'createdAt', direction: 'desc' },
				{ field: 'title', direction: 'asc' },
			],
			where: { title: { equals: 'Old' }, relations: { equals: 'user-1' } },
		});
		expect(calls[0].args.req).toEqual({ marker: 'req' });

		await expect(
			runTool(find, flexicms, { collection: 'posts', where: { evil: { equals: 1 } } }),
		).rejects.toThrow(/Unknown where field/);
		await expect(
			runTool(find, flexicms, { collection: 'posts', where: { title: { hack: 1 } } }),
		).rejects.toThrow(/Operator 'hack'/);
		await expect(
			runTool(find, flexicms, { collection: 'posts', where: { id: { equals: 'x' } } }),
		).rejects.toThrow(/system field/);
		await expect(
			runTool(find, flexicms, { collection: 'posts', sort: 'evil' }),
		).rejects.toThrow(/Sort field/);
		await expect(
			runTool(find, flexicms, { collection: 'posts', sort: 'createdAt desc' }),
		).resolves.toBeDefined();
		await expect(
			runTool(find, flexicms, { collection: 'posts', draft: true, locale: 'es' }),
		).resolves.toBeDefined();

		await runTool(find, flexicms, { collection: 'posts', depth: 2 });
		expect(calls.at(-1)?.args.depth).toBe(2);
	});

	it('content_findByID y content_getGlobal usan depth 0 por defecto', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({
			collections: ['posts'],
			globals: ['settings'],
			operations: ['findByID', 'getGlobal'],
		});
		await runTool(findTool(tools, 'content_findByID'), flexicms, {
			collection: 'posts',
			id: 'doc-1',
		});
		expect(calls[0].args.depth).toBe(0);
		await runTool(findTool(tools, 'content_getGlobal'), flexicms, { global: 'settings' });
		expect(calls[1].args.depth).toBe(0);
	});

	it('toModelOutput compacta resultados para el modelo sin tocar la salida de ejecución', async () => {
		const { flexicms } = makeFlexicms();
		const tools = contentTools({
			collections: ['posts'],
			globals: ['settings'],
			operations: ['find', 'findByID', 'create', 'update', 'updateGlobal'],
		});
		const runtime = { flexicms, req: {} as any, user: { id: 'admin-1' } };
		const sdk = (name: string) => findTool(tools, name).toSdkTool(runtime) as any;

		const find = sdk('content_find');
		expect(
			await find.toModelOutput({
				toolCallId: 'c1',
				input: { collection: 'posts' },
				output: {
					docs: [{ id: '1', title: 'Uno' }],
					totalDocs: 1,
					limit: 10,
					page: 1,
					totalPages: 1,
					hasNextPage: false,
					hasPrevPage: false,
					nextPage: null,
					prevPage: null,
					pagingCounter: 1,
				},
			}),
		).toEqual({
			type: 'json',
			value: {
				docs: [{ id: '1', title: 'Uno' }],
				totalDocs: 1,
				limit: 10,
				page: 1,
				totalPages: 1,
			},
		});
		expect(
			await find.toModelOutput({
				toolCallId: 'c2',
				input: { collection: 'posts' },
				output: 'texto truncado',
			}),
		).toEqual({ type: 'text', value: 'texto truncado' });

		expect(
			await sdk('content_create').toModelOutput({
				toolCallId: 'c3',
				input: { collection: 'posts', data: { title: 'Nuevo' } },
				output: { id: 'new-1', title: 'Nuevo', body: 'x'.repeat(1000) },
			}),
		).toEqual({ type: 'json', value: { created: true, collection: 'posts', id: 'new-1' } });
		expect(
			await sdk('content_update').toModelOutput({
				toolCallId: 'c4',
				input: { collection: 'posts', id: 'doc-1', changes: [{ path: 'title', value: 'X' }] },
				output: { id: 'doc-1', title: 'X', body: 'y'.repeat(1000) },
			}),
		).toEqual({ type: 'json', value: { updated: true, collection: 'posts', id: 'doc-1' } });
		expect(
			await sdk('content_updateGlobal').toModelOutput({
				toolCallId: 'c5',
				input: { global: 'settings', changes: [{ path: 'siteName', value: 'X' }] },
				output: { id: 'global-1', siteName: 'X', seo: { title: 'big' } },
			}),
		).toEqual({ type: 'json', value: { updated: true, global: 'settings' } });

		// La salida de ejecución (la que ve la UI) sigue siendo el documento completo.
		const executed = await runTool(findTool(tools, 'content_findByID'), flexicms, {
			collection: 'posts',
			id: 'doc-1',
		});
		expect(executed).toMatchObject({ id: 'doc-1', title: 'Old' });
	});

	it('content_findByID, content_count y content_getGlobal delegan con opciones seguras', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({
			collections: ['posts'],
			globals: ['settings'],
			operations: ['findByID', 'count', 'getGlobal'],
		});
		const user = { id: 'admin-1' };
		await runTool(
			findTool(tools, 'content_findByID'),
			flexicms,
			{ collection: 'posts', id: 'doc-1', depth: 1, draft: true, locale: 'en' },
			user,
		);
		expect(calls[0].args).toMatchObject({
			collection: 'posts',
			id: 'doc-1',
			depth: 1,
			draft: true,
			locale: 'en',
			overrideAccess: false,
			user,
		});

		await runTool(findTool(tools, 'content_count'), flexicms, { collection: 'posts', where: { title: { equals: 'Old' } } }, user);
		expect(calls[1].op).toBe('count');
		expect(calls[1].args).toMatchObject({
			collection: 'posts',
			where: { title: { equals: 'Old' } },
			overrideAccess: false,
			user,
		});

		await runTool(findTool(tools, 'content_getGlobal'), flexicms, { global: 'settings', depth: 0, locale: 'es' }, user);
		expect(calls[2].op).toBe('findGlobal');
		expect(calls[2].args).toMatchObject({
			slug: 'settings',
			depth: 0,
			locale: 'es',
			overrideAccess: false,
			user,
		});
	});

	it('content_count con draft usa find totalDocs y rechaza drafts si no están habilitados', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ collections: ['posts'], operations: ['count'] });
		const count = findTool(tools, 'content_count');
		await expect(
			runTool(count, flexicms, { collection: 'posts', draft: true }),
		).resolves.toEqual({ totalDocs: 1 });
		expect(calls[0].op).toBe('find');
		expect(calls[0].args.draft).toBe(true);

		const noDrafts = makeFlexicms({
			config: {
				collections: [{ slug: 'posts', fields: makeFields() }],
				globals: [],
			},
		});
		await expect(
			runTool(count, noDrafts.flexicms, { collection: 'posts', draft: true }),
		).rejects.toThrow(/Drafts is not enabled/);
	});
});

describe('contentTools: escrituras y changes por paths', () => {
	it('content_create valida data (sin sistema/join/ui/desconocidos) y crea con overrideAccess:false', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ collections: ['posts'], operations: ['create'] });
		const create = findTool(tools, 'content_create');
		const user = { id: 'admin-1' };
		await expect(
			runTool(create, flexicms, {
				collection: 'posts',
				data: { title: 'Nuevo', seo: { title: 'SEO' } },
			}, user),
		).resolves.toMatchObject({ id: 'new-1', title: 'Nuevo' });
		expect(calls[0].args).toMatchObject({
			collection: 'posts',
			data: { title: 'Nuevo', seo: { title: 'SEO' } },
			overrideAccess: false,
			user,
		});

		for (const bad of [
			{ id: 'x' },
			{ createdAt: 'now' },
			{ _status: 'published' },
			{ joined: { docs: [] } },
			{ help: 'x' },
			{ unknown: true },
			{ seo: { nope: true } },
		]) {
			await expect(
				runTool(create, flexicms, { collection: 'posts', data: bad }),
			).rejects.toThrow();
		}
		expect(calls).toHaveLength(1);
	});

	it('content_update fusiona grupos con nombre conservando hermanos y reemplaza contenedores', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ collections: ['posts'], operations: ['update'] });
		const update = findTool(tools, 'content_update');
		const user = { id: 'admin-1' };
		await runTool(
			update,
			flexicms,
			{
				collection: 'posts',
				id: 'doc-1',
				changes: [
					{ path: 'title', value: 'New title' },
					{ path: 'seo.title', value: 'New SEO' },
					{ path: 'gallery', value: [{ url: 'new-1' }, { url: 'new-2' }] },
					{ path: 'rich', value: null },
				],
			},
			user,
		);
		expect(calls[0].op).toBe('findByID');
		expect(calls[0].args).toMatchObject({
			collection: 'posts',
			id: 'doc-1',
			depth: 0,
			overrideAccess: false,
			user,
		});
		expect(calls[1].op).toBe('update');
		expect(calls[1].args.data).toEqual({
			title: 'New title',
			seo: { title: 'New SEO', description: 'Keep me' },
			gallery: [{ url: 'new-1' }, { url: 'new-2' }],
			rich: null,
		});
		expect(calls[1].args.data).not.toHaveProperty('id');
		expect(calls[1].args).toMatchObject({
			collection: 'posts',
			id: 'doc-1',
			overrideAccess: false,
			user,
		});
	});

	it('content_update rechaza paths inválidos, índices, sistema y límites sin escribir', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ collections: ['posts'], operations: ['update'] });
		const update = findTool(tools, 'content_update');
		const cases: Array<{ changes: any; error: RegExp }> = [
			{ changes: [{ path: 'seo.unknown', value: 1 }], error: /Unknown path/ },
			{ changes: [{ path: 'gallery.0.url', value: 'x' }], error: /numeric/ },
			{ changes: [{ path: 'gallery.url', value: 'x' }], error: /cannot descend/ },
			{ changes: [{ path: 'joined', value: 1 }], error: /non-editable|Unknown path/ },
			{ changes: [{ path: 'help', value: 1 }], error: /non-editable|Unknown path/ },
			{ changes: [{ path: 'id', value: 2 }], error: /system field/ },
			{ changes: [{ path: '_status', value: 'published' }], error: /system field/ },
			{ changes: [], error: /non-empty/ },
			{
				changes: Array.from({ length: 51 }, (_, index) => ({ path: 'title', value: `${index}` })),
				error: /cannot exceed 50/,
			},
		];
		for (const testCase of cases) {
			await expect(
				runTool(update, flexicms, { collection: 'posts', id: 'doc-1', changes: testCase.changes }),
			).rejects.toThrow(testCase.error);
		}
		expect(calls.filter((call) => call.op === 'update')).toHaveLength(0);
	});

	it('content_update no escribe si falta permiso de lectura o actualización', async () => {
		const deniedRead = makeFlexicms({
			async findByID(args: any) {
				deniedRead.calls.push({ op: 'findByID', args });
				const error: any = new Error('Not found');
				error.status = 404;
				throw error;
			},
		});
		const tools = contentTools({ collections: ['posts'], operations: ['update'] });
		const update = findTool(tools, 'content_update');
		await expect(
			runTool(update, deniedRead.flexicms, {
				collection: 'posts',
				id: 'doc-1',
				changes: [{ path: 'title', value: 'Hack' }],
			}),
		).rejects.toThrow(/Not found/);
		expect(deniedRead.calls.some((call) => call.op === 'update')).toBe(false);

		const deniedWrite = makeFlexicms({
			async update(args: any) {
				deniedWrite.calls.push({ op: 'update', args });
				const error: any = new Error('Forbidden');
				error.status = 403;
				throw error;
			},
		});
		await expect(
			runTool(update, deniedWrite.flexicms, {
				collection: 'posts',
				id: 'doc-1',
				changes: [{ path: 'title', value: 'Hack' }],
			}),
		).rejects.toThrow(/Forbidden/);
	});

	it('content_update maneja null para limpiar y omite paths no mencionados', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ collections: ['posts'], operations: ['update'] });
		const update = findTool(tools, 'content_update');
		await runTool(update, flexicms, {
			collection: 'posts',
			id: 'doc-1',
			changes: [{ path: 'seo.description', value: null }],
		});
		expect(calls.find((call) => call.op === 'update')!.args.data).toEqual({
			seo: { title: 'Old SEO', description: null },
		});
	});

	it('content_updateGlobal fusiona grupos con nombre y llama updateGlobal con overrideAccess:false', async () => {
		const { flexicms, calls } = makeFlexicms();
		const tools = contentTools({ globals: ['settings'], operations: ['updateGlobal'] });
		const updateGlobal = findTool(tools, 'content_updateGlobal');
		const user = { id: 'admin-1' };
		await runTool(
			updateGlobal,
			flexicms,
			{
				global: 'settings',
				changes: [
					{ path: 'siteName', value: 'New site' },
					{ path: 'seo.title', value: 'New global SEO' },
				],
			},
			user,
		);
		expect(calls[0].op).toBe('findGlobal');
		expect(calls[1].op).toBe('updateGlobal');
		expect(calls[1].args).toMatchObject({
			slug: 'settings',
			data: {
				siteName: 'New site',
				seo: { title: 'New global SEO', description: 'Keep global' },
			},
			overrideAccess: false,
			user,
		});
	});
});
