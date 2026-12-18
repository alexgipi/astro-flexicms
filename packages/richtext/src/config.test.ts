import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';

import {
	RICH_TEXT_FEATURES,
	isFeatureId,
	resolveFeatures,
	validateRichTextEditorConfig,
} from './config';
import { buildFeatureExtensions } from './extensions';
import { DEFAULT_ICONS, defaultIconFor } from './components/icons';
import { BUILTIN_CONTROLS, resolveControlGroups } from './toolbar';

function crearEditor(features?: Parameters<typeof buildFeatureExtensions>[0]) {
	const element = document.createElement('div');
	document.body.appendChild(element);
	return new Editor({
		element,
		extensions: buildFeatureExtensions(features),
		content: '<p>hola</p>',
	});
}

describe('editor.features (R5.7)', () => {
	it('enumera exactamente los nodos configurables y marks de R2.3', () => {
		expect([...RICH_TEXT_FEATURES]).toEqual(
			expect.arrayContaining([
				'bold',
				'italic',
				'strike',
				'code',
				'link',
				'underline',
				'h1',
				'h2',
				'h3',
				'h4',
				'h5',
				'h6',
				'blockquote',
				'bulletList',
				'orderedList',
				'codeBlock',
				'horizontalRule',
				'hardBreak',
			]),
		);
		expect(isFeatureId('h1')).toBe(true);
		expect(isFeatureId('headings')).toBe(false);
		expect(isFeatureId('lists')).toBe(false);
		expect(isFeatureId('flexiBlock')).toBe(false);
		expect(isFeatureId('paragraph')).toBe(false);
		expect(isFeatureId('doc')).toBe(false);
		expect(isFeatureId('text')).toBe(false);
	});

	it('por defecto monta todo el vocabulario de R2.3', () => {
		expect(resolveFeatures(undefined)).toEqual(new Set(RICH_TEXT_FEATURES));
		expect(resolveFeatures('default')).toEqual(new Set(RICH_TEXT_FEATURES));

		const editor = crearEditor();
		try {
			for (const mark of ['bold', 'italic', 'strike', 'code', 'link', 'underline']) {
				expect(editor.schema.marks[mark]).toBeTruthy();
			}
			for (const node of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'bulletList', 'orderedList', 'codeBlock', 'horizontalRule', 'hardBreak']) {
				expect(editor.schema.nodes[node]).toBeTruthy();
			}
		} finally {
			editor.destroy();
		}
	});

	it('recorta el schema del editor según la lista de features', () => {
		const editor = crearEditor(['bold', 'h1', 'blockquote']);
		try {
			expect(editor.schema.marks.bold).toBeTruthy();
			expect(editor.schema.nodes.h1).toBeTruthy();
			expect(editor.schema.nodes.blockquote).toBeTruthy();
			expect(editor.schema.marks.italic).toBeUndefined();
			expect(editor.schema.marks.link).toBeUndefined();
			expect(editor.schema.marks.underline).toBeUndefined();
			expect(editor.schema.nodes.h2).toBeUndefined();
			expect(editor.schema.nodes.bulletList).toBeUndefined();
			expect(editor.schema.nodes.codeBlock).toBeUndefined();
			expect(editor.schema.nodes.horizontalRule).toBeUndefined();
			expect(editor.schema.nodes.hardBreak).toBeUndefined();
			// Estructurales siempre presentes.
			expect(editor.schema.nodes.doc).toBeTruthy();
			expect(editor.schema.nodes.paragraph).toBeTruthy();
			expect(editor.schema.nodes.text).toBeTruthy();
		} finally {
			editor.destroy();
		}
	});

	it('deshabilitar todas las listas apaga también listItem', () => {
		const editor = crearEditor(['bold']);
		try {
			expect(editor.schema.nodes.listItem).toBeUndefined();
		} finally {
			editor.destroy();
		}
	});
});

