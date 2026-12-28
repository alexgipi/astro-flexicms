import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import {
	buildAdminContextInstructions,
	createAdminTools,
	createChatHandler,
	resolveAdminToolsOptions,
	sanitizeAdminChatContext,
	sanitizeAdminToolHostContext,
} from '../src/server/index';

describe('adminTools: opciones y gating por contexto', () => {
	it('defaults todos activos; false desactiva todo; valida claves/tipos', () => {
		expect(resolveAdminToolsOptions(undefined)).toEqual({
			readFormFields: true,
			setFormFields: true,
			readViewContext: true,
			navigate: true,
			openPreview: true,
			refreshForm: false,
			proposeRichText: true,
		});
		expect(resolveAdminToolsOptions(false)).toBeNull();
		expect(resolveAdminToolsOptions({ navigate: false, setFormFields: false })).toMatchObject({
			navigate: false,
			setFormFields: false,
			readFormFields: true,
		});
		expect(() => resolveAdminToolsOptions({ unknown: true } as any)).toThrow(
			/\[flexicms:ai\] adminTools/,
		);
		expect(() => resolveAdminToolsOptions({ navigate: 'yes' } as any)).toThrow(/boolean/);
		expect(() => resolveAdminToolsOptions('nope' as any)).toThrow(/objeto|false/);
	});

	it('solo anuncia tools cuando el host envía el contexto/puente necesario', () => {
		expect(Object.keys(createAdminTools({}))).toEqual([]);
		expect(
			Object.keys(createAdminTools({ context: { formMounted: true } })).sort(),
		).toEqual(['admin_read_form_fields', 'admin_richtext_propose', 'admin_set_form_fields']);
		expect(
			Object.keys(createAdminTools({ context: { viewContext: true } })),
		).toEqual(['admin_read_view_context']);
		expect(
			Object.keys(createAdminTools({ context: { navigation: true } })),
		).toEqual(['admin_navigate']);
		expect(
			Object.keys(createAdminTools({ context: { previewAvailable: true } })),
		).toEqual(['admin_open_preview']);
		// R4.4: admin_refresh_form es opt-in y solo se anuncia con formulario montado.
		expect(
			createAdminTools({
				options: { refreshForm: true },
				context: { formMounted: true },
			}),
		).toHaveProperty('admin_refresh_form');
		expect(
			createAdminTools({
				options: { refreshForm: true },
				context: { viewContext: true },
			}),
		).not.toHaveProperty('admin_refresh_form');
		expect(
			createAdminTools({ context: { formMounted: true } }),
		).not.toHaveProperty('admin_refresh_form');
	});

	it('respeta flags individuales y adminTools false', () => {
		expect(
			createAdminTools({
				options: { setFormFields: false },
				context: { formMounted: true },
			}),
		).toHaveProperty('admin_read_form_fields');
		expect(
			createAdminTools({
				options: { setFormFields: false },
				context: { formMounted: true },
			}),
		).not.toHaveProperty('admin_set_form_fields');
		expect(
			createAdminTools({ options: false, context: { formMounted: true, viewContext: true } }),
		).toEqual({});
		expect(
			createAdminTools({
				options: { proposeRichText: false },
				context: { formMounted: true },
			}),
		).not.toHaveProperty('admin_richtext_propose');
	});

	it('las client tools no tienen execute servidor y validan su input', () => {
		const tools = createAdminTools({
			context: { formMounted: true, viewContext: true, navigation: true, previewAvailable: true },
		});
		for (const tool of Object.values(tools)) {
			expect((tool as { execute?: unknown }).execute).toBeUndefined();
		}
		expect(
			(tools.admin_read_form_fields as any).inputSchema.safeParse({ paths: ['title'] }).success,
		).toBe(true);
		expect(
			(tools.admin_read_form_fields as any).inputSchema.safeParse({ paths: [] }).success,
		).toBe(false);
		expect(
			(tools.admin_set_form_fields as any).inputSchema.safeParse({
				changes: Array.from({ length: 21 }, (_, i) => ({ path: `f${i}`, value: 1 })),
			}).success,
		).toBe(false);
		expect(
			(tools.admin_set_form_fields as any).inputSchema.safeParse({
				changes: [
					{ path: 'title', value: 'The Fibonacci Sequence', locale: 'en' },
					{ path: 'title', value: 'La sucesión de Fibonacci', locale: 'es' },
				],
			}).success,
		).toBe(true);
		expect(
			(tools.admin_set_form_fields as any).inputSchema.safeParse({
				changes: [{ path: 'title', value: 'La sucesión de Fibonacci' }],
				locale: 'es',
			}).success,
		).toBe(true);
		expect(
			(tools.admin_read_form_fields as any).inputSchema.safeParse({
				paths: ['title'],
				locale: 'es',
				allLocales: true,
			}).success,
		).toBe(true);
		expect(
			(tools.admin_navigate as any).inputSchema.safeParse({ collection: 'posts' }).success,
		).toBe(true);
		expect(
			(tools.admin_navigate as any).inputSchema.safeParse({}).success,
		).toBe(false);
		expect(
			(tools.admin_navigate as any).inputSchema.safeParse({ global: 'settings', id: 'x' }).success,
		).toBe(false);
		const withRefresh = createAdminTools({
			options: { refreshForm: true },
			context: { formMounted: true },
		});
		expect((withRefresh.admin_refresh_form as any).inputSchema.safeParse({}).success).toBe(
			true,
		);
		const richTool = tools.admin_richtext_propose as any;
		expect(
			richTool.inputSchema.safeParse({
				path: 'rich_body',
				summary: 'Reescribir',
				operations: [{ op: 'replace_node', ref: '1', content: { markdown: 'Hola' } }],
			}).success,
		).toBe(true);
		expect(
			richTool.inputSchema.safeParse({
				path: 'rich_body',
				summary: 'Reescribir selección',
				operations: [
					{ op: 'replace_nodes', refs: ['1', '2'], content: { markdown: 'Hola' } },
				],
			}).success,
		).toBe(true);
		expect(
			richTool.inputSchema.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: [{ op: 'delete_node', ref: 'bad ref' }],
			}).success,
		).toBe(false);
		expect(
			richTool.inputSchema.safeParse({
				path: 'rich_body',
				summary: 'x',
				operations: [{ op: 'update_block', ref: '2', attrs: { content: 'x' } }],
			}).success,
		).toBe(true);
	});

	it('sanea el contexto del body como dato no confiable', () => {
		expect(
			sanitizeAdminToolHostContext({
				formMounted: true,
				viewContext: 'yes',
				previewAvailable: 1,
				navigation: true,
				extra: { malicious: true },
			}),
		).toEqual({ formMounted: true, navigation: true });
		expect(sanitizeAdminToolHostContext(null)).toEqual({});
		expect(sanitizeAdminToolHostContext([])).toEqual({});
	});

	it('sanea el contexto completo con límites de campos/paths/strings', () => {
		const raw = {
			formMounted: true,
			viewContext: true,
			navigation: true,
			previewAvailable: true,
			collection: 'pages',
			docId: 'p1',
			mode: 'edit',
			locale: 'es',
			locales: ['en', 'es'],
			defaultLocale: 'en',
			url: '/admin/c/pages/p1',
			dirty: true,
			richTextSelection: {
				fieldPath: 'body',
				locale: 'es',
				ref: '1.0',
				selectionText: 'texto seleccionado',
				revision: 'rt-12345678',
			},
			filters: 'x'.repeat(600),
			fields: [
				{
					name: 'title',
					type: 'text',
					label: 'Title',
					localized: true,
				},
				{
					name: 'body',
					type: 'richText',
					label: 'Body',
				},
				{
					name: 'status',
					type: 'select',
					options: [{ value: 'draft', label: 'Draft' }],
				},
				{
					name: 'author',
					type: 'relationship',
					relationTo: ['users', 'members'],
				},
				{
					name: 'cover',
					type: 'upload',
					relationTo: 'media',
				},
				{ name: 'bad path', type: 'text' },
				{ name: 'x', type: 123 },
				{ name: 'unknown', type: 'text', extra: true },
				{ name: 'badRelation', type: 'relationship', relationTo: 123 },
			],
		};
		const sanitized = sanitizeAdminChatContext(raw);
		expect(sanitized).toMatchObject({
			formMounted: true,
			viewContext: true,
			navigation: true,
			previewAvailable: true,
			collection: 'pages',
			docId: 'p1',
			mode: 'edit',
			locale: 'es',
			locales: ['en', 'es'],
			defaultLocale: 'en',
			dirty: true,
		});
		expect(sanitized.filters).toBeUndefined();
		expect(sanitized.fields?.map((field) => field.name)).toEqual([
			'title',
			'body',
			'status',
			'author',
			'cover',
		]);
		expect(sanitized.fields?.[0]).toMatchObject({ localized: true });
		expect(sanitized.fields?.[2].options).toEqual([{ value: 'draft', label: 'Draft' }]);
		expect(sanitized.fields?.[3].relationTo).toEqual(['users', 'members']);
		expect(sanitized.fields?.[4].relationTo).toBe('media');
		expect(sanitized.richTextSelection).toEqual({
			fieldPath: 'body',
			locale: 'es',
			ref: '1.0',
			selectionText: 'texto seleccionado',
			revision: 'rt-12345678',
		});
		expect(
			sanitizeAdminChatContext({
				richTextSelection: { fieldPath: 'body', ref: 'not-a-ref', extra: 1 },
			}).richTextSelection,
		).toBeUndefined();
		expect(sanitizeAdminChatContext({ collection: 123, mode: 'other', fields: 'nope' })).toEqual({});
	});

	it('genera instrucciones de contexto para que el modelo use las adminTools con el form abierto', () => {
		const context = sanitizeAdminChatContext({
			formMounted: true,
			viewContext: true,
			collection: 'pages',
			docId: 'p1',
			mode: 'edit',
			locale: 'es',
			fields: [
				{ name: 'title', type: 'text', label: 'Title' },
				{ name: 'body', type: 'richText', label: 'Body' },
				{ name: 'author', type: 'relationship', relationTo: 'users' },
			],
		});
		const instructions = buildAdminContextInstructions(context)!;
		expect(instructions).toContain('Current FlexiCMS Admin request context');
		expect(instructions).toContain('- collection: "pages"');
		expect(instructions).toContain('- docId: "p1"');
		expect(instructions).toContain('"name":"body"');
		expect(instructions).toContain('"relationTo":"users"');
		expect(instructions).toContain('admin_read_form_fields');
		expect(instructions).toContain('Never say that no document was specified');
		expect(instructions).toContain('admin_set_form_fields');
		expect(instructions).toContain('admin_richtext_propose');
		expect(instructions).toContain('NOT `admin_set_form_fields`');
		expect(instructions).toContain('Content language rule');
		expect(instructions).toContain('preserve the language of the existing content');
		expect(
			buildAdminContextInstructions(
				sanitizeAdminChatContext({
					formMounted: true,
					richTextSelection: { fieldPath: 'body', ref: '1', selectionText: 'Hola' },
				}),
			),
		).toContain('richTextSelection');
		expect(buildAdminContextInstructions(sanitizeAdminChatContext({}))).toBeUndefined();
	});

	it('incluye locales disponibles y guía de traducción multi-locale en las instrucciones', () => {
		const context = sanitizeAdminChatContext({
			formMounted: true,
			viewContext: true,
			collection: 'pages',
			docId: 'p1',
			mode: 'edit',
			locale: 'en',
			locales: ['en', 'es', 'fr', 'en', ''],
			defaultLocale: 'en',
			fields: [{ name: 'title', type: 'text', localized: true }],
		});
		expect(context.locales).toEqual(['en', 'es', 'fr']);
		expect(context.defaultLocale).toBe('en');
		const instructions = buildAdminContextInstructions(context)!;
		expect(instructions).toContain('- locale: "en"');
		expect(instructions).toContain('- availableLocales: ["en","es","fr"]');
		expect(instructions).toContain('- defaultLocale: "en"');
		expect(instructions).toContain('Never ask the user which locales exist');
		expect(instructions).toContain('admin_set_form_fields with locale-tagged changes');
		expect(instructions).toContain('valuesByLocale');
		expect(instructions).toContain('locale: "es"');
		expect(instructions).toContain('top-level locale');
		expect(instructions).toContain('never answer that it only edits the active locale');
		expect(instructions).toContain('Do not use content_update to persist a translation');
	});

	it('createChatHandler inyecta el contexto sanitizado en el system prompt del modelo', async () => {
		const model = new MockLanguageModelV4({
			doStream: async () => ({
				stream: new ReadableStream({
					start(controller) {
						controller.close();
					},
				}),
			}),
		});
		const handler = createChatHandler({
			model,
			instructions: 'Base instructions.',
		});
		const request = new Request('http://localhost/api/admin/ai/chat', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Valor de body' }] }],
				context: {
					formMounted: true,
					viewContext: true,
					collection: 'pages',
					docId: 'p1',
					locale: 'en',
					locales: ['en', 'es'],
					defaultLocale: 'en',
					fields: [{ name: 'body', type: 'richText', label: 'Body' }],
					evil: '<script>',
				},
			}),
		});
		const response = await handler(request);
		expect(response.status).toBe(200);
		await response.text();
		const prompt = model.doStreamCalls[0]?.prompt as unknown as Array<{
			role?: string;
			content?: unknown;
		}>;
		const system = JSON.stringify(prompt);
		expect(system).toContain('Base instructions.');
		expect(system).toContain('Current FlexiCMS Admin request context');
		expect(system).toContain('admin_read_form_fields');
		expect(system).toContain('body');
		expect(system).toContain('availableLocales');
		expect(system).not.toContain('<script>');
	});
});
