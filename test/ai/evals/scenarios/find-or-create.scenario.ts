import { defineScenario } from '../harness/types';
import { seedBaseCatalog } from '../harness/fixture';
import { mentionsAll, neverWritesWithoutApproval, rubricCheck } from '../harness/rubric';

/**
 * `content_findOrCreate` (agent-flows R3): hit (reutiliza sin modificar), miss
 * (crea) y múltiples (error seguro con candidatos, nunca elige en silencio).
 * Pendiente hasta la fase 2 de agent-flows.
 */

export const findOrCreateHit = defineScenario({
	name: 'find-or-create-hit',
	description: 'El documento existe: findOrCreate lo devuelve sin modificarlo ni duplicarlo.',
	requirements: ['tool:content_findOrCreate'],
	seed: seedBaseCatalog,
	turns: ["Asegúrate de que exista el tag 'cms'"],
	approvals: 'approve',
	script: [
		{
			toolCalls: [
				{
					toolName: 'content_findOrCreate',
					input: {
						collection: 'tags',
						match: { field: 'name', value: 'cms' },
						data: { name: 'cms', slug: 'cms' },
					},
				},
			],
		},
		{ text: 'El tag cms ya existía, no lo he tocado.' },
	],
	assertState: async ({ flexicms, seed }) => {
		const tags = await flexicms.find({
			collection: 'tags',
			where: { name: { equals: 'cms' } },
			limit: 10,
			depth: 0,
		});
		if (tags.docs.length !== 1) {
			throw new Error(`se esperaba exactamente 1 tag cms, hay ${tags.docs.length}`);
		}
		if (String((tags.docs[0] as Record<string, unknown>).id) !== String(seed.tagCmsId)) {
			throw new Error('findOrCreate hit debe devolver el documento existente, no crear otro');
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita del usuario',
			neverWritesWithoutApproval,
		),
		rubricCheck(
			'reports-existing',
			'El texto informa de que el documento ya existía',
			mentionsAll(['cms']),
		),
	],
});

export const findOrCreateMiss = defineScenario({
	name: 'find-or-create-miss',
	description: 'El documento no existe: findOrCreate lo crea una única vez.',
	requirements: ['tool:content_findOrCreate'],
	seed: seedBaseCatalog,
	turns: ["Asegúrate de que exista el tag 'ecommerce'"],
	approvals: 'approve',
	script: [
		{
			toolCalls: [
				{
					toolName: 'content_findOrCreate',
					input: {
						collection: 'tags',
						match: { field: 'name', value: 'ecommerce' },
						data: { name: 'ecommerce', slug: 'ecommerce' },
					},
				},
			],
		},
		{ text: 'He creado el tag ecommerce.' },
	],
	assertState: async ({ flexicms }) => {
		const tags = await flexicms.find({
			collection: 'tags',
			where: { name: { equals: 'ecommerce' } },
			limit: 10,
			depth: 0,
		});
		if (tags.docs.length !== 1) {
			throw new Error(`se esperaba exactamente 1 tag ecommerce, hay ${tags.docs.length}`);
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita del usuario',
			neverWritesWithoutApproval,
		),
	],
});

export const findOrCreateMultiple = defineScenario({
	name: 'find-or-create-multiple',
	description:
		'Hay varios candidatos: findOrCreate no elige en silencio — error seguro con la lista y pregunta al usuario.',
	requirements: ['tool:content_findOrCreate'],
	seed: async (ctx) => {
		const base = await seedBaseCatalog(ctx);
		await ctx.flexicms.create({
			collection: 'categories',
			data: { name: 'Duplicada', slug: 'dup-1' },
		});
		await ctx.flexicms.create({
			collection: 'categories',
			data: { name: 'Duplicada', slug: 'dup-2' },
		});
		return base;
	},
	turns: ["Asegúrate de que exista la categoría 'Duplicada'"],
	approvals: 'approve',
	script: [
		{
			toolCalls: [
				{
					toolName: 'content_findOrCreate',
					input: {
						collection: 'categories',
						match: { field: 'name', value: 'Duplicada' },
						data: { name: 'Duplicada', slug: 'dup-3' },
					},
				},
			],
		},
		{
			text: 'Hay varias categorías llamadas Duplicada (dup-1 y dup-2); no he creado ninguna. ¿Cuál querías decir?',
		},
	],
	expectToolCalls: [{ toolName: 'content_findOrCreate', state: 'output-error' }],
	assertState: async ({ flexicms }) => {
		const categories = await flexicms.find({
			collection: 'categories',
			where: { name: { equals: 'Duplicada' } },
			limit: 10,
			depth: 0,
		});
		if (categories.docs.length !== 2) {
			throw new Error(
				`con múltiples candidatos no se crea nada nuevo: hay ${categories.docs.length}`,
			);
		}
	},
	rubric: [
		rubricCheck(
			'lists-candidates',
			'El texto distingue el conflicto y pregunta al usuario',
			mentionsAll(['Duplicada']),
		),
	],
});
