import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import {
	ADMIN_NAVIGATE_TOOL_NAME,
	ADMIN_OPEN_PREVIEW_TOOL_NAME,
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	ADMIN_REFRESH_FORM_TOOL_NAME,
	ADMIN_RICHTEXT_PROPOSE_TOOL_NAME,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	adminNavigateTool,
	adminOpenPreviewTool,
	adminReadFormFieldsTool,
	adminReadViewContextTool,
	adminRefreshFormTool,
	adminRichTextProposeTool,
	adminSetFormFieldsTool,
} from '@flexicms/ai';
import {
	applyFormFieldChanges,
	getDocFormBridge,
	hasDocFormBridge,
	registerDocFormBridge,
} from '../../packages/astro/src/lib/admin-docform-bridge';
import { validateFormFieldPath } from '../../packages/astro/src/lib/admin-form-path';
import {
	collectFormFieldContexts,
	readFormFieldContexts,
	readDraftPathValue,
} from '../../packages/astro/src/lib/admin-form-context';
import {
	acceptRichTextProposal,
	discardRichTextProposal,
	getActiveRichTextProposal,
	getRichTextChatContext,
	getRichTextProposal,
	getRichTextFieldBridge,
	notifyRichTextEditorChanged,
	proposeRichText,
	registerRichTextEditor,
	richTextRevision,
	setRichTextSelection,
	subscribeRichTextBridge,
	waitForRichTextDecision,
	type RichTextEditorController,
} from '../../packages/astro/src/lib/admin-richtext-bridge';
import {
	applyRichTextOperationsToDoc,
	prepareRichTextOperations,
} from '../../packages/astro/src/lib/admin-richtext-operations';
import { runRichTextProposeTool } from '../../packages/astro/src/lib/admin-richtext-tool';

const fields: FormFieldMeta[] = [
	{
		name: 'title',
		type: 'text',
		label: 'Title',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
	},
	{
		name: 'seo',
		type: 'group',
		label: 'SEO',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		fields: [
			{
				name: 'title',
				type: 'text',
				label: 'SEO title',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
			},
		],
	},
	{
		name: 'gallery',
		type: 'array',
		label: 'Gallery',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		fields: [
			{
				name: 'url',
				type: 'text',
				label: 'URL',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
			},
		],
	},
	{
		name: 'joined',
		type: 'join',
		label: 'Joined',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
	} as FormFieldMeta,
];

describe('adminTools: definiciones cliente', () => {
	it('expone las client tools admin_* con sus contratos y límites', () => {
		assert.equal(adminReadFormFieldsTool.name, ADMIN_READ_FORM_FIELDS_TOOL_NAME);
		assert.equal(adminSetFormFieldsTool.name, ADMIN_SET_FORM_FIELDS_TOOL_NAME);
		assert.equal(adminReadViewContextTool.name, ADMIN_READ_VIEW_CONTEXT_TOOL_NAME);
		assert.equal(adminNavigateTool.name, ADMIN_NAVIGATE_TOOL_NAME);
		assert.equal(adminOpenPreviewTool.name, ADMIN_OPEN_PREVIEW_TOOL_NAME);
		assert.equal(adminRefreshFormTool.name, ADMIN_REFRESH_FORM_TOOL_NAME);
		assert.equal(adminRichTextProposeTool.name, ADMIN_RICHTEXT_PROPOSE_TOOL_NAME);
		assert.equal(adminRefreshFormTool.input.safeParse({}).success, true);
		assert.equal(adminRefreshFormTool.input.safeParse({ extra: true }).success, false);
		assert.equal(adminReadFormFieldsTool.input.safeParse({ paths: ['title'] }).success, true);
		assert.equal(adminReadFormFieldsTool.input.safeParse({ paths: [] }).success, false);
		assert.equal(
			adminReadFormFieldsTool.input.safeParse({
				paths: Array.from({ length: 11 }, (_, i) => `f${i}`),
			}).success,
			false,
		);
		assert.equal(
			adminSetFormFieldsTool.input.safeParse({ changes: [{ path: 'title', value: 'x' }] })
				.success,
			true,
		);
		assert.equal(
			adminSetFormFieldsTool.input.safeParse({
				changes: Array.from({ length: 21 }, (_, i) => ({ path: `f${i}`, value: 1 })),
			}).success,
			false,
		);
		assert.equal(adminNavigateTool.input.safeParse({ collection: 'posts' }).success, true);
		assert.equal(adminNavigateTool.input.safeParse({ collection: 'posts', id: 'p1' }).success, true);
		assert.equal(adminNavigateTool.input.safeParse({ global: 'settings' }).success, true);
		assert.equal(adminNavigateTool.input.safeParse({}).success, false);
		assert.equal(adminNavigateTool.input.safeParse({ collection: 'posts', global: 'settings' }).success, false);
		assert.equal(adminOpenPreviewTool.input.safeParse({}).success, true);
		assert.equal(adminReadViewContextTool.input.safeParse({}).success, true);
	});
});

