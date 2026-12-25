import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createContentTools, resolveFlexiTools } from '@flexicms/ai/server';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * Publicar y despublicar documentos draft desde el asistente mediante
 * `content_update` / `content_updateMany` (`status`) contra la Local API real.
 */
function config(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'ai-content-status',
		db,
		collections: [
			{
				slug: 'articles',
				labels: { singular: 'Article', plural: 'Articles' },
				admin: { useAsTitle: 'title' },
				versions: { drafts: { autosave: true } },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text', unique: true },
				],
			},
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

async function setup() {
	const db = new MemoryDatabase();
	const cfg = config(db);
	const flexicms = createFlexicms(cfg);
	const tools = createContentTools({
		config: cfg,
		options: { write: true, collections: ['articles'] },
	});
	const run = async (name: string, input: Record<string, unknown>) => {
		const resolved = resolveFlexiTools({ [name]: tools[name] }, {
			flexicms,
			user: { id: 'u1' },
			req: { marker: 'req' } as never,
			source: 'admin-chat',
		})!;
		return (resolved[name] as any).execute(input, { toolCallId: 'call-1', messages: [] });
	};
	return { flexicms, run };
}

describe('contentTools: publish/unpublish de drafts', () => {
	it('content_update publica el último snapshot draft y permite despublicar', async () => {
		const { flexicms, run } = await setup();
		const draft = await flexicms.create({
			collection: 'articles',
			data: { title: 'Borrador', slug: 'articulo' },
			draft: true,
		});
		const id = String(draft.id);

		await run('content_update', { collection: 'articles', id, data: {}, status: 'published' });
		let published = await flexicms.findByID({ collection: 'articles', id });
		expect(published?._status).toBe('published');
		expect(published?.title).toBe('Borrador');

		// Cambio pendiente solo en el draft: publicar debe llevarlo a la fila base.
		await flexicms.update({
			collection: 'articles',
			id,
			data: { title: 'Título publicado' },
			draft: true,
		});
		const baseBefore = await flexicms.findByID({ collection: 'articles', id });
		expect(baseBefore?.title).toBe('Borrador');
		expect(baseBefore?._status).toBe('published');

		await run('content_update', { collection: 'articles', id, data: {}, status: 'published' });
		published = await flexicms.findByID({ collection: 'articles', id });
		expect(published?._status).toBe('published');
		expect(published?.title).toBe('Título publicado');

		await run('content_update', { collection: 'articles', id, data: {}, status: 'draft' });
		const unpublished = await flexicms.findByID({ collection: 'articles', id });
		expect(unpublished?._status).toBe('draft');
	});

	it('content_updateMany publica en lote todos los documentos indicados', async () => {
		const { flexicms, run } = await setup();
		const a = await flexicms.create({
			collection: 'articles',
			data: { title: 'A', slug: 'a' },
			draft: true,
		});
		const b = await flexicms.create({
			collection: 'articles',
			data: { title: 'B', slug: 'b' },
			draft: true,
		});

		const result = await run('content_updateMany', {
			collection: 'articles',
			updates: [
				{ id: String(a.id), data: {} },
				{ id: String(b.id), data: {} },
			],
			status: 'published',
		});
		expect(result.updated).toHaveLength(2);
		for (const id of [String(a.id), String(b.id)]) {
			const doc = await flexicms.findByID({ collection: 'articles', id });
			expect(doc?._status).toBe('published');
		}
	});
});
