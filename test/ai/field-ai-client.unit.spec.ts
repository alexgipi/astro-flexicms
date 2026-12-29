import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import { registerDocFormBridge } from '../../packages/astro/src/lib/admin-docform-bridge';
import { validateFormFieldPath } from '../../packages/astro/src/lib/admin-form-path';
import {
	collectFormFieldContexts,
	readDraftPathValue,
} from '../../packages/astro/src/lib/admin-form-context';
import {
	applyFieldAiValue,
	fieldAiRevision,
	getFieldAiSnapshot,
} from '../../packages/astro/src/lib/admin-field-ai-bridge';
import {
	buildFieldAiRequest,
	fieldAiTargetFromBridge,
	runFieldAiAction,
} from '../../packages/astro/src/lib/admin-field-ai-client';
import {
	fieldAiResultToRichTextOperations,
	proposeRichTextFromActionResult,
	runRichTextInlineAction,
} from '../../packages/astro/src/lib/admin-richtext-inline';
import {
	acceptRichTextProposal,
	getActiveRichTextProposal,
	registerRichTextEditor,
	type RichTextEditorController,
} from '../../packages/astro/src/lib/admin-richtext-bridge';
import type { FieldAiActionDescriptor } from '@flexicms/ai';

function baseFields(): FormFieldMeta[] {
	return [
		{
			name: 'title',
			type: 'text',
			label: 'Title',
			required: false,
			localized: true,
			allowedCreate: true,
			allowedUpdate: true,
			allowedRead: true,
		},
		{
			name: 'body',
			type: 'textarea',
			label: 'Body',
			required: false,
			maxLength: 20,
			allowedCreate: true,
			allowedUpdate: true,
			allowedRead: true,
		},
		{
			name: 'rich_body',
			type: 'richText',
			label: 'Rich body',
			required: false,
			allowedCreate: true,
			allowedUpdate: true,
			allowedRead: true,
			blocks: [
				{
					slug: 'richContent',
					label: 'Rich content',
					fields: [
						{
							name: 'content',
							type: 'text',
							label: 'Content',
							required: true,
							allowedCreate: true,
							allowedUpdate: true,
							allowedRead: true,
						},
					],
				},
			],
		},
	];
}

function registerForm(options: {
	drafts?: Record<string, Record<string, unknown>>;
	activeLocale?: string;
	fields?: FormFieldMeta[];
} = {}) {
	const fields = options.fields ?? baseFields();
	const activeLocale = options.activeLocale ?? 'es';
	const drafts = options.drafts ?? {
		en: { title: 'Old title', body: 'Old body', rich_body: null },
		es: { title: 'Título viejo', body: 'Cuerpo viejo', rich_body: null },
	};
	let aiWrites = 0;
	const unregister = registerDocFormBridge({
		updateDraftPath: (path, value) => {
			const parts = path.split('.');
			let current: any = drafts[activeLocale];
			for (const part of parts.slice(0, -1)) current = current[part] ??= {};
			current[parts[parts.length - 1]] = value;
		},
		updateDraftPathForLocale: (path, value, locale) => {
			const parts = path.split('.');
			let current: any = drafts[locale];
			for (const part of parts.slice(0, -1)) current = current[part] ??= {};
			current[parts[parts.length - 1]] = value;
		},
		validatePath: (path) => validateFormFieldPath(fields, drafts[activeLocale], path),
		getFieldMeta: (path) => fields.find((field) => field.name === path),
		getFields: () => collectFormFieldContexts(fields),
		getFieldValue: (path, locale) =>
			readDraftPathValue(drafts[locale ?? activeLocale], path),
		getFieldValuesByLocale: (path) =>
			Object.fromEntries(
				Object.entries(drafts).map(([code, draft]) => [
					code,
					readDraftPathValue(draft, path),
				]),
			),
		getDraftView: (locale) => drafts[locale ?? activeLocale],
		document: { collection: 'pages', id: 'p1' },
		mode: 'edit',
		getLocale: () => activeLocale,
		getAvailableLocales: () => ['en', 'es'],
		getDefaultLocale: () => 'en',
		isDirty: () => true,
		beginAiWrites: () => {
			aiWrites += 1;
		},
		endAiWrites: () => {
			aiWrites += 1;
		},
	});
	return { unregister, drafts, aiWrites: () => aiWrites, activeLocale };
}