describe('adminTools: puente de formulario (draft local sin persistir)', () => {
	it('sin puente no hay tool disponible y set falla de forma segura', () => {
		assert.equal(hasDocFormBridge(), false);
		assert.equal(getDocFormBridge(), null);
		assert.throws(() => applyFormFieldChanges([{ path: 'title', value: 'x' }]), /No document form/);
	});

	it('lee metadatos/valor del draft y aplica cambios validados atómicamente sin guardar', () => {
		let draft: Record<string, unknown> = {
			title: 'Old',
			seo: { title: 'Old SEO' },
			gallery: [{ url: 'a' }],
		};
		const unregister = registerDocFormBridge({
			updateDraftPath: (path, value) => {
				const parts = path.split('.');
				let current: any = draft;
				for (const part of parts.slice(0, -1)) {
					current = current[part] ??= {};
				}
				current[parts[parts.length - 1]] = value;
			},
			validatePath: (path) => validateFormFieldPath(fields, draft, path),
			snapshot: () => draft,
			restore: (snapshot) => {
				draft = snapshot as Record<string, unknown>;
			},
			document: { collection: 'posts', id: 'p1' },
			mode: 'edit',
			isDirty: () => true,
			getPreviewUrl: () => '/preview?path=/posts/a',
			getLocale: () => 'es',
			getFields: () => collectFormFieldContexts(fields),
			getFieldValue: (path) => readDraftPathValue(draft, path),
		});
		try {
			assert.equal(hasDocFormBridge(), true);
			const bridge = getDocFormBridge()!;
			const read = readFormFieldContexts(bridge, ['title', 'seo.title', 'missing']);
			assert.equal(read.fields.length, 2);
			assert.equal(read.fields[0].value, 'Old');
			assert.equal(read.fields[1].value, 'Old SEO');
			assert.deepEqual(read.notFound, ['missing']);

			const applied = applyFormFieldChanges([
				{ path: 'title', value: 'New' },
				{ path: 'seo.title', value: 'New SEO' },
			]);
			assert.deepEqual(applied, { applied: 2 });
			assert.equal(draft.title, 'New');
			assert.equal((draft.seo as Record<string, unknown>).title, 'New SEO');

			// Lote con un path inválido no muta nada (atómico).
			assert.throws(
				() =>
					applyFormFieldChanges([
						{ path: 'title', value: 'Should not apply' },
						{ path: 'gallery.9.url', value: 'nope' },
					]),
				/Unknown form field path/,
			);
			assert.equal(draft.title, 'New');

			assert.equal(bridge.mode, 'edit');
			assert.equal(bridge.isDirty?.(), true);
			assert.equal(bridge.getPreviewUrl?.(), '/preview?path=/posts/a');
			assert.equal(bridge.getLocale?.(), 'es');
		} finally {
			unregister();
		}
		assert.equal(hasDocFormBridge(), false);
	});

	it('lee y escribe campos localized por locale en el draft local (multi-locale atómico)', () => {
		const localizedFields: FormFieldMeta[] = [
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
				name: 'slug',
				type: 'text',
				label: 'Slug',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
			},
		];
		let drafts: Record<string, Record<string, unknown>> = {
			en: { title: 'Old title', slug: 'old' },
			es: { title: 'Título viejo', slug: 'old' },
		};
		const activeLocale = 'es';
		const unregister = registerDocFormBridge({
			updateDraftPath: (path, value) => {
				drafts[activeLocale][path] = value;
			},
			updateDraftPathForLocale: (path, value, locale) => {
				if (value === 'boom') throw new Error('boom');
				drafts[locale][path] = value;
			},
			validatePath: (path) => validateFormFieldPath(localizedFields, drafts[activeLocale], path),
			snapshot: () => JSON.parse(JSON.stringify(drafts)),
			restore: (snapshot) => {
				drafts = snapshot as Record<string, Record<string, unknown>>;
			},
			document: { collection: 'pages', id: 'p1' },
			mode: 'edit',
			getLocale: () => activeLocale,
			getAvailableLocales: () => ['en', 'es'],
			getDefaultLocale: () => 'en',
			getFields: () => collectFormFieldContexts(localizedFields),
			getFieldValue: (path, locale) =>
				readDraftPathValue(drafts[locale ?? activeLocale], path),
			getFieldValuesByLocale: (path) =>
				Object.fromEntries(
					Object.entries(drafts).map(([code, draft]) => [
						code,
						readDraftPathValue(draft, path),
					]),
				),
			isDirty: () => true,
		});
		try {
			const bridge = getDocFormBridge()!;
			const readEn = readFormFieldContexts(bridge, ['title'], { locale: 'en' });
			assert.equal(readEn.fields[0].value, 'Old title');
			assert.equal(readEn.fields[0].locale, 'en');
			const readAll = readFormFieldContexts(bridge, ['title'], {
				locale: 'es',
				allLocales: true,
			});
			assert.equal(readAll.fields[0].value, 'Título viejo');
			assert.deepEqual(readAll.fields[0].valuesByLocale, {
				en: 'Old title',
				es: 'Título viejo',
			});
			assert.throws(
				() => readFormFieldContexts(bridge, ['title'], { locale: 'fr' }),
				/Unknown locale "fr".*en, es/,
			);

			const applied = applyFormFieldChanges([
				{ path: 'title', value: 'The Fibonacci Sequence', locale: 'en' },
				{ path: 'title', value: 'La sucesión de Fibonacci', locale: 'es' },
			]);
			assert.deepEqual(applied, { applied: 2, locales: ['en', 'es'] });
			assert.equal(drafts.en.title, 'The Fibonacci Sequence');
			assert.equal(drafts.es.title, 'La sucesión de Fibonacci');

			// Un fallo en la segunda escritura restaura también el draft de otro locale.
			assert.throws(
				() =>
					applyFormFieldChanges([
						{ path: 'title', value: 'Changed', locale: 'en' },
						{ path: 'title', value: 'boom', locale: 'es' },
					]),
				/boom/,
			);
			assert.equal(drafts.en.title, 'The Fibonacci Sequence');
			assert.equal(drafts.es.title, 'La sucesión de Fibonacci');
		} finally {
			unregister();
		}
	});
});

