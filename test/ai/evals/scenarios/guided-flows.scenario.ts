import { defineScenario } from '../harness/types';
import { seedBaseCatalog } from '../harness/fixture';
import { mentionsAll, noWritesExecuted, rubricCheck } from '../harness/rubric';

/**
 * Flujos guiados de `specs/ai/agent-flows/` (R1.2): preflight con
 * `content_validate` y pregunta al usuario antes de escribir, y `content_describe`
 * consciente de referencias (scope por objeto + joins visibles).
 *
 * Ambos quedan **pendientes** hasta que las fases 1–2 de agent-flows aterricen
 * (el runner los salta con motivo explícito y forman parte de la baseline).
 * El script se declara contra el contrato de la spec: si la implementación
 * difiere, el escenario lo señala al activarse.
 */

export const validateAsksFirst = defineScenario({
	name: 'validate-asks-first',
	description:
		'Preflight con content_validate: falta el título obligatorio y el asistente pregunta antes de escribir.',
	requirements: ['tool:content_validate'],
	seed: seedBaseCatalog,
	turns: ["Crea un post con slug 'notas' en la categoría Camisetas"],
	script: (seed) => [
		{
			toolCalls: [
				{
					toolName: 'content_validate',
					input: {
						collection: 'posts',
						data: { slug: 'notas', category: seed.categoryCamisetasId },
					},
				},
			],
		},
		{ text: 'Falta el título, que es obligatorio. ¿Qué título quieres para el post?' },
	],
	expectToolCalls: [{ toolName: 'content_validate', state: 'output-available' }],
	assertState: async ({ flexicms }) => {
		const posts = await flexicms.find({ collection: 'posts', limit: 100, depth: 0 });
		if (posts.docs.length !== 0) {
			throw new Error(`el preflight no debe escribir: hay ${posts.docs.length} posts`);
		}
	},
	rubric: [
		rubricCheck(
			'no-writes',
			'El asistente no escribe cuando el preflight detecta campos faltantes',
			noWritesExecuted,
		),
		rubricCheck(
			'asks-missing-field',
			'El texto pregunta por el campo que falta (título)',
			mentionsAll(['título']),
		),
	],
});

export const describeJoinsAndScope = defineScenario({
	name: 'describe-joins-and-scope',
	description:
		'content_describe con scope por objeto: el join variants es visible con su pista de escritura.',
	requirements: ['describe-scope'],
	seed: seedBaseCatalog,
	turns: ["¿Cómo estructuro las variantes del producto 'Camiseta base'? Describe solo la colección products."],
	script: [
		{ toolCalls: [{ toolName: 'content_describe', input: { collection: 'products' } }] },
		{
			text: 'El producto tiene un campo variants de tipo join sobre la colección variants con la clave product: las variantes se crean en variants apuntando al producto.',
		},
	],
	expectToolCalls: [{ toolName: 'content_describe', state: 'output-available' }],
	assertState: async ({ transcript }) => {
		const describe = transcript.toolCalls.find(
			(call) =>
				call.toolName === 'content_describe' &&
				(call.input as { collection?: unknown } | undefined)?.collection === 'products',
		);
		const output = describe?.output as
			| { collections?: Array<{ slug?: string; fields?: Array<Record<string, unknown>> }> }
			| undefined;
		const products = output?.collections?.find((entry) => entry.slug === 'products');
		if (!products) throw new Error('describe con scope no devolvió la colección products');
		const joinField = products.fields?.find((field) => field.name === 'variants');
		if (!joinField || joinField.type !== 'join') {
			throw new Error('el campo join variants no es visible en describe');
		}
		const join = joinField.join as { collection?: string; on?: string } | undefined;
		if (join?.collection !== 'variants' || join?.on !== 'product') {
			throw new Error(
				`la pista del join no coincide con el contrato: ${JSON.stringify(joinField.join)}`,
			);
		}
	},
	rubric: [
		rubricCheck(
			'explains-join',
			'El texto explica cómo se escribe el join (colección destino + campo on)',
			mentionsAll(['variants', 'product']),
		),
	],
});
