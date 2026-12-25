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
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	adminNavigateTool,
	adminOpenPreviewTool,
	adminReadFormFieldsTool,
	adminReadViewContextTool,
	adminRefreshFormTool,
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
	it('expone las seis client tools con sus contratos y límites', () => {
		assert.equal(adminReadFormFieldsTool.name, ADMIN_READ_FORM_FIELDS_TOOL_NAME);
		assert.equal(adminSetFormFieldsTool.name, ADMIN_SET_FORM_FIELDS_TOOL_NAME);
		assert.equal(adminReadViewContextTool.name, ADMIN_READ_VIEW_CONTEXT_TOOL_NAME);
		assert.equal(adminNavigateTool.name, ADMIN_NAVIGATE_TOOL_NAME);
		assert.equal(adminOpenPreviewTool.name, ADMIN_OPEN_PREVIEW_TOOL_NAME);
		assert.equal(adminRefreshFormTool.name, ADMIN_REFRESH_FORM_TOOL_NAME);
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
		]) {
			assert.ok(source.includes(name), `AdminChat registra ${name}`);
		}
		assert.ok(source.includes('isDirty'));
		assert.ok(source.includes('window.confirm'));
		assert.ok(source.includes('getPreviewUrl'));
		assert.ok(source.includes('importMap'));
		assert.ok(source.includes('descriptor.toolWidgets'));
		assert.ok(source.includes('disabledToolWidgets'));
		assert.ok(source.includes('/admin/c/'));
		assert.ok(source.includes('/admin/g/'));
	});
});

