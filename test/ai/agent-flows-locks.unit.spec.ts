import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import { acquireLock } from '@flexicms/core/locks';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createContentTools, resolveFlexiTools } from '@flexicms/ai/server';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * agent-flows R4.5/R7.3: las tools de escritura pasan `overrideLock: false` a
 * la Local API real; un lock ajeno devuelve 423 visible al modelo y el lock
 * propio nunca bloquea (semántica `enforceDocumentLock`).
 */
function makeConfig(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'agent-flows-locks',
		db,
		collections: [
			{
				slug: 'posts',
				fields: [{ name: 'title', type: 'text' }],
			},
		],
		globals: [
			{
				slug: 'site',
				label: 'Site',
				fields: [{ name: 'title', type: 'text' }],
			},
		],
	} as FlexiCmsConfig;
}

async function setup() {
	const db = new MemoryDatabase();
	const config = makeConfig(db);
	const flexicms = createFlexicms(config);
	const post = await flexicms.create({ collection: 'posts', data: { title: 'Original' } });
	await flexicms.updateGlobal({ slug: 'site', data: { title: 'Original' } });
	const tools = createContentTools({
		config,
		options: { read: true, write: true, delete: true },
	});
	const run = async (
		name: string,
		input: Record<string, unknown>,
		user: Record<string, unknown>,
	) => {
		const resolved = resolveFlexiTools({ [name]: tools[name] }, {
			flexicms,
			user,
			req: { marker: 'req' } as never,
			source: 'admin-chat',
		})!;
		return (resolved[name] as any).execute(input, { toolCallId: 'call-1', messages: [] });
	};
	return { db, flexicms, tools, postId: post.id as string, run };
}

const alice = { id: 'u-alice' };
const bob = { id: 'u-bob' };

describe('agent-flows R4.5: locks en tools de escritura', () => {
	it('update/delete/updateGlobal con lock ajeno fallan con 423 seguro y no escriben', async () => {
		const { db, flexicms, postId, run } = await setup();
		await acquireLock(db, { slug: 'posts', docId: postId, user: bob, duration: 300 });
		await acquireLock(db, { slug: 'site', docId: null, user: bob, duration: 300 });

		await expect(
			run('content_update', { collection: 'posts', id: postId, data: { title: 'Hacked' } }, alice),
		).rejects.toThrow(/locked by user u-bob/);
		await expect(
			run('content_delete', { collection: 'posts', id: postId }, alice),
		).rejects.toThrow(/locked by user u-bob/);
		await expect(
			run('content_updateGlobal', { slug: 'site', data: { title: 'Hacked' } }, alice),
		).rejects.toThrow(/locked by user u-bob/);

		expect(await db.get('posts', postId)).toMatchObject({ title: 'Original' });
		expect((await flexicms.findGlobal({ slug: 'site' })) as Record<string, unknown>).toMatchObject({
			title: 'Original',
		});
	});

	it('con lock propio las escrituras pasan', async () => {
		const { db, postId, run } = await setup();
		await acquireLock(db, { slug: 'posts', docId: postId, user: alice, duration: 300 });
		await acquireLock(db, { slug: 'site', docId: null, user: alice, duration: 300 });

		await expect(
			run('content_update', { collection: 'posts', id: postId, data: { title: 'Own' } }, alice),
		).resolves.toMatchObject({ title: 'Own' });
		await expect(
			run('content_updateGlobal', { slug: 'site', data: { title: 'Own global' } }, alice),
		).resolves.toMatchObject({ title: 'Own global' });
		await expect(
			run('content_delete', { collection: 'posts', id: postId }, alice),
		).resolves.toBeDefined();
	});
});
