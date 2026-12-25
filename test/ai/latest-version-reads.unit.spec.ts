import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createContentTools, resolveFlexiTools } from '@flexicms/ai/server';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * Regresión: las lecturas del asistente sobre colecciones con Drafts deben
 * leer la última versión (snapshot draft/autosave), no solo la publicada.
 */
function config(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'ai-latest-version-reads',
		db,
		collections: [
			{
				slug: 'pages',
				labels: { singular: 'Page', plural: 'Pages' },
				admin: { useAsTitle: 'title' },
				versions: { drafts: { autosave: true } },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text' },
					{ name: 'body', type: 'textarea' },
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
	const tools = createContentTools({ config: cfg });
	const run = async (name: string, input: Record<string, unknown>) => {
		const resolved = resolveFlexiTools({ [name]: tools[name] }, {
			flexicms,
			user: { id: 'u1' },
			req: { marker: 'req' } as never,
			source: 'admin-chat',
		})!;
		return (resolved[name] as any).execute(input, { toolCallId: 'call-1', messages: [] });
	};

	const page = await flexicms.create({
		collection: 'pages',
		data: { title: 'Saco térmico de semillas', slug: 'hola', body: 'Viejo' },
		draft: true,
	});
	const id = String(page.id);
	await flexicms.update({
		collection: 'pages',
		id,
		data: { _status: 'published' },
		draft: true,
	});
	// Autosave draft más reciente: la fila base sigue publicada con el título viejo.
	await flexicms.update({
		collection: 'pages',
		id,
		data: { title: 'La sucesión de Fibonacci' },
		draft: true,
		autosave: true,
	});
	return { flexicms, run, id };
}

describe('contentTools: lecturas sobre la última versión (Drafts)', () => {
	it('content_find y content_findByID leen el último draft/autosave por defecto', async () => {
		const { flexicms, run, id } = await setup();

		const list = await run('content_find', { collection: 'pages' });
		expect(list.docs).toHaveLength(1);
		expect(list.docs[0].title).toBe('La sucesión de Fibonacci');

		const filtered = await run('content_find', {
			collection: 'pages',
			where: { title: { equals: 'La sucesión de Fibonacci' } },
		});
		expect(filtered.docs).toHaveLength(1);

		const byId = await run('content_findByID', { collection: 'pages', id });
		expect(byId.title).toBe('La sucesión de Fibonacci');

		const published = await flexicms.findByID({ collection: 'pages', id });
		expect(published?.title).toBe('Saco térmico de semillas');
	});

	it('draft: false permite leer explícitamente la versión publicada', async () => {
		const { run } = await setup();
		const result = await run('content_find', { collection: 'pages', draft: false });
		expect(result.docs[0].title).toBe('Saco térmico de semillas');
	});
});