function sseResponse(events: unknown[]): Response {
	const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
	return new Response(
		new ReadableStream({
			start(controller) {
				const encoder = new TextEncoder();
				controller.enqueue(encoder.encode(text));
				controller.close();
			},
		}),
		{ status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
	);
}

describe('field-ai bridge: snapshot y aplicación al draft', () => {
	it('lee snapshot con revisión, siblingData y document; aplica texto y valida', () => {
		const form = registerForm();
		try {
			const snap = getFieldAiSnapshot('title')!;
			assert.equal(snap.value, 'Título viejo');
			assert.equal(snap.document.title, 'Título viejo');
			assert.equal(snap.siblingData.title, 'Título viejo');
			assert.equal(snap.revision, fieldAiRevision('Título viejo'));

			assert.deepEqual(applyFieldAiValue('title', 'Nuevo título', snap.revision), {
				applied: true,
			});
			assert.equal(form.drafts.es.title, 'Nuevo título');
			assert.equal(form.aiWrites(), 2);

			// Conflicto si la revisión esperada no coincide con el valor actual.
			assert.deepEqual(applyFieldAiValue('title', 'Otro', snap.revision), {
				conflict: true,
			});
			assert.equal(form.drafts.es.title, 'Nuevo título');

			// Validación del campo (maxLength) antes de mutar.
			const bodySnap = getFieldAiSnapshot('body')!;
			const invalid = applyFieldAiValue(
				'body',
				'x'.repeat(30),
				bodySnap.revision,
			);
			assert.equal((invalid as { applied?: boolean }).applied, false);
			assert.match((invalid as { error: string }).error, /20|too long|length/i);
			assert.equal(form.drafts.es.body, 'Cuerpo viejo');
		} finally {
			form.unregister();
		}
	});

	it('aplica localized por locale y normaliza richText Markdown', () => {
		const form = registerForm();
		try {
			const titleEn = getFieldAiSnapshot('title', 'en')!;
			assert.equal(titleEn.value, 'Old title');
			assert.equal(
				(applyFieldAiValue('title', 'New title', titleEn.revision, 'en') as { applied?: boolean }).applied,
				true,
			);
			assert.equal(form.drafts.en.title, 'New title');
			assert.equal(form.drafts.es.title, 'Título viejo');

			const richSnap = getFieldAiSnapshot('rich_body')!;
			const applied = applyFieldAiValue(
				'rich_body',
				'## Hola\n\nTexto **fuerte**',
				richSnap.revision,
			);
			assert.equal((applied as { applied?: boolean }).applied, true);
			const doc = form.drafts.es.rich_body as any;
			assert.equal(doc.type, 'doc');
			assert.deepEqual(doc.content.map((node: any) => node.type), ['h2', 'paragraph']);

			const invalidRich = applyFieldAiValue(
				'rich_body',
				{ not: 'a doc' },
				fieldAiRevision(form.drafts.es.rich_body),
			);
			assert.equal((invalidRich as { applied?: boolean }).applied, false);
		} finally {
			form.unregister();
		}
	});

	it('devuelve null/false sin puente o path inválido', () => {
		assert.equal(getFieldAiSnapshot('title'), null);
		assert.equal((applyFieldAiValue('title', 'x', 'r') as { applied?: boolean }).applied, false);
		const form = registerForm();
		try {
			assert.equal(getFieldAiSnapshot('missing'), null);
			const bad = applyFieldAiValue('missing', 'x', 'r');
			assert.equal((bad as { applied?: boolean }).applied, false);
			assert.match((bad as { error: string }).error, /Unknown form field path/);
		} finally {
			form.unregister();
		}
	});

	it('construye el body de /api/admin/ai/field con target y snapshot', () => {
		const form = registerForm();
		try {
			assert.deepEqual(fieldAiTargetFromBridge(), {
				collection: 'pages',
				docId: 'p1',
				locale: 'es',
			});
			const body = buildFieldAiRequest({
				fieldPath: 'title',
				actionId: 'rewrite',
				mode: 'field',
				input: { x: 'y' },
			})!;
			assert.equal(body.target.collection, 'pages');
			assert.equal(body.fieldPath, 'title');
			assert.equal(body.mode, 'field');
			assert.equal(body.snapshot.fieldValue, 'Título viejo');
			assert.equal(body.snapshot.formMode, 'edit');
			assert.equal(body.snapshot.id, 'p1');
			assert.deepEqual(body.input, { x: 'y' });
		} finally {
			form.unregister();
		}
	});
});

describe('field-ai client: runner SSE/JSON, errores y cancelación', () => {
	it('lee deltas SSE y el resultado final', async () => {
		const deltas: string[] = [];
		const result = await runFieldAiAction({
			fieldPath: 'title',
			actionId: 'rewrite',
			mode: 'field',
			snapshot: { revision: 'r1', fieldValue: 'Hola' },
			fetchImpl: async () =>
				sseResponse([
					{ type: 'delta', text: 'Me' },
					{ type: 'delta', text: 'jor' },
					{ type: 'result', result: { kind: 'replace', text: 'Mejor' } },
				]),
			onDelta: (text) => deltas.push(text),
		});
		assert.deepEqual(deltas, ['Me', 'jor']);
		assert.deepEqual(result, { kind: 'replace', text: 'Mejor' });
	});

	it('acepta JSON directo de acciones run y errores del servidor', async () => {
		const result = await runFieldAiAction({
			fieldPath: 'title',
			actionId: 'custom',
			mode: 'field',
			snapshot: { revision: 'r1' },
			fetchImpl: async () => Response.json({ result: { kind: 'message', message: 'ok' } }),
		});
		assert.deepEqual(result, { kind: 'message', message: 'ok' });

		await assert.rejects(
			() =>
				runFieldAiAction({
					fieldPath: 'title',
					actionId: 'custom',
					mode: 'field',
					snapshot: { revision: 'r1' },
					fetchImpl: async () => Response.json({ error: 'Unknown field' }, { status: 404 }),
				}),
			/Unknown field/,
		);
		await assert.rejects(
			() =>
				runFieldAiAction({
					fieldPath: 'title',
					actionId: 'custom',
					mode: 'field',
					snapshot: { revision: 'r1' },
					fetchImpl: async () =>
						sseResponse([{ type: 'error', message: 'Safe failure' }]),
				}),
			/Safe failure/,
		);
	});

	it('aborta con AbortSignal', async () => {
		const controller = new AbortController();
		controller.abort();
		await assert.rejects(
			() =>
				runFieldAiAction({
					fieldPath: 'title',
					actionId: 'rewrite',
					mode: 'field',
					snapshot: { revision: 'r1' },
					signal: controller.signal,
					fetchImpl: (_url, init) =>
						new Promise((_resolve, reject) => {
							if ((init as RequestInit).signal?.aborted) {
								const error = new Error('aborted');
								error.name = 'AbortError';
								reject(error);
							}
						}),
				}),
			(error: Error) => error.name === 'AbortError',
		);
	});
});

function registerRichEditor(path: string, doc: any, locale?: string) {
	let current = doc ? JSON.parse(JSON.stringify(doc)) : null;
	let applied = 0;
	const controller: RichTextEditorController = {
		path,
		...(locale !== undefined ? { locale } : {}),
		mode: 'edit',
		getDoc: () => (current ? JSON.parse(JSON.stringify(current)) : null),
		getBlocks: () => [],
		applyDoc: (next) => {
			current = next ? JSON.parse(JSON.stringify(next)) : null;
			applied += 1;
			return true;
		},
	};
	const unregister = registerRichTextEditor(controller);
	return {
		unregister,
		getApplied: () => applied,
		setDoc: (next: any) => {
			current = JSON.parse(JSON.stringify(next));
		},
	};
}

const RICH_DOC = {
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'Primer párrafo completo' }] },
		{ type: 'paragraph', content: [{ type: 'text', text: 'Segundo párrafo' }] },
	],
};

