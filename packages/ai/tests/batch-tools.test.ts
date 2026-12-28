import { describe, expect, it } from 'vitest';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
	MAX_BATCH_DOCS,
	createContentTools,
	resolveContentToolsOptions,
	resolveFlexiTools,
	runBatchWrite,
} from '../src/server/index';

function makeConfig(): FlexiCmsConfig {
	return {
		collections: [
			{
				slug: 'tags',
				fields: [
					{ name: 'name', type: 'text', required: true },
					{ name: 'slug', type: 'text' },
				],
				versions: { drafts: { autosave: true } },
			},
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

function makeFlexicms() {
	const calls: Array<{ op: string; args: any }> = [];
	let createdCount = 0;
	const flexicms: any = {
		config: makeConfig(),
		db: {},
		async find() {
			calls.push({ op: 'find', args: {} });
			return { docs: [] };
		},
		async findByID(args: any) {
			calls.push({ op: 'findByID', args });
			return { id: args.id, name: 'Actual', _status: 'draft' };
		},
		async create(args: any) {
			calls.push({ op: 'create', args });
			createdCount += 1;
			return { id: `new-${createdCount}`, ...args.data };
		},
		async update(args: any) {
			calls.push({ op: 'update', args });
			return { id: args.id, ...args.data };
		},
		async delete(args: any) {
			calls.push({ op: 'delete', args });
			return { id: args.id };
		},
	};
	return { flexicms, calls };
}

function batchTools(flexicms: any, options: Record<string, unknown> = { write: true, delete: true }) {
	const changes: Array<{ collection?: string; global?: string }> = [];
	const tools = createContentTools({ config: makeConfig(), options: options as any });
	const run = async (name: string, input: Record<string, unknown>) => {
		const resolved = resolveFlexiTools({ [name]: tools[name] }, {
			flexicms,
			req: { marker: 'req' } as never,
			user: { id: 'u1' },
			source: 'admin-chat',
			markChanged: (target) => changes.push(target),
		})!;
		return {
			output: await (resolved[name] as any).execute(input, {
				toolCallId: 'call-1',
				messages: [],
			}),
			resolved: resolved[name] as any,
			definition: tools[name] as any,
		};
	};
	return { tools, run, changes };
}

describe('agent-flows R6: batch explícito', () => {
	it('expone las 3 batch tools opt-in, con aprobación única, límites y sin where', () => {
		const { flexicms } = makeFlexicms();
		expect(MAX_BATCH_DOCS).toBe(25);
		expect(
			resolveContentToolsOptions({ write: true }, makeConfig()),
		).toMatchObject({ write: true, delete: false });
		const readWrite = createContentTools({
			config: makeConfig(),
			options: { write: true },
		});
		expect(readWrite.content_updateMany).toBeDefined();
		expect(readWrite.content_deleteMany).toBeUndefined();
		const { tools } = batchTools(flexicms);
		for (const name of ['content_createMany', 'content_updateMany', 'content_deleteMany']) {
			expect((tools[name] as any).needsApproval).toBe(true);
		}
		const createMany = tools.content_createMany as any;
		expect(createMany.inputSchema.safeParse({ collection: 'tags', docs: [] }).success).toBe(false);
		expect(
			createMany.inputSchema.safeParse({
				collection: 'tags',
				docs: Array.from({ length: MAX_BATCH_DOCS + 1 }, (_, i) => ({ name: `n${i}` })),
			}).success,
		).toBe(false);
		expect(
			createMany.inputSchema.safeParse({
				collection: 'tags',
				docs: [{ name: 'a' }],
				where: { id: { equals: 'x' } },
			}).success,
		).toBe(false);
		const deleteMany = tools.content_deleteMany as any;
		expect(
			deleteMany.inputSchema.safeParse({ collection: 'tags', ids: ['a'], where: {} }).success,
		).toBe(false);
		const updateMany = tools.content_updateMany as any;
		expect(
			updateMany.inputSchema.safeParse({
				collection: 'tags',
				updates: [{ id: 'a', data: { name: 'x' } }],
				where: {},
			}).success,
		).toBe(false);
	});

	it('createMany/updateMany/deleteMany validan por doc, marcan cambios y compactan toModelOutput', async () => {
		const { flexicms, calls } = makeFlexicms();
		const { run, changes } = batchTools(flexicms);
		const created = await run('content_createMany', {
			collection: 'tags',
			docs: [
				{ name: 'beta', slug: 'beta' },
				{ name: 'gamma', slug: 'gamma' },
			],
		});
		expect(created.output).toMatchObject({
			created: [{ id: 'new-1' }, { id: 'new-2' }],
		});
		expect(changes).toEqual([{ collection: 'tags' }]);
		const createCalls = calls.filter((call) => call.op === 'create');
		expect(createCalls).toHaveLength(2);
		expect(createCalls[0].args).toMatchObject({
			collection: 'tags',
			data: { name: 'beta', slug: 'beta' },
			overrideAccess: false,
			user: { id: 'u1' },
			req: { marker: 'req' },
		});
		const createdModel = await created.resolved.toModelOutput({
			toolCallId: 'c1',
			input: { collection: 'tags', docs: [] },
			output: created.output,
		});
		expect(createdModel).toEqual({
			type: 'json',
			value: { created: 2, ids: ['new-1', 'new-2'] },
		});

		const updated = await run('content_updateMany', {
			collection: 'tags',
			updates: [
				{ id: 'a', data: { name: 'x' } },
				{ id: 'b', data: { name: 'y' } },
			],
			autosave: true,
		});
		const updateCalls = calls.filter((call) => call.op === 'update');
		expect(updateCalls).toHaveLength(2);
		for (const call of updateCalls) {
			expect(call.args.overrideLock).toBe(false);
			expect(call.args.autosave).toBe(true);
			expect(call.args.overrideAccess).toBe(false);
		}
		const updatedModel = await updated.resolved.toModelOutput({
			toolCallId: 'c2',
			input: { collection: 'tags', updates: [] },
			output: updated.output,
		});
		expect(updatedModel).toEqual({ type: 'json', value: { updated: 2 } });

		const published = await run('content_updateMany', {
			collection: 'tags',
			updates: [
				{ id: 'a', data: {} },
				{ id: 'b', data: {} },
			],
			status: 'published',
		});
		const publishCalls = calls.filter((call) => call.op === 'update').slice(-2);
		expect(publishCalls).toHaveLength(2);
		for (const call of publishCalls) {
			expect(call.args).toMatchObject({
				collection: 'tags',
				data: { _status: 'published' },
				draft: true,
				overrideLock: false,
				overrideAccess: false,
			});
		}
		const publishedModel = await published.resolved.toModelOutput({
			toolCallId: 'c2b',
			input: { collection: 'tags', updates: [], status: 'published' },
			output: published.output,
		});
		expect(publishedModel).toEqual({
			type: 'json',
			value: { updated: 2, status: 'published' },
		});

		const deleted = await run('content_deleteMany', {
			collection: 'tags',
			ids: ['a', 'b'],
		});
		const deleteCalls = calls.filter((call) => call.op === 'delete');
		expect(deleteCalls).toHaveLength(2);
		for (const call of deleteCalls) {
			expect(call.args.overrideLock).toBe(false);
		}
		const deletedModel = await deleted.resolved.toModelOutput({
			toolCallId: 'c3',
			input: { collection: 'tags', ids: [] },
			output: deleted.output,
		});
		expect(deletedModel).toEqual({
			type: 'json',
			value: { deleted: 2, ids: ['a', 'b'] },
		});
	});

	it('valida data por doc antes de escribir y autosave/draft según config', async () => {
		const { flexicms, calls } = makeFlexicms();
		const { run } = batchTools(flexicms);
		await expect(
			run('content_createMany', {
				collection: 'tags',
				docs: [{ name: 'ok' }, { name: 'bad', nope: true }],
			}),
		).rejects.toThrow(/docs\.1: unknown field/);
		expect(calls.filter((call) => call.op === 'create')).toEqual([]);

		await expect(
			run('content_updateMany', {
				collection: 'tags',
				updates: [{ id: 'a', data: { nope: true } }],
			}),
		).rejects.toThrow(/updates\.0\.data: unknown field/);
		expect(calls.filter((call) => call.op === 'update')).toEqual([]);

		// drafts autosave enabled; autosave false works; no drafts rejects autosave.
		const noDraftsConfig = {
			collections: [{ slug: 'tags', fields: [{ name: 'name', type: 'text' }] }],
			globals: [],
		} as unknown as FlexiCmsConfig;
		const noDraftsFlexicms = { ...flexicms, config: noDraftsConfig };
		const noDraftsTools = createContentTools({
			config: noDraftsConfig,
			options: { write: true },
		});
		const resolved = resolveFlexiTools({ content_updateMany: noDraftsTools.content_updateMany }, {
			flexicms: noDraftsFlexicms,
			user: { id: 'u1' },
		})!;
		await expect(
			(resolved.content_updateMany as any).execute(
				{ collection: 'tags', updates: [{ id: 'a', data: { name: 'x' } }], autosave: true },
				{ toolCallId: 'c1', messages: [] },
			),
		).rejects.toThrow(/Autosave is not enabled/);
		await expect(
			(resolved.content_updateMany as any).execute(
				{ collection: 'tags', updates: [{ id: 'a', data: {} }], status: 'published' },
				{ toolCallId: 'c1', messages: [] },
			),
		).rejects.toThrow(/Status can only be set when Drafts is enabled/);
	});

	it('degrada a stop-on-first-error devolviendo el parcial y el fallo seguro', async () => {
		const { flexicms, calls } = makeFlexicms();
		let count = 0;
		flexicms.create = async (args: any) => {
			calls.push({ op: 'create', args });
			count += 1;
			if (count === 2) {
				const error = new Error('validation failed') as Error & {
					status?: number;
					errors?: Array<{ field: string; message: string }>;
				};
				error.status = 400;
				error.errors = [{ field: 'name', message: 'El campo Nombre es obligatorio' }];
				throw error;
			}
			return { id: `new-${count}`, ...args.data };
		};
		const { run, changes } = batchTools(flexicms);
		const result = await run('content_createMany', {
			collection: 'tags',
			docs: [{ name: 'beta' }, { name: 'gamma' }],
		});
		expect(result.output).toEqual({
			created: [{ id: 'new-1', name: 'beta' }],
			failed: {
				index: 1,
				error: 'name: El campo Nombre es obligatorio',
			},
			collection: { slug: 'tags', slugField: 'slug' },
		});
		expect(changes).toEqual([{ collection: 'tags' }]);
		const modelOut = await result.resolved.toModelOutput({
			toolCallId: 'c1',
			input: { collection: 'tags', docs: [] },
			output: result.output,
		});
		expect(modelOut).toEqual({
			type: 'json',
			value: {
				created: 1,
				ids: ['new-1'],
				failed: { index: 1, error: 'name: El campo Nombre es obligatorio' },
			},
		});
	});

	it('runBatchWrite reutilizable: transacción compartida o degradación sin adapter transaccional', async () => {
		const seenReqs: any[] = [];
		const rollback: string[] = [];
		const fakeTxFlexicms = {
			db: {
				async beginTransaction() {
					return 'tx-1';
				},
				async commitTransaction() {},
				async rollbackTransaction(id: string) {
					rollback.push(id);
				},
				transactionAdapter() {
					return {
						async beginTransaction() {
							return null;
						},
					};
				},
			},
		} as any;
		const ok = await runBatchWrite({
			flexicms: fakeTxFlexicms,
			items: ['a', 'b'],
			run: async (item, index, req) => {
				seenReqs.push({ item, index, transactionID: (req as any).transactionID });
				return item.toUpperCase();
			},
		});
		expect(ok).toEqual({ ok: true, results: ['A', 'B'] });
		expect(seenReqs).toEqual([
			{ item: 'a', index: 0, transactionID: 'tx-1' },
			{ item: 'b', index: 1, transactionID: 'tx-1' },
		]);

		await expect(
			runBatchWrite({
				flexicms: fakeTxFlexicms,
				items: ['a', 'b'],
				run: async (item) => {
					if (item === 'b') throw new Error('boom');
					return item;
				},
			}),
		).rejects.toThrow('boom');
		expect(rollback).toEqual(['tx-1']);

		const degraded = await runBatchWrite({
			flexicms: { db: {} } as any,
			items: ['a', 'b', 'c'],
			run: async (item) => {
				if (item === 'b') throw new Error('fallo controlado');
				return item;
			},
		});
		expect(degraded).toEqual({
			ok: false,
			results: ['a'],
			failed: { index: 1, error: 'fallo controlado' },
			degraded: true,
		});
	});
});
