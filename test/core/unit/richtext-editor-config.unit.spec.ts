/**
 * Config del editor richText (R5.7–R5.10): validación en `defineConfig()`,
 * propagación por la meta del Admin y serialización al cliente.
 */
import { describe, expect, it } from 'vitest';
import type { CollectionField } from '@flexicms/core/flexi/types';
import { validateFieldConfig } from '@flexicms/core/flexi/config-helpers';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';

function errorsFor(field: Record<string, unknown>): string[] {
	const errors: string[] = [];
	validateFieldConfig('col', field as unknown as CollectionField, errors, [], new Set(), false);
	return errors;
}

const VALID_EDITOR = {
	features: ['h1', 'h2', 'bold', 'italic', 'underline', 'link', 'bulletList', 'orderedList'],
	icons: { bold: '<svg viewBox="0 0 24 24"></svg>', addBlock: '<svg viewBox="0 0 24 24"></svg>' },
	toolbar: [
		['headings', 'paragraph'],
		['bold', 'italic', 'underline'],
		['lists'],
	],
	bubbleMenu: [['bold', 'italic', 'underline', 'link']],
	insertMenu: true,
};

describe('validación de editor en defineConfig (R5.7–R5.10)', () => {
	it('acepta una config richText válida', () => {
		expect(errorsFor({ name: 'body', type: 'richText', editor: VALID_EDITOR })).toEqual([]);
	});

	it('rechaza features y controles desconocidos con el path del campo', () => {
		const errors = errorsFor({
			name: 'body',
			type: 'richText',
			editor: {
				features: ['headings', 'flexiBlock'],
				toolbar: [['blod', 'hardBreak']],
				bubbleMenu: [['h1']],
				icons: { typo: '<svg></svg>' },
			},
		});
		expect(errors.some((e) => e.includes('col.body.editor.features') && e.includes('headings'))).toBe(true);
		expect(errors.some((e) => e.includes('col.body.editor.features') && e.includes('flexiBlock'))).toBe(true);
		expect(errors.some((e) => e.includes('col.body.editor.toolbar') && e.includes('blod'))).toBe(true);
		expect(errors.some((e) => e.includes('col.body.editor.toolbar') && e.includes('hardBreak'))).toBe(true);
		expect(errors.some((e) => e.includes('col.body.editor.bubbleMenu') && e.includes('h1'))).toBe(true);
		expect(errors.some((e) => e.includes('col.body.editor.icons.typo'))).toBe(true);
	});

	it('rechaza callbacks en la config (solo JSON serializable)', () => {
		const errors = errorsFor({
			name: 'body',
			type: 'richText',
			editor: { toolbar: [{ id: 'b', label: 'B', command: 'toggleBold', isActive: () => true }] },
		});
		expect(errors.some((e) => e.includes('JSON-serializables'))).toBe(true);
	});

	it('rechaza editor en campos que no son richText', () => {
		const errors = errorsFor({ name: 'title', type: 'text', editor: { insertMenu: false } });
		expect(errors.some((e) => e.includes("'editor' solo es válido"))).toBe(true);
	});
});

describe('propagación de editor al Admin (R5.7)', () => {
	it('toClientField y FormFieldMeta conservan la config serializable', async () => {
		const field = {
			name: 'body',
			type: 'richText',
			editor: VALID_EDITOR,
		} as unknown as CollectionField;

		const client = toClientField(field);
		expect(client.editor).toEqual(VALID_EDITOR);

		const meta = await toNestedFieldMeta(field);
		expect(meta.editor).toEqual(VALID_EDITOR);
		// Serializa sin perder nada al atravesar la frontera del Admin.
		expect(JSON.parse(JSON.stringify(meta.editor))).toEqual(VALID_EDITOR);
	});

	it('sin editor la meta no inventa configuración', async () => {
		const meta = await toNestedFieldMeta({ name: 'body', type: 'richText' } as unknown as CollectionField);
		expect(meta.editor).toBeUndefined();
	});
});
