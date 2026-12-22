import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { compile } from 'svelte/compiler';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import {
	applyFormFieldChanges,
	bridgeChatContext,
	getDocFormBridge,
	hasDocFormBridge,
	registerDocFormBridge,
} from '../../../packages/astro/src/lib/admin-docform-bridge';
import { validateFormFieldPath } from '../../../packages/astro/src/lib/admin-form-path';
import {
	buildFieldReference,
	collectFormFieldContexts,
	compactFieldContextValue,
	formatAiFieldDraftValue,
	readDraftPathValue,
	readFormFieldContexts,
} from '../../../packages/astro/src/lib/admin-form-context';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';
import {
	adminReadFormFieldsTool,
	adminSetFormFieldsTool,
	isCompatibleAdminChatDescriptor,
	serializeAiFieldValue,
} from '@flexicms/ai';

const adminFormFields: FormFieldMeta[] = [
	{ name: 'title', type: 'text', label: 'Title', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
	{
		name: 'type',
		type: 'select',
		label: 'Type',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		options: [
			{ label: 'Low Impact', value: 'lowImpact' },
			{ label: 'Featured', value: 'featured' },
			{ label: 'same', value: 'same' },
		],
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
			{ name: 'title', type: 'text', label: 'SEO title', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
			{ name: 'description', type: 'textarea', label: 'Description', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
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
			{ name: 'url', type: 'text', label: 'URL', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
		],
	},
	{
		name: 'content',
		type: 'blocks',
		label: 'Content',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		blocks: [
			{
				slug: 'hero',
				label: 'Hero',
				fields: [
					{ name: 'heading', type: 'text', label: 'Heading', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
					{
						name: 'variant',
						type: 'select',
						label: 'Variant',
						required: false,
						allowedCreate: true,
						allowedUpdate: true,
						allowedRead: true,
						options: [{ label: 'Big', value: 'big' }],
					},
				],
			},
		],
	},
	{ name: 'rich', type: 'richText', label: 'Rich', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
	{ name: 'joined', type: 'join', label: 'Joined', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
];

const sampleDraft: Record<string, unknown> = {
	title: 'Old',
	seo: { title: 'Old SEO', description: 'Keep' },
	gallery: [{ url: 'a' }, { url: 'b' }],
	content: [{ blockType: 'hero', heading: 'Hola' }],
	rich: null,
};

describe('admin_set_form_fields: contrato y paths del formulario', () => {
	it('define la client tool built-in con schema de changes cerrado', () => {
		assert.equal(adminSetFormFieldsTool.name, 'admin_set_form_fields');
		assert.equal(adminSetFormFieldsTool.scope, 'admin');
		assert.equal(adminSetFormFieldsTool.kind, 'client');
		assert.equal(
			adminSetFormFieldsTool.input.safeParse({ changes: [{ path: 'title', value: 'x' }] }).success,
			true,
		);
		assert.equal(adminSetFormFieldsTool.input.safeParse({ changes: [] }).success, false);
		assert.equal(
			adminSetFormFieldsTool.input.safeParse({
				changes: Array.from({ length: 51 }, () => ({ path: 'title', value: 'x' })),
			}).success,
			false,
		);
	});

	it('valida paths contra campos + draft (groups, arrays con índice, blocks, rechaza sistema/join)', () => {
		assert.equal(validateFormFieldPath(adminFormFields, sampleDraft, 'title'), true);
		assert.equal(validateFormFieldPath(adminFormFields, sampleDraft, 'seo.title'), true);
		assert.equal(validateFormFieldPath(adminFormFields, sampleDraft, 'gallery.0.url'), true);
		assert.equal(validateFormFieldPath(adminFormFields, sampleDraft, 'content.0.heading'), true);
		assert.equal(validateFormFieldPath(adminFormFields, sampleDraft, 'rich'), true);

		for (const bad of [
			'',
			'.title',
			'title.',
			'seo.unknown',
			'gallery.2.url',
			'gallery.url',
			'gallery.0',
			'content.0.unknown',
			'content.1.heading',
			'id',
			'_status',
			'createdAt',
			'joined',
		]) {
			assert.equal(
				validateFormFieldPath(adminFormFields, sampleDraft, bad),
				false,
				`path '${bad}' should be invalid`,
			);
		}
		// Un group ausente se puede crear; el array inexistente en draft no.
		assert.equal(validateFormFieldPath(adminFormFields, {}, 'seo.title'), true);
		assert.equal(validateFormFieldPath(adminFormFields, {}, 'gallery.0.url'), false);
	});

	it('aplica changes de forma atómica mediante el puente y lo limpia al desregistrar', () => {
		assert.equal(hasDocFormBridge(), false);
		assert.throws(() => applyFormFieldChanges([{ path: 'title', value: 'x' }]), /form/);

		let draft = structuredClone(sampleDraft);
		const calls: Array<[string, unknown]> = [];
		const unregister = registerDocFormBridge({
			updateDraftPath(path, value) {
				calls.push([path, value]);
				const parts = path.split('.');
				let current: any = draft;
				for (let index = 0; index < parts.length - 1; index++) {
					const part = parts[index];
					const next = parts[index + 1];
					const key = /^\d+$/.test(part) ? Number(part) : part;
					if (current[key] === undefined || current[key] === null) {
						current[key] = /^\d+$/.test(next) ? [] : {};
					} else if (Array.isArray(current[key])) {
						current[key] = [...current[key]];
					} else if (typeof current[key] === 'object') {
						current[key] = { ...current[key] };
					}
					current = current[key];
				}
				const last = parts[parts.length - 1];
				const tail = /^\d+$/.test(last) ? Number(last) : last;
				current[tail] = value;
			},
			validatePath: (path) => validateFormFieldPath(adminFormFields, draft, path),
			snapshot: () => structuredClone(draft),
			restore: (snapshot) => {
				draft = snapshot as Record<string, unknown>;
			},
			document: { collection: 'pages', id: 'doc-1' },
			getLocale: () => 'es',
		});
		assert.equal(hasDocFormBridge(), true);
		assert.equal(getDocFormBridge()?.document?.collection, 'pages');
		assert.deepEqual(bridgeChatContext(), {
			formMounted: true,
			collection: 'pages',
			docId: 'doc-1',
			locale: 'es',
		});

		const result = applyFormFieldChanges([
			{ path: 'seo.title', value: 'New SEO' },
			{ path: 'gallery.0.url', value: 'new-url' },
		]);
		assert.deepEqual(result, { applied: 2 });
		assert.deepEqual(draft.seo, { title: 'New SEO', description: 'Keep' });
		assert.deepEqual(draft.gallery, [{ url: 'new-url' }, { url: 'b' }]);
		assert.equal(calls.length, 2);

		// Lote inválido: no aplica ninguno.
		const before = structuredClone(draft);
		const callsBefore = calls.length;
		assert.throws(
			() =>
				applyFormFieldChanges([
					{ path: 'title', value: 'Changed' },
					{ path: 'gallery.9.url', value: 'invalid' },
				]),
			/Unknown form field path/,
		);
		assert.deepEqual(draft, before);
		assert.equal(calls.length, callsBefore);

		unregister();
		assert.equal(hasDocFormBridge(), false);
	});
});

describe('contexto de campo y referencias @campo (F9)', () => {
	it('resume campos editables con paths de updateDraftPath y respeta el límite', () => {
		const fields: FormFieldMeta[] = [
			{ name: 'title', type: 'text', label: 'Título', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
			{
				name: 'layout',
				type: 'row',
				label: 'Row',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
				fields: [
					{ name: 'slug', type: 'text', label: 'Slug', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true, localized: true },
				],
			} as any,
			{
				name: 'seo',
				type: 'group',
				label: 'SEO',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
				fields: [
					{ name: 'title', type: 'text', label: 'SEO title', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
					{ name: 'description', type: 'textarea', label: 'Description', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
				],
			},
			{
				name: 'tabs',
				type: 'tabs',
				label: 'Tabs',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
				tabs: [
					{
						label: 'Main',
						fields: [
							{ name: 'subtitle', type: 'text', label: 'Subtitle', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
						],
					},
					{
						name: 'meta',
						label: 'Meta',
						fields: [
							{ name: 'keywords', type: 'text', label: 'Keywords', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true, hasMany: true },
						],
					},
				],
			} as any,
			{
				name: 'gallery',
				type: 'array',
				label: 'Gallery',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
				fields: [
					{ name: 'url', type: 'text', label: 'URL', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
				],
			},
			{ name: 'rich', type: 'richText', label: 'Rich', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
			{ name: 'joined', type: 'join', label: 'Joined', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
			{ name: 'note', type: 'ui', label: 'Note', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
			{ name: '_status', type: 'text', label: 'Status', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
		];
		const contexts = collectFormFieldContexts(fields, 'en', 'en');
		assert.deepEqual(
			contexts.map((entry) => entry.path),
			['title', 'slug', 'seo.title', 'seo.description', 'subtitle', 'meta.keywords', 'gallery', 'rich'],
		);
		const byPath = new Map(contexts.map((entry) => [entry.path, entry]));
		assert.equal(byPath.get('title')?.label, 'Título');
		assert.equal(byPath.get('slug')?.localized, true);
		assert.equal(byPath.get('gallery')?.type, 'array');
		assert.equal(byPath.get('meta.keywords')?.hasMany, true);
		assert.equal(byPath.get('joined'), undefined);
		assert.equal(byPath.get('note'), undefined);
		assert.equal(byPath.get('_status'), undefined);
		assert.equal(collectFormFieldContexts(fields, 'en', 'en', 2).length, 2);
		assert.equal(collectFormFieldContexts(fields, 'en', 'en', 10_000).length, contexts.length);
	});

	it('incluye los bloques permitidos y sus campos en el contexto de un campo blocks', () => {
		const contexts = collectFormFieldContexts(adminFormFields, 'en', 'en');
		const content = contexts.find((entry) => entry.path === 'content');
		assert.deepEqual(content?.blocks, [
			{
				slug: 'hero',
				label: 'Hero',
				fields: [
					{ path: 'heading', label: 'Heading', type: 'text' },
					{
						path: 'variant',
						label: 'Variant',
						type: 'select',
						options: [{ value: 'big', label: 'Big' }],
					},
				],
			},
		]);
		const typeField = contexts.find((entry) => entry.path === 'type');
		assert.deepEqual(typeField?.options, [
			{ value: 'lowImpact', label: 'Low Impact' },
			{ value: 'featured', label: 'Featured' },
			{ value: 'same' },
		]);
		assert.equal(
			compactFieldContextValue('blocks', [
				{ id: 'row-uuid', _key: 'k1', blockType: 'hero', heading: 'Hola' },
				{ id: 'row-uuid-2', _key: 'k2', blockType: 'hero', heading: 'Adiós' },
			]),
			'[{"id":"row-uuid","blockType":"hero","heading":"Hola"},{"id":"row-uuid-2","blockType":"hero","heading":"Adiós"}]',
		);
		// admin_read_form_fields: schema acotado y respuesta con solo lo pedido.
		assert.equal(adminReadFormFieldsTool.name, 'admin_read_form_fields');
		assert.equal(adminReadFormFieldsTool.scope, 'admin');
		assert.equal(adminReadFormFieldsTool.kind, 'client');
		assert.equal(adminReadFormFieldsTool.input.safeParse({ paths: ['type'] }).success, true);
		assert.equal(adminReadFormFieldsTool.input.safeParse({ paths: [] }).success, false);
		assert.equal(adminReadFormFieldsTool.input.safeParse({}).success, false);
		assert.equal(
			adminReadFormFieldsTool.input.safeParse({
				paths: Array.from({ length: 11 }, (_, i) => `f${i}`),
			}).success,
			false,
		);

		const draft: Record<string, unknown> = {
			...sampleDraft,
			type: 'lowImpact',
			content: [{ id: 'row-1', _key: 'k1', blockType: 'hero', heading: 'Hola' }],
			rich: {
				type: 'doc',
				content: [
					{ type: 'paragraph', content: [{ type: 'text', text: 'Texto rico' }] },
				],
			},
		};
		const readResult = readFormFieldContexts(
			{
				getFields: () => contexts,
				getFieldValue: (path) => readDraftPathValue(draft, path),
			},
			['type', 'rich', 'content', 'missing', 'type'],
		);
		assert.deepEqual(readResult.notFound, ['missing']);
		assert.equal(readResult.fields.length, 3);
		const readType = readResult.fields.find((entry) => entry.path === 'type');
		assert.equal(readType?.value, 'lowImpact');
		assert.deepEqual(readType?.options, [
			{ value: 'lowImpact', label: 'Low Impact' },
			{ value: 'featured', label: 'Featured' },
			{ value: 'same' },
		]);
		assert.equal(
			readResult.fields.find((entry) => entry.path === 'rich')?.value,
			'Texto rico',
		);
		const readContent = readResult.fields.find((entry) => entry.path === 'content');
		assert.equal(readContent?.value, '[{"id":"row-1","blockType":"hero","heading":"Hola"}]');
		assert.equal(readContent?.blocks?.[0]?.slug, 'hero');

		// El presupuesto compartido acota también los campos anidados de bloques.
		const bigBlocks = [
			{
				name: 'sections',
				type: 'blocks',
				label: 'Sections',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
				blocks: [
					{
						slug: 'hero',
						label: 'Hero',
						fields: [
							{ name: 'heading', type: 'text', label: 'Heading', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
						],
					},
					{
						slug: 'gallery',
						label: 'Gallery',
						fields: [
							{ name: 'images', type: 'text', label: 'Images', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
						],
					},
				],
			},
		] as FormFieldMeta[];
		const limited = collectFormFieldContexts(bigBlocks, 'en', 'en', 3);
		assert.equal(limited.length, 1);
		assert.equal(limited[0].blocks?.length, 1);
		assert.equal(limited[0].blocks?.[0]?.slug, 'hero');
	});

	it('lee el draft, compacta richText, trunca valores y construye referencias', () => {
		assert.equal(readDraftPathValue(sampleDraft, 'seo.title'), 'Old SEO');
		assert.equal(readDraftPathValue(sampleDraft, 'gallery.1.url'), 'b');
		assert.equal(readDraftPathValue(sampleDraft, 'content.0.heading'), 'Hola');
		assert.equal(readDraftPathValue(sampleDraft, 'gallery.url'), undefined);
		assert.equal(readDraftPathValue(sampleDraft, 'missing.path'), undefined);
		assert.equal(readDraftPathValue(null, 'title'), undefined);

		const rich = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'Hola' },
						{ type: 'text', text: 'mundo' },
					],
				},
			],
		};
		assert.equal(compactFieldContextValue('richText', rich), 'Hola\nmundo');
		assert.equal(compactFieldContextValue('text', 'abc'), 'abc');
		assert.equal(compactFieldContextValue('text', 'abcdefgh', 5), 'abcd…');
		assert.equal(compactFieldContextValue('text', undefined), undefined);
		assert.equal(serializeAiFieldValue({ a: 1 }, 100), '{"a":1}');
		assert.equal(serializeAiFieldValue('x'.repeat(30), 10), `${'x'.repeat(9)}…`);

		assert.deepEqual(
			buildFieldReference({
				path: 'seo.description',
				label: 'Description',
				fieldType: 'textarea',
				value: 'Keep',
			}),
			{
				path: 'seo.description',
				label: 'Description',
				fieldType: 'textarea',
				value: 'Keep',
			},
		);
		const truncated = buildFieldReference({
			path: 'body',
			fieldType: 'text',
			value: 'y'.repeat(2500),
			maxChars: 20,
		});
		assert.equal((truncated.value as string).length, 20);
	});

	it('las escrituras de la IA no avanzan la revisión de usuario y cierran el marcador en error', () => {
		let draft = structuredClone(sampleDraft);
		let revision = 0;
		let aiDepth = 0;
		const unregister = registerDocFormBridge({
			updateDraftPath(path, value) {
				if (aiDepth === 0) revision += 1;
				const parts = path.split('.');
				let current: any = draft;
				for (let index = 0; index < parts.length - 1; index++) {
					const part = parts[index];
					current = current[part] ?? (current[part] = /^\d+$/.test(parts[index + 1]) ? [] : {});
				}
				current[parts[parts.length - 1]] = value;
			},
			validatePath: (path) => validateFormFieldPath(adminFormFields, draft, path),
			getFields: () => collectFormFieldContexts(adminFormFields, 'en', 'en'),
			getFieldValue: (path) => readDraftPathValue(draft, path),
			getActiveField: () => 'title',
			getRevision: () => revision,
			getFieldRevision: () => revision,
			beginAiWrites: () => {
				aiDepth += 1;
			},
			endAiWrites: () => {
				aiDepth = Math.max(0, aiDepth - 1);
			},
		});
		try {
			const bridge = getDocFormBridge();
			assert.equal(bridge?.getFields?.().length, 7);
			assert.equal(bridge?.getFieldValue?.('seo.title'), 'Old SEO');
			assert.equal(bridge?.getActiveField?.(), 'title');
			assert.equal(bridge?.getRevision?.(), 0);

			applyFormFieldChanges([{ path: 'title', value: 'IA' }]);
			assert.equal(draft.title, 'IA');
			assert.equal(revision, 0, 'la escritura de la IA no cuenta como edición de usuario');
			assert.equal(aiDepth, 0);

			assert.throws(
				() =>
					applyFormFieldChanges([
						{ path: 'seo.title', value: 'IA SEO' },
						{ path: 'gallery.9.url', value: 'bad' },
					]),
				/Unknown form field path/,
			);
			assert.equal(aiDepth, 0, 'endAiWrites se ejecuta también si el lote falla');
			assert.equal(draft.seo.title, 'Old SEO');
			assert.equal(revision, 0);

			bridge?.updateDraftPath('title', 'Usuario');
			assert.equal(revision, 1);
		} finally {
			unregister();
		}
		assert.equal(hasDocFormBridge(), false);
	});
});

describe('normalización de valores aplicados por la IA y autosave', () => {
	it('asigna ids/_key estables al escribir blocks sin id (evita el bucle de autosave)', () => {
		const blocksFields = [
			{
				name: 'sections',
				type: 'blocks',
				label: 'Sections',
				required: false,
				allowedCreate: true,
				allowedUpdate: true,
				allowedRead: true,
				blocks: [
					{
						slug: 'hero',
						label: 'Hero',
						fields: [
							{ name: 'heading', type: 'text', label: 'Heading', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
							{
								name: 'variant',
								type: 'select',
								label: 'Variant',
								required: false,
								allowedCreate: true,
								allowedUpdate: true,
								allowedRead: true,
								options: [{ label: 'Big', value: 'big' }],
							},
						],
					},
				],
			},
		] as FormFieldMeta[];
		const fmt = {
			stringify: (value: unknown) => String(value ?? ''),
			resolveDefault: (value: unknown) => String(value ?? ''),
		};
		const draft: Record<string, unknown> = {
			sections: [
				{ blockType: 'hero', heading: 'Hola' },
				{ id: 'keep-id', blockType: 'hero', heading: 'Nuevo' },
			],
		};
		const first = formatAiFieldDraftValue(blocksFields, draft, 'sections', 'edit', fmt);
		assert.ok(first, 'devuelve el campo normalizado');
		const rows = first!.value as Array<Record<string, unknown>>;
		assert.equal(rows.length, 2);
		assert.equal(typeof rows[0].id, 'string');
		assert.ok(String(rows[0].id).length > 0);
		assert.equal(rows[1].id, 'keep-id');
		assert.equal(typeof rows[0]._key, 'string');
		assert.equal(rows[0].blockName, '');
		assert.equal(rows[0].heading, 'Hola');

		draft.sections = rows;
		const second = formatAiFieldDraftValue(blocksFields, draft, 'sections.0.heading', 'edit', fmt);
		const secondRows = second!.value as Array<Record<string, unknown>>;
		assert.deepEqual(
			secondRows.map((row) => row.id),
			rows.map((row) => row.id),
			'los ids generados son estables en aplicaciones posteriores',
		);
		assert.deepEqual(secondRows, rows);
	});
});

describe('edición contextual y concurrencia (F10)', () => {
	it('rechaza el lote atómicamente si el usuario editó un path objetivo durante el turno', () => {
		let draft = structuredClone(sampleDraft);
		const revisions = new Map<string, number>([
			['title', 1],
			['seo.title', 0],
			['gallery.0.url', 0],
		]);
		const unregister = registerDocFormBridge({
			updateDraftPath(path, value) {
				const parts = path.split('.');
				let current: any = draft;
				for (let index = 0; index < parts.length - 1; index++) {
					const part = parts[index];
					current = current[part] ?? (current[part] = /^\d+$/.test(parts[index + 1]) ? [] : {});
				}
				current[parts[parts.length - 1]] = value;
			},
			validatePath: (path) => validateFormFieldPath(adminFormFields, draft, path),
			getRevision: () => 2,
			getFieldRevision: (path) => revisions.get(path) ?? 0,
		});
		try {
			// Sin ediciones posteriores a la revisión del turno, aplica.
			assert.deepEqual(
				applyFormFieldChanges([{ path: 'title', value: 'IA' }], { sinceRevision: 1 }),
				{ applied: 1 },
			);
			assert.equal(draft.title, 'IA');

			// El usuario edita title durante el turno: el lote entero se rechaza.
			draft.title = 'Usuario';
			revisions.set('title', 2);
			const conflict = applyFormFieldChanges(
				[
					{ path: 'seo.title', value: 'SEO IA' },
					{ path: 'title', value: 'IA 2' },
				],
				{ sinceRevision: 1 },
			);
			assert.deepEqual(conflict, { applied: 0, conflict: true, paths: ['title'] });
			assert.equal(draft.title, 'Usuario');
			assert.equal(draft.seo.title, 'Old SEO');

			// Editar otro campo distinto no bloquea el path objetivo.
			revisions.set('gallery.0.url', 5);
			assert.deepEqual(
				applyFormFieldChanges([{ path: 'seo.title', value: 'SEO IA' }], { sinceRevision: 1 }),
				{ applied: 1 },
			);
			assert.equal(draft.seo.title, 'SEO IA');

			// Sin sinceRevision se mantiene el comportamiento previo (no comprueba conflicto).
			assert.deepEqual(applyFormFieldChanges([{ path: 'title', value: 'Forzado' }]), {
				applied: 1,
			});
		} finally {
			unregister();
		}
	});
});

describe('shell del Admin y shell/chat condicional', () => {
	it('AdminLayout renderiza 3 columnas solo con descriptor compatible y sesión, cerrado por defecto', () => {
		const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
		const toggle = readFileSync('../packages/astro/src/components/admin/AI/ChatToggle.svelte', 'utf8');
		const chat = readFileSync('../packages/astro/src/components/admin/AI/AdminChat.svelte', 'utf8');
		const shell = readFileSync('../packages/astro/src/lib/admin-chat-shell.ts', 'utf8');

		compile(chat, { filename: 'AdminChat.svelte', generate: 'server' });
		compile(toggle, { filename: 'ChatToggle.svelte', generate: 'server' });

		assert.ok(layout.includes('isCompatibleAdminChatDescriptor(rawChatDescriptor)'));
		assert.ok(layout.includes('const chatEnabled = Boolean(currentUser && chatDescriptor);'));
		assert.ok(layout.includes('let initialChatOpen = false;'), 'default cerrado sin cookie');
		assert.ok(layout.includes('chatEnabled && chatOpenRaw !== undefined'));
		assert.ok(layout.includes('{currentUser && chatDescriptor && ('));
		assert.ok(layout.includes('{chatDescriptor && ('));
		assert.ok(layout.includes('--admin-chat-current-width: ${chatEnabled && initialChatOpen'));
		assert.ok(layout.includes('template-default--no-chat'));
		assert.ok(layout.includes('template-default--chat-open'));
		assert.ok(
			layout.includes('.template-default--chat-open .admin-shell-chat') &&
				layout.includes('visibility: visible;'),
			'el panel abierto debe anular visibility:hidden/opacity:0',
		);
		assert.ok(layout.includes('@media (max-width: 720px)'));
		assert.ok(layout.includes('inert={!initialChatOpen}'));
		assert.ok(!layout.includes('<AdminChat client:load i18n={adminI18nClientConfig} />'), 'sin descriptor no se monta la isla');

		assert.ok(!chat.includes('demo-1'), 'sin mensajes demo');
		assert.ok(chat.includes('createFlexiChat('));
		assert.ok(chat.includes('applyFormFieldChanges'));
		assert.ok(chat.includes('adminSetFormFieldsTool'));
		assert.ok(chat.includes('bridgeChatContext'));
		assert.ok(chat.includes('flushDraft'));
		assert.ok(chat.includes('descriptor.endpoint'));
		assert.ok(chat.includes('chat.addToolApprovalResponse'));
		assert.ok(chat.includes('t("general.stopGeneration")'));
		assert.ok(chat.includes('buildTurnFieldContext'));
		assert.ok(chat.includes('activeField'));
		assert.ok(chat.includes('fieldRefs'));
		assert.ok(chat.includes('mentionItems'));
		assert.ok(chat.includes('onsend={(text, references = [])'));
		assert.ok(chat.includes('buildTurnFieldContext(references)'));
		assert.ok(!chat.includes('onmentionselect={addFieldReference}'));
		assert.ok(!chat.includes('onremoveReference={removeReference}'));
		assert.ok(chat.includes('maxFieldRefs'));
		assert.ok(chat.includes('adminReadFormFieldsTool'));
		assert.ok(chat.includes('readFormFieldContexts(bridge, input.paths)'));
		assert.ok(chat.includes('buildFieldReference'));
		assert.ok(chat.includes('getFieldValue?.('));
		assert.ok(chat.includes('getActiveField?.()'));
		assert.ok(chat.includes('subscribeDocFormBridge'));
		assert.ok(chat.includes('data-field-path'));
		assert.ok(chat.includes('t("general.chatRemoveReference")'));
		assert.ok(chat.includes('turnStartRevision = bridge?.getRevision?.()'));
		assert.ok(chat.includes('sinceRevision: turnStartRevision'));
		assert.ok(chat.includes('tool={adminTool}'));
		assert.ok(chat.includes('toolHasConflict'));
		assert.ok(chat.includes('toolFieldPaths'));
		assert.ok(chat.includes('t("general.chatAppliedFields")'));
		assert.ok(chat.includes('t("general.chatFieldConflict")'));

		assert.ok(toggle.includes('CHAT_OPEN_KEY'));
		assert.ok(toggle.includes('syncAdminChatShell(chatOpen)'));
		assert.ok(toggle.includes('aria-expanded={chatOpen}'));
		assert.ok(toggle.includes('aria-controls="admin-chat-panel"'));
		assert.ok(shell.includes('syncAdminChatShell'));
		assert.ok(shell.includes('--admin-chat-current-width'));
		assert.ok(shell.includes('inert'));
	});

	it('DocForm registra el puente con updateDraftPath/validatePath y lo libera al desmontar', () => {
		const docForm = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
		assert.ok(docForm.includes('registerDocFormBridge'));
		assert.ok(docForm.includes('validateFormFieldPath(fields, draft, path)'));
		assert.ok(docForm.includes('updateDraftPath: (path, value) =>'));
		assert.ok(docForm.includes('getLocale: () => activeLocale || undefined'));
		assert.ok(docForm.includes('flushDraft,'));
		assert.ok(docForm.includes('getFields: () =>'));
		assert.ok(docForm.includes('collectFormFieldContexts('));
		assert.ok(docForm.includes('getFieldValue: (path) => readDraftPathValue(draft, path)'));
		assert.ok(docForm.includes('getActiveField: () => activeFieldPath'));
		assert.ok(docForm.includes('getRevision: () => userRevision'));
		assert.ok(docForm.includes('getFieldRevision: getFieldUserRevision'));
		assert.ok(docForm.includes('beginAiWrites: () =>'));
		assert.ok(docForm.includes('endAiWrites: () =>'));
		assert.ok(docForm.includes('markUserEdit(path)'));
		assert.ok(docForm.includes('formatAiFieldDraftValue('));
		assert.ok(docForm.includes('onfocusin={handleFieldsFocusIn}'));
		const fieldRenderer = readFileSync('../packages/astro/src/components/admin/FieldRenderer.svelte', 'utf8');
		assert.ok(fieldRenderer.includes('data-field-path={path}'));
		const onMountBlock = docForm.match(/onMount\(\(\) => \{\s*const unregister = registerDocFormBridge\([\s\S]*?\n    \}\);/);
		assert.ok(onMountBlock, 'el puente se registra en onMount y su return libera el registro');
		compile(docForm, { filename: 'DocForm.svelte', generate: 'server' });
		const globalView = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
		assert.ok(globalView.includes('<DocForm'), 'GlobalView hereda el puente al montar DocForm');
	});

	it('preferencia CHAT_OPEN_KEY se persiste booleana en cookie', async () => {
		const saved: Array<[string, string]> = [];
		const response = await savePreference({
			request: new Request('http://localhost/api/admin/preferences', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ key: 'flexicms-admin-chat-open', value: false }),
			}),
			cookies: { set: (key: string, value: string) => saved.push([key, value]) },
			session: undefined,
		} as any);
		assert.equal(response.status, 200);
		assert.deepEqual(saved, [['flexicms-admin-chat-open', 'false']]);
	});

	it('descriptor incompatible no habilita el chat y middleware reserva /api/ai', () => {
		assert.equal(isCompatibleAdminChatDescriptor({ apiVersion: 2, endpoint: '/api/admin/ai/chat' }), false);
		assert.equal(isCompatibleAdminChatDescriptor({ apiVersion: 1, endpoint: '/api/admin/ai/chat' }), true);
		const middleware = readFileSync('../packages/astro/src/middleware.ts', 'utf8');
		assert.ok(middleware.includes("'ai'"), 'el prefijo /api/ai está reservado');
	});
});