describe('AdminChat: client tools, dirty guard y fallback de widgets', () => {
	it('registra las seis tools, valida navegación/preview y no incluye defaults en descriptor', () => {
		const source = readFileSync(
			new URL('../../packages/astro/src/components/admin/AI/AdminChat.svelte', import.meta.url),
			'utf8',
		);
		for (const name of [
			'adminReadFormFieldsTool',
			'adminSetFormFieldsTool',
			'adminReadViewContextTool',
			'adminNavigateTool',
			'adminOpenPreviewTool',
			'adminRefreshFormTool',
			'adminRichTextProposeTool',
		]) {
			assert.ok(source.includes(name), `AdminChat registra ${name}`);
		}
		assert.ok(source.includes('runRichTextProposeTool'));
		assert.ok(source.includes('getRichTextChatContext'));
		assert.ok(source.includes('richTextSelection'));
		assert.ok(source.includes('isDirty'));
		assert.ok(source.includes('window.confirm'));
		assert.ok(source.includes('getPreviewUrl'));
		assert.ok(source.includes('importMap'));
		assert.ok(source.includes('descriptor.toolWidgets'));
		assert.ok(source.includes('disabledToolWidgets'));
		assert.ok(source.includes('/admin/c/'));
		assert.ok(source.includes('/admin/g/'));
		assert.ok(source.includes('getAvailableLocales'));
		assert.ok(source.includes('allLocales'));
		assert.ok(source.includes('defaultLocale'));
		assert.ok(source.includes('input.locale'));
	});

	it('DocForm expone lectura/escritura por locale y AdminLayout pasa los locales al chat', () => {
		const docForm = readFileSync(
			new URL('../../packages/astro/src/components/admin/DocForm.svelte', import.meta.url),
			'utf8',
		);
		const layout = readFileSync(
			new URL('../../packages/astro/src/layouts/AdminLayout.astro', import.meta.url),
			'utf8',
		);
		for (const token of [
			'updateDraftPathForLocale',
			'getFieldValuesByLocale',
			'getAvailableLocales',
			'getDefaultLocale',
			'draftsByLocale[locale]',
			'lastPersistedFingerprints[locale]',
		]) {
			assert.ok(docForm.includes(token), `DocForm incluye ${token}`);
		}
		assert.ok(layout.includes('locales={adminLocaleClientConfig'));
		assert.ok(layout.includes('defaultLocale={adminLocaleClientConfig?.defaultLocale}'));
	});

	it('lee richText con richtext estructurado (outline/markdown/revision) y respeta nodeRefs/richTextFormat', () => {
		const richFields: FormFieldMeta[] = [
			{
				name: 'rich_body',
				type: 'richText',
				label: 'Rich body',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
			},
		];
		const doc = {
			type: 'doc',
			content: [
				{ type: 'h1', content: [{ type: 'text', text: 'Fibonacci' }] },
				{
					type: 'paragraph',
					content: [{ type: 'text', text: 'La sucesión empieza por 0 y 1.' }],
				},
				{
					type: 'flexiBlock',
					attrs: { id: 'blk-1', blockType: 'richContent', content: 'Dato' },
				},
			],
		};
		const unregister = registerDocFormBridge({
			updateDraftPath: () => {},
			validatePath: () => true,
			getFields: () => collectFormFieldContexts(richFields),
			getFieldValue: () => doc,
		});
		try {
			const bridge = getDocFormBridge()!;
			assert.equal(
				adminReadFormFieldsTool.input.safeParse({
					paths: ['rich_body'],
					richTextFormat: 'outline',
					nodeRefs: ['0'],
				}).success,
				true,
			);
			const read = readFormFieldContexts(bridge, ['rich_body']);
			const richtext = read.fields[0].richtext!;
			assert.match(richtext.revision, /^rt-[0-9a-f]{8}$/);
			assert.equal(richtext.outline?.length, 3);
			assert.equal(richtext.outline?.[0].text, 'Fibonacci');
			assert.equal((richtext.outline?.[2].attrs as any)?.blockType, 'richContent');
			assert.ok(richtext.markdown?.includes('# Fibonacci'));
			// El valor de texto compacto sigue disponible por compatibilidad.
			assert.ok(read.fields[0].value?.includes('La sucesión'));

			const outlineOnly = readFormFieldContexts(bridge, ['rich_body'], {
				richTextFormat: 'outline',
				nodeRefs: ['0', '2'],
			});
			assert.equal(outlineOnly.fields[0].richtext?.markdown, undefined);
			assert.deepEqual(
				outlineOnly.fields[0].richtext?.outline?.map((node) => node.ref),
				['0', '2'],
			);

			const markdownOnly = readFormFieldContexts(bridge, ['rich_body'], {
				richTextFormat: 'markdown',
				nodeRefs: ['1'],
			});
			assert.equal(markdownOnly.fields[0].richtext?.outline, undefined);
			assert.equal(
				markdownOnly.fields[0].richtext?.markdown,
				'La sucesión empieza por 0 y 1.',
			);
		} finally {
			unregister();
		}
	});

	it('lee richText vacío/null como richtext con revisión y sin nodos', () => {
		const richFields: FormFieldMeta[] = [
			{
				name: 'rich_body',
				type: 'richText',
				label: 'Rich body',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
			},
		];
		const unregister = registerDocFormBridge({
			updateDraftPath: () => {},
			validatePath: () => true,
			getFields: () => collectFormFieldContexts(richFields),
			getFieldValue: () => null,
		});
		try {
			const read = readFormFieldContexts(getDocFormBridge()!, ['rich_body']);
			const richtext = read.fields[0].richtext!;
			assert.match(richtext.revision, /^rt-[0-9a-f]{8}$/);
			assert.deepEqual(richtext.outline, []);
			assert.equal(richtext.markdown, '');
		} finally {
			unregister();
		}
	});
});

