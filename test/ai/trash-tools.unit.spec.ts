import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createContentTools, resolveFlexiTools } from '@flexicms/ai/server';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * Tools de IA sobre trash contra la Local API real (adapter memory):
 * content_describe expone trash, content_count separa activos/trashed,
 * content_findTrash lista solo la papelera y restore/restoreMany/emptyTrash/
 * permanent delete ejecutan la operación real.
 */
function makeConfig(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'ai-trash-tools',
		db,
		collections: [
			{
				slug: 'products',
				trash: true,
				admin: { useAsTitle: 'title' },
				fields: [{ name: 'title', type: 'text', required: true }],
			},
			{
				slug: 'posts',
				admin: { useAsTitle: 'title' },
				fields: [{ name: 'title', type: 'text', required: true }],
			},
		],
		globals: [],
	} as FlexiCmsConfig;
}

function setup() {
	const db = new MemoryDatabase();
	const cfg = makeConfig(db);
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
	const createProduct = (title: string) =>
		flexicms.create({ collection: 'products', data: { title } });
	const trashProduct = (id: string | number) =>
		flexicms.delete({ collection: 'products', id: id as string });
	return { db, flexicms, run, changes, createProduct, trashProduct };
}

describe('contentTools: trash contra Local API real', () => {
	it('content_describe expone trash solo en products y content_count devuelve ambos contadores', async () => {
		const { run, createProduct, trashProduct } = setup();
		const a = await createProduct('A');
		await createProduct('B');
		await trashProduct(String(a.id));

		const schema = await run('content_describe', {});
		const products = schema.collections.find((entry: any) => entry.slug === 'products');
		const posts = schema.collections.find((entry: any) => entry.slug === 'posts');
		expect(products.trash).toBe(true);
		expect(posts.trash).toBeUndefined();

		expect(await run('content_count', { collection: 'products' })).toEqual({
			totalDocs: 1,
			trashedDocs: 1,
		});
		expect(await run('content_count', { collection: 'posts' })).toEqual({ totalDocs: 0 });

		const trash = await run('content_findTrash', { collection: 'products' });
		expect(trash.totalDocs).toBe(1);
		expect(trash.docs.map((doc: any) => doc.title)).toEqual(['A']);
		expect(trash.docs[0].deletedAt).toBeTruthy();

		const live = await run('content_find', { collection: 'products' });
		expect(live.docs.map((doc: any) => doc.title)).toEqual(['B']);
	});

	it('content_restore y content_restoreMany sacan documentos de la papelera y marcan cambios', async () => {
		const { run, changes, createProduct, trashProduct } = setup();
		const a = await createProduct('A');
		const b = await createProduct('B');
		const c = await createProduct('C');
		await trashProduct(String(a.id));
		await trashProduct(String(b.id));
		await trashProduct(String(c.id));

		const restored = await run('content_restore', { collection: 'products', id: String(a.id) });
		expect(restored.id).toBe(String(a.id));
		expect(restored.deletedAt ?? null).toBeNull();
		expect(await run('content_count', { collection: 'products' })).toEqual({
			totalDocs: 1,
			trashedDocs: 2,
		});

		const many = await run('content_restoreMany', {
			collection: 'products',
			ids: [String(b.id), String(c.id)],
		});
		expect(many.restored).toHaveLength(2);
		expect(await run('content_count', { collection: 'products' })).toEqual({
			totalDocs: 3,
			trashedDocs: 0,
		});
		expect(changes).toEqual([
			{ collection: 'products' },
			{ collection: 'products' },
		]);
	});

	it('content_emptyTrash borra definitivamente solo la papelera', async () => {
		const { run, changes, createProduct, trashProduct } = setup();
		const a = await createProduct('A');
		const b = await createProduct('B');
		const c = await createProduct('C');
		await trashProduct(String(a.id));
		await trashProduct(String(b.id));

		const output = await run('content_emptyTrash', { collection: 'products' });
		expect(output.deleted.sort()).toEqual([String(a.id), String(b.id)].sort());
		expect(output.errors).toBeUndefined();
		expect(await run('content_count', { collection: 'products' })).toEqual({
			totalDocs: 1,
			trashedDocs: 0,
		});
		const live = await run('content_find', { collection: 'products' });
		expect(live.docs.map((doc: any) => doc.id)).toEqual([String(c.id)]);
		expect(changes).toEqual([{ collection: 'products' }]);
	});

	it('content_delete mueve a papelera por defecto y con permanent:true borra definitivamente', async () => {
		const { run, createProduct } = setup();
		const a = await createProduct('A');
		const b = await createProduct('B');

		await run('content_delete', { collection: 'products', id: String(a.id) });
		expect(await run('content_count', { collection: 'products' })).toEqual({
			totalDocs: 1,
			trashedDocs: 1,
		});

		await run('content_delete', { collection: 'products', id: String(b.id), permanent: true });
		expect(await run('content_count', { collection: 'products' })).toEqual({
			totalDocs: 0,
			trashedDocs: 1,
		});
		const trash = await run('content_findTrash', { collection: 'products' });
		expect(trash.docs.map((doc: any) => doc.id)).toEqual([String(a.id)]);
	});
});