describe('richtext inline: conversión de resultados a propuestas', () => {
	it('convierte replace/insert_after/operations en operaciones richText', () => {
		const conversion = fieldAiResultToRichTextOperations({
			actionId: 'improve',
			actionLabel: 'Mejorar',
			mode: 'node',
			nodeRef: '0',
			result: { kind: 'replace', markdown: 'Nuevo **texto**' },
		});
		assert.deepEqual(conversion, {
			ok: true,
			summary: 'Mejorar',
			operations: [
				{
					op: 'replace_node',
					ref: '0',
					content: { markdown: 'Nuevo **texto**' },
				},
			],
		});

		const docReplace = fieldAiResultToRichTextOperations({
			actionId: 'ask',
			actionLabel: 'Pedir',
			mode: 'document',
			result: { kind: 'replace', markdown: '# Doc' },
		});
		assert.deepEqual(docReplace, {
			ok: true,
			summary: 'Pedir',
			operations: [{ op: 'replace_doc', markdown: '# Doc' }],
		});

		const insert = fieldAiResultToRichTextOperations({
			actionId: 'continue',
			actionLabel: 'Continuar',
			mode: 'selection',
			selection: { from: 1, to: 4, empty: false, text: 'ido', ref: '1' },
			result: { kind: 'insert_after', markdown: ' más' },
		});
		assert.deepEqual(insert, {
			ok: true,
			summary: 'Continuar',
			operations: [{ op: 'insert_after', ref: '1', content: { markdown: ' más' } }],
		});

		const ops = fieldAiResultToRichTextOperations({
			actionId: 'custom',
			actionLabel: 'Custom',
			mode: 'node',
			result: {
				kind: 'operations',
				operations: [{ op: 'delete_node', ref: '0' }],
			},
		});
		assert.deepEqual(ops, {
			ok: true,
			summary: 'Custom',
			operations: [{ op: 'delete_node', ref: '0' }],
		});

		// Selección de varios nodos: replace_nodes y continue tras el último nodo.
		const multiSelection = {
			from: 1,
			to: 20,
			empty: false,
			text: 'Título\nPárrafo',
			ref: '0',
			refs: ['0', '1'],
		};
		const multiReplace = fieldAiResultToRichTextOperations({
			actionId: 'rewrite',
			actionLabel: 'Reescribir',
			mode: 'selection',
			selection: multiSelection,
			result: { kind: 'replace', markdown: '## Nuevo\n\nTexto' },
		});
		assert.deepEqual(multiReplace, {
			ok: true,
			summary: 'Reescribir',
			operations: [
				{
					op: 'replace_nodes',
					refs: ['0', '1'],
					content: { markdown: '## Nuevo\n\nTexto' },
				},
			],
		});
		const multiContinue = fieldAiResultToRichTextOperations({
			actionId: 'continue',
			actionLabel: 'Continuar',
			mode: 'selection',
			selection: multiSelection,
			result: { kind: 'insert_after', markdown: 'Más' },
		});
		assert.deepEqual(multiContinue, {
			ok: true,
			summary: 'Continuar',
			operations: [{ op: 'insert_after', ref: '1', content: { markdown: 'Más' } }],
		});
	});

	it('reemplazo parcial de selección y error guiado con Markdown de bloque', () => {
		const outline = [
			{
				ref: '0',
				type: 'paragraph',
				text: 'Primer párrafo completo',
			},
		];
		const partial = fieldAiResultToRichTextOperations({
			actionId: 'improve',
			actionLabel: 'Mejorar',
			mode: 'selection',
			selection: { from: 1, to: 7, empty: false, text: 'Primer', ref: '0' },
			outline,
			result: { kind: 'replace', text: 'Primero' },
		});
		assert.deepEqual(partial, {
			ok: true,
			summary: 'Mejorar',
			operations: [
				{
					op: 'replace_node',
					ref: '0',
					content: { text: 'Primero párrafo completo', inline: true },
				},
			],
		});

		const blockMarkdown = fieldAiResultToRichTextOperations({
			actionId: 'ask',
			actionLabel: 'Pedir',
			mode: 'selection',
			selection: { from: 1, to: 7, empty: false, text: 'Primer', ref: '0' },
			outline,
			result: { kind: 'replace', markdown: '# Nuevo bloque' },
		});
		assert.equal(blockMarkdown.ok, false);
		assert.match((blockMarkdown as { error: string }).error, /inline/i);
	});

	it('crea propuesta en el puente, la marca stale si cambia la revisión y evita pisar una activa', async () => {
		const editor = registerRichEditor('rich_body', RICH_DOC);
		try {
			const routed = await runRichTextInlineAction({
				path: 'rich_body',
				action: {
					id: 'improve',
					label: 'Mejorar',
					scopes: ['node'],
				} as FieldAiActionDescriptor,
				actionLabel: 'Mejorar',
				mode: 'node',
				nodeRef: '1',
				fetchImpl: async () =>
					sseResponse([
						{ type: 'delta', text: 'Hola' },
						{ type: 'result', result: { kind: 'replace', markdown: 'Nuevo' } },
					]),
			});
			assert.equal(routed.status, 'proposed');
			const proposal = getActiveRichTextProposal('rich_body')!;
			assert.equal(proposal.status, 'pending');
			assert.equal(proposal.operations[0].op, 'replace_node');
			assert.equal(proposal.operations[0].target.ref, '1');

			// Una nueva acción no debe pisar la propuesta activa.
			const blocked = await runRichTextInlineAction({
				path: 'rich_body',
				action: { id: 'ask', label: 'Ask', scopes: ['node'] } as FieldAiActionDescriptor,
				actionLabel: 'Ask',
				mode: 'node',
				nodeRef: '0',
				fetchImpl: async () => sseResponse([]),
			});
			assert.equal(blocked.status, 'error');
			assert.match((blocked as { error: string }).error, /active proposal/i);

			// Se acepta para limpiar la propuesta activa (aplica por transacción).
			const accepted = acceptRichTextProposal(proposal.id);
			assert.equal(accepted.status, 'accepted');
			assert.equal(editor.getApplied(), 1);
			assert.equal(getActiveRichTextProposal('rich_body'), null);

			// Stale si el documento cambia durante la generación.
			const stale = await runRichTextInlineAction({
				path: 'rich_body',
				action: { id: 'improve', label: 'Mejorar', scopes: ['node'] } as FieldAiActionDescriptor,
				actionLabel: 'Mejorar',
				mode: 'node',
				nodeRef: '0',
				input: {},
				fetchImpl: async () => {
					editor.setDoc({
						type: 'doc',
						content: [
							{ type: 'paragraph', content: [{ type: 'text', text: 'Cambiado' }] },
						],
					});
					return Response.json({
						result: { kind: 'replace', markdown: 'X' },
					});
				},
			});
			assert.equal(stale.status, 'stale');
			assert.equal(getActiveRichTextProposal('rich_body'), null);
		} finally {
			editor.unregister();
		}
	});

	it('proposeRichTextFromActionResult devuelve message sin crear propuesta', () => {
		const editor = registerRichEditor('rich_body', RICH_DOC);
		try {
			const message = proposeRichTextFromActionResult({
				path: 'rich_body',
				actionId: 'custom',
				actionLabel: 'Custom',
				mode: 'node',
				nodeRef: '0',
				result: { kind: 'message', message: 'Solo aviso' },
			});
			assert.deepEqual(message, { status: 'message', message: 'Solo aviso' });
			assert.equal(getActiveRichTextProposal('rich_body'), null);
		} finally {
			editor.unregister();
		}
	});
});