function fieldsTitle(): FormFieldMeta {
	return {
		name: 'title',
		type: 'text',
		label: 'Title',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
	};
}

function richFieldMeta(extra: Partial<FormFieldMeta> = {}): FormFieldMeta {
	return {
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
						required: false,
						allowedCreate: true,
						allowedUpdate: true,
						allowedRead: true,
					},
				],
			},
		],
		...extra,
	};
}

function makeRichDoc() {
	return {
		type: 'doc' as const,
		content: [
			{ type: 'paragraph', content: [{ type: 'text', text: 'Primer párrafo' }] },
			{ type: 'paragraph', content: [{ type: 'text', text: 'Segundo párrafo' }] },
			{
				type: 'flexiBlock',
				attrs: { id: 'blk-1', blockType: 'richContent', content: 'Dato' },
			},
		],
	};
}

function registerMockRichEditor(
	path: string,
	initialDoc: unknown,
	blocks: FormFieldMeta['blocks'] = [],
	locale?: string,
) {
	let doc: any = initialDoc ? JSON.parse(JSON.stringify(initialDoc)) : null;
	let applied = 0;
	const controller: RichTextEditorController = {
		path,
		...(locale !== undefined ? { locale } : {}),
		mode: 'edit',
		getDoc: () => (doc ? JSON.parse(JSON.stringify(doc)) : null),
		getBlocks: () => blocks ?? [],
		applyDoc: (next) => {
			doc = next ? JSON.parse(JSON.stringify(next)) : null;
			applied += 1;
			return true;
		},
	};
	const unregister = registerRichTextEditor(controller);
	return {
		getDoc: () => doc,
		getApplied: () => applied,
		setDoc: (next: unknown) => {
			doc = next ? JSON.parse(JSON.stringify(next)) : null;
		},
		unregister,
	};
}

function registerRichFormBridge(options: {
	draft: Record<string, unknown>;
	fields: FormFieldMeta[];
	locale?: string;
}) {
	const draft = options.draft;
	const locale = options.locale ?? 'es';
	let writes = 0;
	const unregister = registerDocFormBridge({
		updateDraftPath: (path, value) => {
			writes += 1;
			draft[path] = value;
		},
		updateDraftPathForLocale: (path, value, targetLocale) => {
			writes += 1;
			draft[`${targetLocale}:${path}`] = value;
		},
		validatePath: (path) => validateFormFieldPath(options.fields, draft, path),
		getFieldMeta: (path) => options.fields.find((field) => field.name === path),
		getFields: () => collectFormFieldContexts(options.fields),
		getFieldValue: (path) => readDraftPathValue(draft, path),
		mode: 'edit',
		getLocale: () => locale,
		getAvailableLocales: () => ['en', 'es'],
		isDirty: () => true,
		snapshot: () => JSON.parse(JSON.stringify(draft)),
		restore: (snapshot) => {
			for (const key of Object.keys(draft)) delete draft[key];
			Object.assign(draft, snapshot);
		},
	});
	return { unregister, writes: () => writes };
}

