import { describe, expect, it } from 'vitest';
import {
	collectRichTextBlocks,
	docToPlainText,
	isEmptyDoc,
	isRichTextDoc,
	plainTextToDoc,
	validateRichTextDoc,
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
		// El editor puede añadir nodos que este módulo no conoce (imagen, `flexiBlock`,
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

describe('validateRichTextDoc', () => {
	it('acepta la ausencia de valor', () => {
		expect(validateRichTextDoc(null)).toBe(true);
		expect(validateRichTextDoc(undefined)).toBe(true);
	});

	it('acepta el documento de ejemplo del spec (h1, bold, link)', () => {
		const doc: RichTextDoc = {
			type: 'doc',
			content: [
				{ type: 'h1', content: [{ type: 'text', text: 'Título' }] },
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'con ', marks: [{ type: 'bold' }] },
						{
							type: 'text',
							text: 'enlace',
							marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
						},
					],
				},
				{ type: 'horizontalRule' },
				{
					type: 'orderedList',
					content: [
						{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] }] },
					],
				},
			],
		};
		expect(validateRichTextDoc(doc)).toBe(true);
	});

	it('acepta el doc vacío de Tiptap como forma (el vacío lo juzga isEmptyDoc)', () => {
		expect(validateRichTextDoc(DOC_VACIO_DE_TIPTAP)).toBe(true);
	});

	it('rechaza lo que no es un documento', () => {
		expect(validateRichTextDoc('solo texto')).not.toBe(true);
		expect(validateRichTextDoc(['doc'])).not.toBe(true);
		expect(validateRichTextDoc({ type: 'paragraph' })).not.toBe(true);
	});

	it('rechaza un doc sin content o con content vacío', () => {
		expect(validateRichTextDoc({ type: 'doc' })).not.toBe(true);
		expect(validateRichTextDoc({ type: 'doc', content: [] })).not.toBe(true);
	});

	it('rechaza un doc anidado como hijo', () => {
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'doc', content: [{ type: 'paragraph' }] }] }),
		).not.toBe(true);
	});

	it('rechaza nodos fuera del vocabulario (R2.3), incluido heading con attrs.level', () => {
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }] }),
		).not.toBe(true);
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'image', attrs: { src: 'a.png' } }] }),
		).not.toBe(true);
	});

	it('rechaza nodos text sin texto', () => {
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text' }] }] }),
		).not.toBe(true);
	});

	it('rechaza marks fuera del vocabulario o fuera de un nodo text', () => {
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'red' }] }] }],
			}),
		).not.toBe(true);
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [{ type: 'blockquote', marks: [{ type: 'bold' }] }],
			}),
		).not.toBe(true);
	});

	it('rechaza link sin attrs.href', () => {
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link' }] }] }],
			}),
		).not.toBe(true);
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [
					{
						type: 'paragraph',
						content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: {} }] }],
					},
				],
			}),
		).not.toBe(true);
	});

	it('el mensaje de error nombra el problema, para que el llamador componga el suyo', () => {
		const reason = validateRichTextDoc('solo texto');
		expect(typeof reason).toBe('string');
		expect(String(reason).startsWith('debe ser')).toBe(true);
	});
});

describe('nodo flexiBlock (R6: bloques embebidos)', () => {
	const DOC_CON_BLOQUE: RichTextDoc = {
		type: 'doc',
		content: [
			{ type: 'paragraph', content: [{ type: 'text', text: 'intro' }] },
			{
				type: 'flexiBlock',
				attrs: { blockType: 'quote', blockName: 'destacado', text: 'Hola', author: 'Ana' },
			},
			{ type: 'paragraph', content: [{ type: 'text', text: 'outro' }] },
		],
	};

	it('acepta un bloque con el shape de una fila de blocks', () => {
		expect(validateRichTextDoc(DOC_CON_BLOQUE)).toBe(true);
	});

	it('un bloque sin blockName también vale (blockName es opcional)', () => {
		expect(validateRichTextDoc({ type: 'doc', content: [{ type: 'flexiBlock', attrs: { blockType: 'cta' } }] })).toBe(true);
	});

	it('rechaza un bloque sin attrs o con blockType ausente/vacío', () => {
		expect(validateRichTextDoc({ type: 'doc', content: [{ type: 'flexiBlock' }] })).not.toBe(true);
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'flexiBlock', attrs: { text: 'x' } }] }),
		).not.toBe(true);
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'flexiBlock', attrs: { blockType: '' } }] }),
		).not.toBe(true);
	});

	it('rechaza attrs que no son objeto o blockName que no es string', () => {
		expect(validateRichTextDoc({ type: 'doc', content: [{ type: 'flexiBlock', attrs: 'quote' }] })).not.toBe(true);
		expect(
			validateRichTextDoc({ type: 'doc', content: [{ type: 'flexiBlock', attrs: { blockType: 'q', blockName: 3 } }] }),
		).not.toBe(true);
	});

	it('rechaza un bloque con content: es atom, los datos van en attrs', () => {
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [{ type: 'flexiBlock', attrs: { blockType: 'q' }, content: [{ type: 'paragraph' }] }],
			}),
		).not.toBe(true);
	});

	it('un bloque anidado (p. ej. dentro de un blockquote) también se valida', () => {
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [
					{ type: 'blockquote', content: [{ type: 'flexiBlock', attrs: { blockType: 'quote' } }] },
				],
			}),
		).toBe(true);
		expect(
			validateRichTextDoc({
				type: 'doc',
				content: [{ type: 'blockquote', content: [{ type: 'flexiBlock', attrs: { blockType: '' } }] }],
			}),
		).not.toBe(true);
	});

	it('isEmptyDoc cuenta un bloque como contenido', () => {
		expect(isEmptyDoc({ type: 'doc', content: [{ type: 'flexiBlock', attrs: { blockType: 'q' } }] })).toBe(false);
		expect(isEmptyDoc(DOC_CON_BLOQUE)).toBe(false);
	});

	it('collectRichTextBlocks devuelve los attrs de cada bloque con su path', () => {
		const found = collectRichTextBlocks({
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] },
				{ type: 'flexiBlock', attrs: { blockType: 'a' } },
				{ type: 'blockquote', content: [{ type: 'flexiBlock', attrs: { blockType: 'b' } }] },
			],
		});
		expect(found).toEqual([
			{ attrs: { blockType: 'a' }, path: 'content[1]', nodePath: [1] },
			{ attrs: { blockType: 'b' }, path: 'content[2].content[0]', nodePath: [2, 0] },
		]);
	});

	it('collectRichTextBlocks no explota con valores ausentes o mal formados', () => {
		expect(collectRichTextBlocks(null)).toEqual([]);
		expect(collectRichTextBlocks(undefined)).toEqual([]);
		expect(collectRichTextBlocks({ type: 'doc', content: [null, 'x', 3] as unknown[] })).toEqual([]);
		expect(
			collectRichTextBlocks({ type: 'doc', content: [{ type: 'flexiBlock', attrs: null } as unknown] }),
		).toEqual([]);
	});
});
