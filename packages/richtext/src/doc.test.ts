import { describe, expect, it } from 'vitest';
import {
	docToPlainText,
	isEmptyDoc,
	isRichTextDoc,
	plainTextToDoc,
	type RichTextDoc,
} from './doc';

/** Doc tal y como lo devuelve un `Editor` de Tiptap recién montado: vacío pero NO `null`. */
const DOC_VACIO_DE_TIPTAP: RichTextDoc = { type: 'doc', content: [{ type: 'paragraph' }] };

const DOC_CON_TEXTO: RichTextDoc = {
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hola' }] }],
};

describe('isRichTextDoc', () => {
	it('acepta un objeto con type doc', () => {
		expect(isRichTextDoc({ type: 'doc' })).toBe(true);
		expect(isRichTextDoc(DOC_CON_TEXTO)).toBe(true);
	});

	it('rechaza cualquier otra cosa', () => {
		expect(isRichTextDoc(null)).toBe(false);
		expect(isRichTextDoc(undefined)).toBe(false);
		expect(isRichTextDoc('doc')).toBe(false);
		expect(isRichTextDoc(['doc'])).toBe(false);
		expect(isRichTextDoc({ type: 'paragraph' })).toBe(false);
		expect(isRichTextDoc({})).toBe(false);
	});
});

describe('isEmptyDoc', () => {
	it('trata la ausencia de valor como vacío', () => {
		expect(isEmptyDoc(null)).toBe(true);
		expect(isEmptyDoc(undefined)).toBe(true);
		expect(isEmptyDoc({ type: 'doc' })).toBe(true);
		expect(isEmptyDoc({ type: 'doc', content: [] })).toBe(true);
	});

	it('reconoce el doc vacío que emite Tiptap al montar', () => {
		expect(isEmptyDoc(DOC_VACIO_DE_TIPTAP)).toBe(true);
	});

	it('ignora párrafos y text sin texto', () => {
		expect(isEmptyDoc({ type: 'doc', content: [{ type: 'paragraph', content: [] }] })).toBe(true);
		expect(
			isEmptyDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }] }),
		).toBe(true);
		expect(
			isEmptyDoc({
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: ' ' }] }],
			}),
		).toBe(false);
	});

	it('no cuenta los hardBreak como contenido', () => {
		expect(isEmptyDoc({ type: 'doc', content: [{ type: 'hardBreak' }] })).toBe(true);
	});

	it('un nodo sin texto cuenta como contenido, aunque sea desconocido', () => {
		// El editor puede añadir nodos que este módulo no conoce (imagen, `block`,
		// nodos del CMS). Descartarlos vaciaría un documento que sí tiene contenido.
		expect(isEmptyDoc({ type: 'doc', content: [{ type: 'image', attrs: { src: 'a.png' } }] })).toBe(false);
		expect(isEmptyDoc({ type: 'doc', content: [{ type: 'SvelteCounterComponent' }] })).toBe(false);
	});

	it('ignora entradas que no son nodos', () => {
		expect(isEmptyDoc({ type: 'doc', content: [null, 'x', 3] as unknown[] })).toBe(true);
	});

	it('detecta contenido en cuanto hay un párrafo con texto', () => {
		expect(isEmptyDoc(DOC_CON_TEXTO)).toBe(false);
		expect(
			isEmptyDoc({
				type: 'doc',
				content: [{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
			}),
		).toBe(false);
	});
});

describe('docToPlainText', () => {
	it('devuelve vacío para un valor ausente', () => {
		expect(docToPlainText(null)).toBe('');
		expect(docToPlainText(undefined)).toBe('');
		expect(docToPlainText({ type: 'doc' })).toBe('');
	});

	it('concatena el texto de los descendientes', () => {
		expect(
			docToPlainText({
				type: 'doc',
				content: [
					{
						type: 'paragraph',
						content: [
							{ type: 'text', text: 'ho' },
							{ type: 'text', text: 'la' },
						],
					},
				],
			}),
		).toBe('hola');
	});

	it('pone un nodo de primer nivel por línea', () => {
		expect(
			docToPlainText({
				type: 'doc',
				content: [
					{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] },
					{ type: 'paragraph', content: [{ type: 'text', text: 'dos' }] },
				],
			}),
		).toBe('uno\ndos');
	});
});

describe('plainTextToDoc', () => {
	it('devuelve null sin texto', () => {
		expect(plainTextToDoc('')).toBeNull();
		expect(plainTextToDoc('\n\n')).toBeNull();
	});

	it('normaliza los finales de línea y quita el sobrante', () => {
		expect(plainTextToDoc('uno\r\ndos\rtres\n')).toEqual({
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'dos' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'tres' }] },
			],
		});
	});

	it('deja una línea vacía como párrafo sin contenido', () => {
		expect(plainTextToDoc('uno\n\ndos')).toEqual({
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] },
				{ type: 'paragraph' },
				{ type: 'paragraph', content: [{ type: 'text', text: 'dos' }] },
			],
		});
	});

	it('el texto que produce es vacío para el doc vacío de Tiptap', () => {
		expect(isEmptyDoc(plainTextToDoc(docToPlainText(DOC_VACIO_DE_TIPTAP)))).toBe(true);
	});
});