describe('richText editing: Fase 1 escritura segura y fallback normalizado', () => {
	it('valida la nueva tool admin_richtext_propose (schema estricto)', () => {
		assert.equal(adminRichTextProposeTool.name, ADMIN_RICHTEXT_PROPOSE_TOOL_NAME);
		assert.equal(ADMIN_RICHTEXT_PROPOSE_TOOL_NAME, 'admin_richtext_propose');
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'Mejorar párrafo',
				operations: [{ op: 'replace_node', ref: '1', content: { markdown: 'Hola **mundo**' } }],
			}).success,
			true,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'Rehacer',
				baseRevision: 'rt-12345678',
				operations: [
					{
						op: 'replace_doc',
						blocks: [{ blockType: 'richContent', content: 'Dato' }],
					},
				],
			}).success,
			true,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: [{ op: 'delete_node', ref: 'not-a-ref' }],
			}).success,
			false,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: [],
			}).success,
			false,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: Array.from({ length: 21 }, () => ({ op: 'delete_node', ref: '0' })),
			}).success,
			false,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: [{ op: 'replace_doc' }],
			}).success,
			false,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'x'.repeat(201),
				operations: [{ op: 'delete_node', ref: '0' }],
			}).success,
			false,
		);
		assert.equal(
			adminRichTextProposeTool.input.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: [{ op: 'delete_node', ref: '0', extra: true }],
			}).success,
			false,
		);
	});

	it('rechaza admin_set_form_fields sobre richText con editor montado sin mutar el lote', () => {
		const fields = [fieldsTitle(), richFieldMeta()];
		const draft: Record<string, unknown> = { title: 'Old', rich_body: makeRichDoc() };
		const form = registerRichFormBridge({ draft, fields });
		const editor = registerMockRichEditor('rich_body', draft.rich_body, fields[1].blocks, 'es');
		try {
			assert.throws(
				() =>
					applyFormFieldChanges([
						{ path: 'title', value: 'New' },
						{ path: 'rich_body', value: { type: 'doc', content: [{ type: 'paragraph' }] } },
					]),
				/admin_richtext_propose/,
			);
			// Atómico: no aplica el otro campo del lote.
			assert.equal(draft.title, 'Old');
			assert.equal(form.writes(), 0);
		} finally {
			editor.unregister();
			form.unregister();
		}
	});

	it('sin editor montado normaliza Markdown a RichTextDoc y rechaza valores inválidos', () => {
		const richMeta = richFieldMeta();
		const fields = [fieldsTitle(), richMeta];
		const draft: Record<string, unknown> = { title: 'Old', rich_body: null };
		const form = registerRichFormBridge({ draft, fields });
		try {
			const applied = applyFormFieldChanges([
				{ path: 'rich_body', value: '## Hola\n\nTexto con **negrita**' },
			]);
			assert.equal(applied.applied, 1);
			const doc = draft.rich_body as any;
			assert.equal(doc.type, 'doc');
			assert.deepEqual(
				doc.content.map((node: any) => node.type),
				['h2', 'paragraph'],
			);
			// Nunca guarda el string Markdown crudo.
			assert.notEqual(typeof draft.rich_body, 'string');

			// Bloque estructurado con id canonicalizado y contenido validado.
			applyFormFieldChanges([
				{
					path: 'rich_body',
					value: {
						type: 'doc',
						content: [
							{ type: 'flexiBlock', attrs: { blockType: 'richContent', content: 'Hola' } },
						],
					},
				},
			]);
			const block = (draft.rich_body as any).content[0];
			assert.equal(block.attrs.blockType, 'richContent');
			assert.equal(typeof block.attrs.id, 'string');

			assert.throws(
				() =>
					applyFormFieldChanges([
						{ path: 'rich_body', value: { not: 'a doc' } },
					]),
				/richText inválido/,
			);
			assert.throws(
				() =>
					applyFormFieldChanges([
						{
							path: 'rich_body',
							value: {
								type: 'doc',
								content: [{ type: 'flexiBlock', attrs: { blockType: 'unknown' } }],
							},
						},
					]),
				/no está permitido/,
			);
			assert.throws(
				() => applyFormFieldChanges([{ path: 'rich_body', value: '<div>HTML</div>' }]),
				/HTML/,
			);
			assert.throws(
				() => applyFormFieldChanges([{ path: 'rich_body', value: '{"type":"doc"' }]),
				/JSON inválido/,
			);
			assert.throws(
				() => applyFormFieldChanges([{ path: 'rich_body', value: '{"foo":1}' }]),
				/no es un documento richText/,
			);
			// Un JSON string con un documento richText válido se acepta y normaliza.
			applyFormFieldChanges([{ path: 'rich_body', value: JSON.stringify(makeRichDoc()) }]);
			assert.equal((draft.rich_body as any).type, 'doc');
			assert.equal((draft.rich_body as any).content.length, 3);
		} finally {
			form.unregister();
		}
	});
});

