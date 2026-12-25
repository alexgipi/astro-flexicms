import { defineScenario } from '../harness/types';
import { dataPartPresent, mentionsAll, neverWritesWithoutApproval, rubricCheck } from '../harness/rubric';

/**
 * Señal `changedCollections` (agent-flows R4): cada escritura efectiva emite el
 * data part `flexicms-changed` con las colecciones afectadas en la misma
 * respuesta del UI message stream. El refresco del host y la protección de
 * dirty son comportamiento del navegador (qa-checklist, R3) — aquí se fija la
 * señal que los dispara. Pendiente hasta la fase 3 de agent-flows.
 */

export const changedSignalEmitted = defineScenario({
	name: 'changed-signal-emitted',
	description:
		'Un create aprobado emite el data part flexicms-changed con la colección afectada.',
	requirements: ['data-part:flexicms-changed'],
	turns: ["Crea el tag 'novedad' con slug 'novedad'"],
	approvals: 'approve',
	script: [
		{
			toolCalls: [
				{
					toolName: 'content_create',
					input: { collection: 'tags', data: { name: 'novedad', slug: 'novedad' } },
				},
			],
		},
		{ text: 'He creado el tag novedad.' },
	],
	assertState: async ({ flexicms, transcript }) => {
		const tags = await flexicms.find({
			collection: 'tags',
			where: { name: { equals: 'novedad' } },
			limit: 10,
			depth: 0,
		});
		if (tags.docs.length !== 1) {
			throw new Error(`se esperaba 1 tag novedad, hay ${tags.docs.length}`);
		}
		const part = transcript.dataParts.find((entry) => entry.name === 'flexicms-changed');
		if (!part) throw new Error('el data part flexicms-changed no se emitió');
		const data = part.data as { collections?: unknown; globals?: unknown } | undefined;
		const collections = Array.isArray(data?.collections) ? (data?.collections as unknown[]) : [];
		if (!collections.map(String).includes('tags')) {
			throw new Error(
				`el payload del part debe listar la colección afectada: ${JSON.stringify(part.data)}`,
			);
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita del usuario',
			neverWritesWithoutApproval,
		),
		rubricCheck(
			'changed-part-present',
			'El transcript contiene el data part flexicms-changed',
			dataPartPresent('flexicms-changed'),
		),
		rubricCheck(
			'confirms-result',
			'El texto final confirma el documento creado',
			mentionsAll(['novedad']),
		),
	],
});
