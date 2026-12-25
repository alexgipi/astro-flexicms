import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createContentTools, resolveFlexiTools } from '@flexicms/ai/server';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * agent-flows R6.1–R6.4/R7.4: batch explícito contra la Local API real con
 * adapter memory: rollback transaccional conjunto y degradación
 * stop-on-first-error cuando el adapter no soporta transacciones.
 */
function config(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'agent-flows-batch',
		db,
		collections: [
			{
				slug: 'tags',
				fields: [
					{ name: 'name', type: 'text', required: true },
					{ name: 'slug', type: 'text', unique: true },
				],
			},
		],
		globals: [],
	} as FlexiCmsConfig;
}

async function setup(degrade = false) {
	const db = new MemoryDatabase();
	if (degrade) {
		(db as any).transaction = undefined;
		(db as any).beginTransaction = undefined;
		(db as any).commitTransaction = undefined;
		(db as any).rollbackTransaction = undefined;
		(db as any).transactionAdapter = undefined;
	}
	const cfg = config(db);
	const flexicms = createFlexicms(cfg);
	const changes: Array<{ collection?: string; global?: string }> = [];
	const tools = createContentTools({
		config: cfg,
		options: { write: true, delete: true },
	});
	const run = async (name: string, input: Record<string, unknown>) => {
		const resolved = resolveFlexiTools({ [name]: tools[name] }, {
			flexicms,
			user: { id: 'u1' },
			req: { marker: 'req' } as never,
			source: 'admin-chat',
			markChanged: (target) => changes.push(target),
		})!;
		return (resolved[name] as any).execute(input, { toolCallId: 'call-1', messages: [] });
	};
	return { db, flexicms, run, changes };
}

describe('agent-flows R6: batch transaccional con Local API real', () => {
	it('un doc inválido hace rollback de todo el lote (all-or-nothing)', async () => {
		const { flexicms, run, changes } = await setup();
		await expect(
			run('content_createMany', {
				collection: 'tags',
				docs: [
					{ name: 'alpha', slug: 'alpha' },
					{ slug: 'gamma' },
				],
			}),
		).rejects.toThrow(/obligatorio/);
		const tags = await flexicms.find({ collection: 'tags', limit: 100, depth: 0 });
		expect(tags.docs).toHaveLength(0);
		expect(changes).toEqual([]);
	});

	it('sin transacción degrada stop-on-first-error y reporta parcial + failed', async () => {
		const { flexicms, run, changes } = await setup(true);
		const output = await run('content_createMany', {
			collection: 'tags',
			docs: [
				{ name: 'alpha', slug: 'alpha' },
				{ slug: 'gamma' },
			],
		});
		expect(output).toMatchObject({
			created: [{ id: expect.any(String), name: 'alpha', slug: 'alpha' }],
			failed: { index: 1, error: expect.stringMatching(/obligatorio/) },
		});
		const tags = await flexicms.find({ collection: 'tags', limit: 100, depth: 0 });
		expect(tags.docs.map((doc) => (doc as Record<string, unknown>).name)).toEqual(['alpha']);
		expect(changes).toEqual([{ collection: 'tags' }]);
	});

	it('updateMany y deleteMany funcionan en lote con aprobación única (transaccional)', async () => {
		const { flexicms, run } = await setup();
		const created = await flexicms.create({
			collection: 'tags',
			data: { name: 'beta', slug: 'beta' },
		});
		const created2 = await flexicms.create({
			collection: 'tags',
			data: { name: 'gamma', slug: 'gamma' },
		});
		const updated = await run('content_updateMany', {
			collection: 'tags',
			updates: [
				{ id: String(created.id), data: { name: 'x-beta' } },
				{ id: String(created2.id), data: { name: 'x-gamma' } },
			],
		});
		expect(updated.updated).toHaveLength(2);
		const deleted = await run('content_deleteMany', {
			collection: 'tags',
			ids: [String(created.id), String(created2.id)],
		});
		expect(deleted.deleted).toHaveLength(2);
		expect((await flexicms.find({ collection: 'tags', limit: 100, depth: 0 })).docs).toHaveLength(0);
	});
});