describe('validateRichTextEditorConfig (R5.7–R5.10)', () => {
	it('acepta el ejemplo del contrato y configuraciones vacías', () => {
		expect(validateRichTextEditorConfig(undefined, 'editor')).toEqual([]);
		expect(
			validateRichTextEditorConfig(
				{
					features: ['h1', 'h2', 'bold', 'italic', 'underline', 'link', 'bulletList', 'orderedList'],
					icons: { bold: '<svg viewBox="0 0 24 24"></svg>', addBlock: '<svg></svg>' },
					toolbar: [
						['headings', 'paragraph'],
						['bold', 'italic', 'underline'],
						['lists'],
					],
					bubbleMenu: [['bold', 'italic', 'underline', 'link']],
					insertMenu: false,
				},
				'editor',
			),
		).toEqual([]);
	});

	it('rechaza features desconocidas o estructurales', () => {
		for (const bad of ['headings', 'lists', 'flexiBlock', 'paragraph', 'doc', 'text', 'boldish']) {
			const errors = validateRichTextEditorConfig({ features: [bad] }, 'body.editor');
			expect(errors.length, bad).toBeGreaterThan(0);
			expect(errors[0]).toContain(bad);
		}
	});

	it('rechaza controles fuera del vocabulario, features sin botón y callbacks en config', () => {
		expect(validateRichTextEditorConfig({ toolbar: [['hardBreak']] }, 'e')[0]).toContain('hardBreak');
		expect(validateRichTextEditorConfig({ toolbar: [['blod']] }, 'e')[0]).toContain('blod');
		expect(
			validateRichTextEditorConfig(
				{ toolbar: [{ id: 'x', label: 'X', command: 'insertTable' }] },
				'e',
			)[0],
		).toContain('insertTable');
		expect(
			validateRichTextEditorConfig(
				{ toolbar: [{ id: 'x', label: 'X', command: 'toggleBold', isActive: () => true }] },
				'e',
			)[0],
		).toContain('JSON-serializables');
	});

	it('limita el bubble menu a controles inline y dropdowns inline', () => {
		expect(validateRichTextEditorConfig({ bubbleMenu: [['bold', 'italic', 'link']] }, 'e')).toEqual([]);
		expect(
			validateRichTextEditorConfig(
				{ bubbleMenu: [{ type: 'dropdown', id: 'inline', items: ['bold', 'italic'] }] },
				'e',
			),
		).toEqual([]);
		expect(validateRichTextEditorConfig({ bubbleMenu: [['h1']] }, 'e')[0]).toContain('h1');
		expect(validateRichTextEditorConfig({ bubbleMenu: [['headings']] }, 'e')[0]).toContain('headings');
		expect(
			validateRichTextEditorConfig(
				{ bubbleMenu: [{ type: 'dropdown', id: 'x', items: ['bold', 'h1'] }] },
				'e',
			)[0],
		).toContain('h1');
		expect(
			validateRichTextEditorConfig(
				{ bubbleMenu: [{ type: 'dropdown', id: 'x', items: [{ id: 'h', label: 'H', command: 'toggleH1' }] }] },
				'e',
			)[0],
		).toContain('no es inline');
	});

	it('rechaza dropdowns anidados y valida su forma', () => {
		expect(
			validateRichTextEditorConfig(
				{ toolbar: [{ type: 'dropdown', id: 'outer', items: [{ type: 'dropdown', id: 'inner', items: ['bold'] }] }] },
				'e',
			)[0],
		).toContain('no puede contener otro dropdown');
		expect(validateRichTextEditorConfig({ toolbar: [{ type: 'dropdown', id: 'x', items: [] }] }, 'e')[0]).toContain('items');
	});

	it('valida claves de icons contra built-ins e ids presentes en editor', () => {
		expect(validateRichTextEditorConfig({ icons: { bold: '<svg></svg>', addBlock: '<svg></svg>' } }, 'e')).toEqual([]);
		expect(
			validateRichTextEditorConfig(
				{
					toolbar: [{ type: 'dropdown', id: 'blocks', items: ['paragraph', 'h1'] }],
					icons: { blocks: '<svg></svg>' },
				},
				'e',
			),
		).toEqual([]);
		const errors = validateRichTextEditorConfig({ icons: { blod: '<svg></svg>' } }, 'e');
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('blod');
	});

	it('valida insertMenu boolean', () => {
		expect(validateRichTextEditorConfig({ insertMenu: false }, 'e')).toEqual([]);
		expect(validateRichTextEditorConfig({ insertMenu: 'no' }, 'e')[0]).toContain('insertMenu');
	});
});

describe('iconos built-in (R5.9)', () => {
	it('todos los controles built-in tienen icono por defecto', () => {
		for (const id of Object.keys(BUILTIN_CONTROLS)) {
			expect(defaultIconFor(id), id).toBeTruthy();
		}
		for (const id of ['paragraph', 'headings', 'lists', 'addBlock']) {
			expect(defaultIconFor(id), id).toBeTruthy();
		}
		expect(Object.keys(DEFAULT_ICONS)).toEqual(expect.arrayContaining(['bold', 'h1', 'lists', 'addBlock']));
	});
});

describe('resolveControlGroups (R5.3/R5.8)', () => {
	it('acepta un array plano como un único grupo y arrays anidados como grupos', () => {
		const flat = resolveControlGroups(['bold', 'italic']);
		expect(flat).toHaveLength(1);
		expect(flat[0].map((c) => (typeof c === 'string' ? c : (c as { id: string }).id))).toEqual(['bold', 'italic']);

		const grouped = resolveControlGroups([['headings', 'paragraph'], ['bold', 'italic'], ['lists']]);
		expect(grouped).toHaveLength(3);
		expect(grouped[0]).toHaveLength(2);
		expect((grouped[0][0] as { id: string }).id).toBe('headings');
		expect((grouped[2][0] as { id: string }).id).toBe('lists');
	});

	it('resuelve presets (default 15, minimal 6, none/false 0)', () => {
		const count = (groups: ReturnType<typeof resolveControlGroups>) =>
			groups.reduce((sum, group) => sum + group.length, 0);
		expect(count(resolveControlGroups(undefined))).toBe(15);
		expect(count(resolveControlGroups('default'))).toBe(15);
		expect(count(resolveControlGroups('minimal'))).toBe(6);
		expect(count(resolveControlGroups('none'))).toBe(0);
		expect(count(resolveControlGroups(false))).toBe(0);
	});
});
