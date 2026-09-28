/**
 * Formato de documento del campo `richText`.
 *
 * El formato persistido es el JSON de ProseMirror (R2.1) y vive aquí, no en el
 * componente, para que el contrato de persistencia no dependa del editor que lo
 * genera: el editor provisional de la Fase 0 y el `Editor` de Tiptap de F2 escriben
 * el mismo tipo, y el campo no lo sabe.
 *
 * Los conversores de texto plano son la lectura **degradada**: de un documento con
 * `heading`, `bold` o `block` solo se obtiene su texto, porque aquí no hay schema de
 * nodos. Es exactamente lo que necesita un placeholder, un `title` derivado o la
 * degradación a textarea del Admin, y no pretende ser el formato de ida y vuelta.
 * Lo que sí va y vuelve sin pérdida es el documento, por el editor que lo produzca.
 */

/**
 * Documento almacenado por el campo `richText`. Es el JSON de ProseMirror, que
 * es lo que produce el editor; se declara aquí para que el contrato de
 * persistencia no dependa del editor que lo genera.
 */
export interface RichTextDoc {
	type: 'doc';
	content?: unknown[];
}

interface DocNode {
	type?: unknown;
	text?: unknown;
	content?: unknown;
}

function isNode(value: unknown): value is DocNode {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Texto plano de un nodo: concatena los descendientes `text` en orden. */
function nodeText(node: unknown): string {
	if (!isNode(node)) return '';
	if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
	if (!Array.isArray(node.content)) return '';
	return node.content.map(nodeText).join('');
}

/**
 * Documento → texto plano, un párrafo por línea. Es la lectura *degradada*: un
 * documento con `heading`, `bold` o `block` devuelve solo su texto, porque aquí no
 * hay schema de nodos que sepa qué etiqueta lleva cada cosa.
 */
export function docToPlainText(doc: RichTextDoc | null | undefined): string {
	if (!doc || !Array.isArray(doc.content)) return '';
	return doc.content.map(nodeText).join('\n');
}

/**
 * Texto plano → documento, un párrafo por línea. La inversa de la lectura
 * degradada: solo aparece en la degradación a textarea del Admin, donde el
 * documento se edita a mano y volver a leerlo es lo correcto. Devuelve `null`
 * cuando no hay texto, por el mismo motivo que `isEmptyDoc`.
 */
export function plainTextToDoc(text: string): RichTextDoc | null {
	const normalized = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
	if (normalized === '') return null;
	const content = normalized.split('\n').map((line) =>
		line === '' ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text: line }] },
	);
	return { type: 'doc', content };
}

/** ¿El valor recibido es un documento? Evita operar sobre `String(value)` o un draft corrupto. */
export function isRichTextDoc(value: unknown): value is RichTextDoc {
	return isNode(value) && value.type === 'doc';
}

/**
 * Los únicos nodos que no aportan contenido por sí mismos. Cualquier otro tipo
 * (una imagen, un `block`, un separador) cuenta como contenido aunque no tenga texto.
 */
const NODOS_SIN_CONTENIDO = new Set(['doc', 'paragraph', 'text', 'hardBreak']);

function esVacio(node: unknown): boolean {
	if (!isNode(node)) return true;
	if (node.type === 'text') return typeof node.text !== 'string' || node.text === '';
	if (typeof node.type !== 'string' || !NODOS_SIN_CONTENIDO.has(node.type)) return false;
	if (!Array.isArray(node.content)) return true;
	return node.content.every(esVacio);
}

/**
 * ¿El documento está vacío, a efectos de persistencia?
 *
 * Un `Editor` recién montado no emite `null`: `getJSON()` devuelve
 * `{ type: 'doc', content: [{ type: 'paragraph' }] }`. Emitir eso como valor de un
 * campo cuyo `emptyValue` es `null` rompería dos cosas del contrato de R3: el
 * documento vacío dejaría de ser indistinguishable del ausente, y `required` no
 * podría rechazarlo. Por eso `onupdate` normaliza a `null` lo que no tiene
 * contenido.
 *
 * La comprobación es conservadora: un documento con una imagen o con el nodo `block`
 * no tiene texto pero **sí** tiene contenido, y se emite entero.
 */
export function isEmptyDoc(doc: RichTextDoc | null | undefined): boolean {
	if (!doc || !Array.isArray(doc.content) || doc.content.length === 0) return true;
	return doc.content.every(esVacio);
}