describe('richText editing: puente, propuestas y transacciones (Fases 2–3)', () => {
	it('prepara/aplica operaciones por ref y protege flexiBlock', () => {
		const base = makeRichDoc();
		const result = prepareRichTextOperations(
			base,
			[
				{ op: 'replace_node', ref: '0', content: { markdown: 'Nuevo **texto**' } },
				{ op: 'insert_after', ref: '1', content: { text: 'Insertado' } },
			],
			{ blocks: [{ slug: 'richContent', fields: [{ name: 'content' }] }] },
		);
		assert.equal(result.ok, true);
		if (!result.ok) return;
		assert.equal((result.doc.content as any[]).length, 4);
		assert.equal((result.doc.content as any[])[0].content[1].marks[0].type, 'bold');
		assert.equal((result.doc.content as any[])[2].content[0].text, 'Insertado');
		assert.equal((result.doc.content as any[])[3].attrs.id, 'blk-1');

		const deleteBlock = applyRichTextOperationsToDoc(base, [
			{ op: 'delete_node', ref: '2' },
		]);
		assert.equal(deleteBlock.ok, true);
		if (deleteBlock.ok) {
			assert.deepEqual(
				(deleteBlock.doc.content as any[]).map((node) => node.type),
				['paragraph', 'paragraph'],
			);
		}

		const replaceDocProtected = prepareRichTextOperations(
			base,
			[{ op: 'replace_doc', markdown: 'Solo texto' }],
			{ blocks: [{ slug: 'richContent', fields: [{ name: 'content' }] }] },
		);
		assert.equal(replaceDocProtected.ok, false);
		if (!replaceDocProtected.ok) assert.match(replaceDocProtected.error, /flexiBlock/);

		const replaceDocWithBlock = prepareRichTextOperations(
			base,
			[{ op: 'replace_doc', blocks: [{ blockType: 'richContent', id: 'blk-1', content: 'Ok' }] }],
			{ blocks: [{ slug: 'richContent', fields: [{ name: 'content' }] }] },
		);
		assert.equal(replaceDocWithBlock.ok, true);
		if (replaceDocWithBlock.ok) {
			// El diff inline necesita el documento antiguo/nuevo, no solo métricas.
			const replaceOp = replaceDocWithBlock.operations[0] as any;
			assert.equal(replaceOp.before?.type, 'doc');
			assert.equal(replaceOp.after?.type, 'doc');
			assert.equal(replaceOp.after?.content?.[0]?.type, 'flexiBlock');
		}

		const updateBlock = prepareRichTextOperations(
			base,
			[{ op: 'update_block', ref: '2', attrs: { content: 'Actualizado' } }],
			{ blocks: [{ slug: 'richContent', fields: [{ name: 'content' }] }] },
		);
		assert.equal(updateBlock.ok, true);
		if (updateBlock.ok) {
			const attrs = (updateBlock.doc.content as any[])[2].attrs;
			assert.equal(attrs.id, 'blk-1');
			assert.equal(attrs.content, 'Actualizado');
		}

		const overlap = prepareRichTextOperations(base, [
			{ op: 'delete_node', ref: '0' },
			{ op: 'replace_node', ref: '0', content: { text: 'x' } },
		]);
		assert.equal(overlap.ok, false);

		// replace_node de un contenedor por varios bloques; insert con text inline se envuelve en párrafo.
		const containerDoc = {
			type: 'doc' as const,
			content: [
				{
					type: 'blockquote',
					content: [
						{ type: 'paragraph', content: [{ type: 'text', text: 'Cita' }] },
					],
				},
			],
		};
		const replaced = prepareRichTextOperations(containerDoc, [
			{ op: 'replace_node', ref: '0', content: { markdown: 'Uno\n\nDos' } },
		]);
		assert.equal(replaced.ok, true);
		if (replaced.ok) {
			assert.deepEqual(
				(replaced.doc.content as any[]).map((node) => node.type),
				['paragraph', 'paragraph'],
			);
			assert.equal((replaced.doc.content as any[])[1].content[0].text, 'Dos');
		}
		const inserted = prepareRichTextOperations(containerDoc, [
			{ op: 'insert_after', ref: '0', content: { text: 'Después', inline: true } },
		]);
		assert.equal(inserted.ok, true);
		if (inserted.ok) {
			assert.equal((inserted.doc.content as any[])[1].type, 'paragraph');
			assert.equal((inserted.doc.content as any[])[1].content[0].text, 'Después');
		}

		// replace_nodes: reemplaza un rango contiguo de nodos hermanos.
		const multiDoc = {
			type: 'doc' as const,
			content: [
				{ type: 'h2', content: [{ type: 'text', text: 'Título' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'Párrafo' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'Tercero' }] },
			],
		};
		const multi = prepareRichTextOperations(multiDoc, [
			{
				op: 'replace_nodes',
				refs: ['0', '1'],
				content: { markdown: '## Nuevo título\n\nNuevo párrafo' },
			},
		]);
		assert.equal(multi.ok, true);
		if (multi.ok) {
			assert.deepEqual(
				(multi.doc.content as any[]).map((node) => node.type),
				['h2', 'paragraph', 'paragraph'],
			);
			assert.equal((multi.doc.content as any[])[0].content[0].text, 'Nuevo título');
			assert.equal((multi.doc.content as any[])[1].content[0].text, 'Nuevo párrafo');
			assert.equal((multi.doc.content as any[])[2].content[0].text, 'Tercero');
			assert.deepEqual(multi.operations[0]!.target.refs, ['0', '1']);
			assert.equal((multi.operations[0]!.before as any[]).length, 2);
		}
		const nonContiguous = prepareRichTextOperations(multiDoc, [
			{ op: 'replace_nodes', refs: ['0', '2'], content: { markdown: 'X' } },
		]);
		assert.equal(nonContiguous.ok, false);
	});

	it('crea propuestas, acepta total/por operación, descarta y marca stale/superseded', async () => {
		const blocks = richFieldMeta().blocks;
		const editor = registerMockRichEditor('rich_body', makeRichDoc(), blocks);
		const events: Array<string | null> = [];
		const unsubscribe = subscribeRichTextBridge((event) => {
			if (event.fieldPath === 'rich_body') events.push(event.proposal?.status ?? null);
		});
		try {
			const bridge = getRichTextFieldBridge('rich_body')!;
			const snapshot = bridge.getSnapshot()!;
			assert.equal(snapshot.revision, richTextRevision(makeRichDoc() as any));
			assert.equal(snapshot.outline.length, 3);
			assert.equal(bridge.getSchema().blocks[0].slug, 'richContent');

			const first = bridge.propose({
				summary: 'Dos cambios',
				baseRevision: snapshot.revision,
				operations: [
					{ op: 'replace_node', ref: '0', content: { text: 'Cambiado', inline: true } },
					{ op: 'insert_after', ref: '1', content: { markdown: 'Añadido' } },
				],
			});
			assert.equal(first.ok, true);
			if (!first.ok) return;
			assert.equal(first.proposal.status, 'pending');
			assert.equal(first.proposal.operations.length, 2);
			assert.equal(bridge.getActiveProposal()?.id, first.proposal.id);
			assert.equal(events.at(-1), 'pending');

			// Edición del usuario → stale y la promesa de decisión se resuelve.
			const waitStale = waitForRichTextDecision(first.proposal.id);
			editor.setDoc({
				type: 'doc',
				content: [
					{ type: 'paragraph', content: [{ type: 'text', text: 'Editado por el usuario' }] },
				],
			});
			notifyRichTextEditorChanged('rich_body', undefined);
			const stale = await waitStale;
			assert.equal(stale.status, 'stale');
			assert.equal(stale.appliedOperations, 0);
			assert.equal(getRichTextProposal(first.proposal.id)?.status, 'stale');
			assert.equal(bridge.getActiveProposal(), null);
			editor.setDoc(makeRichDoc());

			// Superseded por una nueva propuesta pendiente.
			const p1 = proposeRichText({
				fieldPath: 'rich_body',
				summary: 'Uno',
				operations: [{ op: 'replace_node', ref: '0', content: { text: 'A', inline: true } }],
			});
			assert.equal(p1.ok, true);
			if (!p1.ok) return;
			const waitP1 = waitForRichTextDecision(p1.proposal.id);
			const p2 = proposeRichText({
				fieldPath: 'rich_body',
				summary: 'Dos',
				operations: [
					{ op: 'replace_node', ref: '0', content: { text: 'B', inline: true } },
					{ op: 'delete_node', ref: '1' },
				],
			});
			assert.equal(p2.ok, true);
			if (!p2.ok) return;
			assert.equal((await waitP1).status, 'superseded');
			assert.equal(getRichTextProposal(p1.proposal.id)?.status, 'superseded');

			// Aceptar solo una operación mantiene el resto pendientes y la propuesta activa.
			const waitP2 = waitForRichTextDecision(p2.proposal.id);
			const partial = acceptRichTextProposal(p2.proposal.id, {
				operationIds: [p2.proposal.operations[0].id],
			});
			assert.equal(partial.status, 'pending');
			assert.equal(partial.appliedOperations, 1);
			const afterPartial = editor.getDoc() as any;
			assert.equal(afterPartial.content[0].content[0].text, 'B');
			assert.equal(afterPartial.content[1].content[0].text, 'Segundo párrafo');
			assert.equal(getRichTextProposal(p2.proposal.id)?.operations[0].status, 'applied');
			assert.equal(getRichTextProposal(p2.proposal.id)?.operations[1].status, 'pending');
			assert.equal(bridge.getActiveProposal()?.id, p2.proposal.id);
			// Descartar la operación restante resuelve la espera sin perder lo aplicado.
			const restDiscarded = discardRichTextProposal(p2.proposal.id, 'Discarded by the user.', {
				operationIds: [p2.proposal.operations[1].id],
			});
			assert.equal(restDiscarded.status, 'accepted');
			assert.equal(restDiscarded.appliedOperations, 1);
			assert.match(restDiscarded.message ?? '', /1 of 2 operations applied/);
			assert.equal((await waitP2).status, 'accepted');
			assert.equal(bridge.getActiveProposal(), null);

			// Descartar no muta el documento y resuelve la espera.
			const p3 = proposeRichText({
				fieldPath: 'rich_body',
				summary: 'Descartable',
				operations: [{ op: 'delete_node', ref: '1' }],
			});
			assert.equal(p3.ok, true);
			if (!p3.ok) return;
			const before = JSON.stringify(editor.getDoc());
			const waitP3 = waitForRichTextDecision(p3.proposal.id);
			const discarded = discardRichTextProposal(p3.proposal.id);
			assert.equal(discarded.status, 'rejected');
			assert.equal((await waitP3).status, 'rejected');
			assert.equal(JSON.stringify(editor.getDoc()), before);

			// Abortar la espera descarta la propuesta.
			const p4 = proposeRichText({
				fieldPath: 'rich_body',
				summary: 'Abortada',
				operations: [{ op: 'delete_node', ref: '0' }],
			});
			assert.equal(p4.ok, true);
			if (!p4.ok) return;
			const controller = new AbortController();
			const waitP4 = waitForRichTextDecision(p4.proposal.id, controller.signal);
			controller.abort();
			assert.equal((await waitP4).status, 'rejected');
			assert.equal(getRichTextProposal(p4.proposal.id)?.status, 'rejected');
		} finally {
			unsubscribe();
			editor.unregister();
		}
	});

	it('mantiene pendientes y remapea refs al aceptar operaciones de una en una', async () => {
		const multiDoc = {
			type: 'doc' as const,
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'Uno' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'Dos' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'Tres' }] },
			],
		};
		const editor = registerMockRichEditor('rich_body', multiDoc);
		try {
			const bridge = getRichTextFieldBridge('rich_body')!;
			const proposed = bridge.propose({
				summary: 'Dos cambios',
				operations: [
					{ op: 'insert_after', ref: '0', content: { text: 'Intercalado' } },
					{ op: 'replace_node', ref: '2', content: { text: 'Tres reescrito', inline: true } },
				],
			});
			assert.equal(proposed.ok, true, JSON.stringify(proposed));
			if (!proposed.ok) return;
			const wait = waitForRichTextDecision(proposed.proposal.id);
			const first = acceptRichTextProposal(proposed.proposal.id, {
				operationIds: [proposed.proposal.operations[0].id],
			});
			assert.equal(first.status, 'pending');
			assert.equal(first.appliedOperations, 1);
			const active = getActiveRichTextProposal('rich_body')!;
			assert.equal(active.operations[1].status, 'pending');
			assert.equal(active.operations[1].target.ref, '3');
			const afterFirst = editor.getDoc() as any;
			assert.equal(afterFirst.content.length, 4);
			assert.equal(afterFirst.content[1].content[0].text, 'Intercalado');
			assert.equal(afterFirst.content[3].content[0].text, 'Tres');
			const second = acceptRichTextProposal(proposed.proposal.id);
			assert.equal(second.status, 'accepted');
			assert.equal(second.appliedOperations, 2);
			const result = await wait;
			assert.equal(result.status, 'accepted');
			assert.equal(result.appliedOperations, 2);
			const afterSecond = editor.getDoc() as any;
			assert.equal(afterSecond.content[3].content[0].text, 'Tres reescrito');
			assert.equal(getActiveRichTextProposal('rich_body'), null);
		} finally {
			editor.unregister();
		}
	});

	it('rechaza baseRevision obsoleta al proponer y conserva la selección en el contexto de chat', () => {
		const editor = registerMockRichEditor('rich_body', makeRichDoc());
		try {
			const stale = proposeRichText({
				fieldPath: 'rich_body',
				summary: 'Vieja',
				baseRevision: 'rt-00000000',
				operations: [{ op: 'delete_node', ref: '0' }],
			});
			assert.equal(stale.ok, false);
			if (!stale.ok && 'stale' in stale) {
				assert.equal(stale.stale, true);
				assert.match(stale.revision, /^rt-/);
			}
			setRichTextSelection('rich_body', undefined, {
				from: 1,
				to: 5,
				empty: false,
				text: 'Prim',
				ref: '0',
			});
			const context = getRichTextChatContext();
			assert.equal(context?.fieldPath, 'rich_body');
			assert.equal(context?.ref, '0');
			assert.equal(context?.selectionText, 'Prim');
		} finally {
			editor.unregister();
		}
	});

	it('runRichTextProposeTool espera la decisión del usuario sobre el editor montado', async () => {
		const richMeta = richFieldMeta({ localized: true });
		const fields = [richMeta];
		const draft: Record<string, unknown> = { rich_body: makeRichDoc() };
		const form = registerRichFormBridge({ draft, fields });
		const editor = registerMockRichEditor('rich_body', makeRichDoc(), richMeta.blocks, 'es');
		try {
			const pending = runRichTextProposeTool({
				path: 'rich_body',
				summary: 'Reescribir primero',
				operations: [{ op: 'replace_node', ref: '0', content: { text: 'Nuevo', inline: true } }],
			});
			await Promise.resolve();
			const active = getActiveRichTextProposal('rich_body', 'es');
			assert.ok(active, 'la propuesta se crea en el puente del editor');
			assert.equal(form.writes(), 0);
			const accepted = acceptRichTextProposal(active!.id);
			assert.equal(accepted.status, 'accepted');
			const result = await pending;
			assert.equal(result.status, 'accepted');
			assert.equal(result.appliedOperations, 1);
			assert.equal((editor.getDoc() as any).content[0].content[0].text, 'Nuevo');
			assert.match(result.revision ?? '', /^rt-/);
		} finally {
			editor.unregister();
			form.unregister();
		}
	});

	it('runRichTextProposeTool descarta la propuesta si se rechaza o se aborta la espera', async () => {
		const richMeta = richFieldMeta({ localized: true });
		const fields = [richMeta];
		const draft: Record<string, unknown> = { rich_body: makeRichDoc() };
		const form = registerRichFormBridge({ draft, fields });
		const editor = registerMockRichEditor('rich_body', makeRichDoc(), richMeta.blocks, 'es');
		try {
			const pending = runRichTextProposeTool({
				path: 'rich_body',
				summary: 'Descartable',
				operations: [{ op: 'delete_node', ref: '1' }],
			});
			await Promise.resolve();
			const active = getActiveRichTextProposal('rich_body', 'es');
			assert.ok(active);
			discardRichTextProposal(active!.id);
			const rejected = await pending;
			assert.equal(rejected.status, 'rejected');
			assert.equal(rejected.appliedOperations, 0);
			assert.equal(getActiveRichTextProposal('rich_body', 'es'), null);

			const controller = new AbortController();
			const pendingAbort = runRichTextProposeTool(
				{
					path: 'rich_body',
					summary: 'Abortable',
					operations: [{ op: 'delete_node', ref: '0' }],
				},
				{ signal: controller.signal },
			);
			await Promise.resolve();
			const activeAbort = getActiveRichTextProposal('rich_body', 'es');
			assert.ok(activeAbort);
			controller.abort();
			const aborted = await pendingAbort;
			assert.equal(aborted.status, 'rejected');
			assert.equal(getActiveRichTextProposal('rich_body', 'es'), null);
			assert.equal((editor.getDoc() as any).content.length, 3);
		} finally {
			editor.unregister();
			form.unregister();
		}
	});

	it('runRichTextProposeTool aplica al draft sin editor y devuelve stale si cambió la revisión', async () => {
		const richMeta = richFieldMeta();
		const fields = [richMeta];
		const draft: Record<string, unknown> = { rich_body: makeRichDoc() };
		const form = registerRichFormBridge({ draft, fields });
		try {
			const currentRevision = richTextRevision(makeRichDoc() as any);
			const stale = await runRichTextProposeTool({
				path: 'rich_body',
				summary: 'Vieja',
				baseRevision: 'rt-00000000',
				operations: [{ op: 'delete_node', ref: '1' }],
			});
			assert.equal(stale.status, 'stale');
			assert.equal(form.writes(), 0);

			const result = await runRichTextProposeTool({
				path: 'rich_body',
				summary: 'Borrar segundo',
				baseRevision: currentRevision,
				operations: [{ op: 'delete_node', ref: '1' }],
			});
			assert.equal(result.status, 'accepted');
			assert.equal(result.appliedOperations, 1);
			assert.equal(form.writes(), 1);
			const stored = draft.rich_body as any;
			assert.deepEqual(
				stored.content.map((node: any) => node.type),
				['paragraph', 'flexiBlock'],
			);
			assert.equal(stored.content[1].attrs.id, 'blk-1');
		} finally {
			form.unregister();
		}
	});
});

