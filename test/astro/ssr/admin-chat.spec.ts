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
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';
import { adminSetFormFieldsTool, isCompatibleAdminChatDescriptor } from '@flexicms/ai';

const adminFormFields: FormFieldMeta[] = [
	{ name: 'title', type: 'text', label: 'Title', required: false, allowedCreate: true, allowedUpdate: true, allowedRead: true },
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
		const onMountBlock = docForm.match(/onMount\(\(\) => \{\s*return registerDocFormBridge\([\s\S]*?\n    \}\);/);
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
