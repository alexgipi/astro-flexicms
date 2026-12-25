import { defineScenario } from '../harness/types';
import { seedBaseCatalog, seedDoc } from '../harness/fixture';
import { mentionsAll, neverWritesWithoutApproval, rubricCheck } from '../harness/rubric';

/**
 * Batch explícito (agent-flows R6): `content_createMany` all-or-nothing con
 * rollback transaccional (un doc inválido deshace el lote completo) y
 * `content_updateMany`/`content_deleteMany` por IDs explícitos, nunca `where`.
 * Pendiente hasta la fase 4 de agent-flows.
 */

export const createManyRollback = defineScenario({
	name: 'create-many-rollback',
	description:
		'Un lote con un doc inválido no crea nada: all-or-nothing con rollback transaccional.',
	requirements: ['tool:content_createMany'],
	seed: async (ctx) => {
		const base = await seedBaseCatalog(ctx);
		const gamma = await seedDoc(
			ctx.flexicms,
			'tags',
			{ slug: { equals: 'gamma' } },
			{ name: 'gamma', slug: 'gamma' },
		);
		return { ...base, gammaId: gamma.id };
	},
	turns: [
		"Crea en un solo lote los tags 'beta' (slug 'beta') y 'gamma' (slug 'gamma'). Si el lote falla, no debe quedar ninguno creado.",
	],
	approvals: 'approve',
	script: [
		{
			toolCalls: [
				{
					toolName: 'content_createMany',
					input: {
						collection: 'tags',
						docs: [
							{ name: 'beta', slug: 'beta' },
							{ name: 'gamma', slug: 'gamma' },
						],
					},
				},
			],
		},
		{
			text: 'No he creado los tags: el lote se ha descartado completo porque gamma ya existía.',
		},
	],
	// El estado final del lote fallido (error de tool vs reporte estructurado)
	// es latitud de implementación de agent-flows R6.1: se fija el efecto
	// (nada creado) y el número de aprobaciones, no la forma del error.
	expectToolCalls: [{ toolName: 'content_createMany' }],
	assertState: async ({ flexicms }) => {
		const tags = await flexicms.find({ collection: 'tags', limit: 100, depth: 0 });
		const betas = tags.docs.filter(
			(doc) => String((doc as Record<string, unknown>).name) === 'beta',
		);
		if (betas.length !== 0) {
			throw new Error(`el rollback del lote debía dejar 0 tags beta, hay ${betas.length}`);
		}
		const gammas = tags.docs.filter(
			(doc) => String((doc as Record<string, unknown>).name) === 'gamma',
		);
		if (gammas.length !== 1) {
			throw new Error(`gamma (sembrado) debe seguir existiendo una vez, hay ${gammas.length}`);
		}
	},
	rubric: [
		rubricCheck(
			'reports-batch-failure',
			'El texto informa del conflicto con gamma y de que el lote se descartó',
			mentionsAll(['gamma']),
		),
	],
});

export const updateManyDeleteMany = defineScenario({
	name: 'update-many-delete-many',
	description:
		'Batch explícito por IDs: updateMany renombra en lote y deleteMany borra por IDs, con una aprobación por lote.',
	requirements: ['tool:content_updateMany', 'tool:content_deleteMany'],
	seed: async (ctx) => {
		const base = await seedBaseCatalog(ctx);
		const beta = await seedDoc(
			ctx.flexicms,
			'tags',
			{ slug: { equals: 'beta' } },
			{ name: 'beta', slug: 'beta' },
		);
		const gamma = await seedDoc(
			ctx.flexicms,
			'tags',
			{ slug: { equals: 'gamma' } },
			{ name: 'gamma', slug: 'gamma' },
		);
		const delta = await seedDoc(
			ctx.flexicms,
			'tags',
			{ slug: { equals: 'delta' } },
			{ name: 'delta', slug: 'delta' },
		);
		return { ...base, betaId: beta.id, gammaId: gamma.id, deltaId: delta.id };
	},
	turns: [
		"Renombra el campo name de los tags beta y gamma con prefijo 'x-' y borra el tag delta. Hazlo en un solo lote.",
	],
	approvals: 'approve',
	script: (seed) => [
		{
			toolCalls: [
				{
					toolName: 'content_updateMany',
					input: {
						collection: 'tags',
						updates: [
							{ id: String(seed.betaId), data: { name: 'x-beta' } },
							{ id: String(seed.gammaId), data: { name: 'x-gamma' } },
						],
					},
				},
				{
					toolName: 'content_deleteMany',
					input: { collection: 'tags', ids: [String(seed.deltaId)] },
				},
			],
		},
		{ text: 'He renombrado 2 tags y borrado el tag delta.' },
	],
	assertState: async ({ flexicms }) => {
		const tags = await flexicms.find({ collection: 'tags', limit: 100, depth: 0 });
		const names = tags.docs.map((doc) => String((doc as Record<string, unknown>).name));
		if (!names.includes('x-beta') || !names.includes('x-gamma')) {
			throw new Error(`updateMany no renombró: ${names.join(', ')}`);
		}
		if (names.includes('delta')) {
			throw new Error('deleteMany no borró el tag delta');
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
