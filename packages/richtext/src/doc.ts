/**
 * Formato de documento del campo `richText`.
 *
 * El formato persistido es el JSON de ProseMirror (R2.1): exactamente el
 * `editor.getJSON()` del editor, sin traducción intermedia. Eso ata el contrato
 * de persistencia al schema del editor —los nombres de nodo y mark son contrato
 * (R2.4)— y por eso el tipo se declara aquí, en el camino de servidor, y no dentro
 * del componente: el campo, la Local API y la columna JSONB dependen de este módulo
 * y no de Tiptap.
 *
 * Los conversores de texto plano son la lectura **degradada** (R2.5): de un
 * documento con `h1`, `bold` o un bloque futuro solo se obtiene su texto, porque
 * aquí no hay schema de nodos. Es exactamente lo que necesita un placeholder, un
 * `title` derivado o la degradación a textarea del Admin, y no pretende ser el
 * formato de ida y vuelta. Lo que sí va y vuelve sin pérdida es el documento, por
 * el editor que lo produzca.
 */

/**
 * Documento almacenado por el campo `richText`: el JSON de ProseMirror que produce
 * el editor. Se declara con la forma mínima (`content` sin tipar) porque el schema
 * completo vive en el paquete del navegador; esta es la forma que necesitan el
 * servidor, la API y la base de datos.
 */
export interface RichTextDoc {
	type: 'doc';
	content?: unknown[];
}

interface DocNode {
	type?: unknown;
	text?: unknown;
	content?: unknown;
	attrs?: unknown;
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
 * documento con `heading`, `bold` o `flexiBlock` devuelve solo su texto, porque aquí no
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
 * (una imagen, un `flexiBlock`, un separador) cuenta como contenido aunque no tenga texto.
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
 * Vocabulario del schema del editor (R2.3): los nombres de nodo y mark que el
 * editor produce y, por tanto, los únicos que un documento persistido puede
 * contener. Son contrato de persistencia (R2.4): añadir es compatible, renombrar
 * o eliminar obliga a migrar los documentos ya guardados.
 *
 * El nodo `flexiBlock` (integración con `blocks`, R6): un bloque embebido del
 * campo `blocks`, atom y sin `content`. Sus datos van en `attrs` con el mismo
 * shape que una fila del campo `blocks` (`blockType`, `blockName?` y los campos
 * del bloque). Qué `blockType` están permitidos y qué campos válidos tienen es
 * cosa de la config del campo: aquí solo se juzga la forma (`attrs` objeto con
 * `blockType: string`).
 *
 * El nombre es `flexiBlock` y no `block` porque `block` ya es el nombre del
 * *grupo* de nodos de nivel bloque del schema de Tiptap: un tipo llamado igual
 * que un grupo reescribe la expresión `content: 'block+'` del doc (ProseMirror
 * resuelve el término hacia el tipo) y rompe todo el editor. Los documentos
 * guardados con el nombre original se renombran al montar el editor
 * (`normalizeLegacyBlocks` en `RichTextEditor`).
 */
export const RICH_TEXT_NODES = [
	'doc',
	'paragraph',
	'text',
	'flexiBlock',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'blockquote',
	'bulletList',
	'orderedList',
	'listItem',
	'codeBlock',
	'horizontalRule',
	'hardBreak',
] as const;

export const RICH_TEXT_MARKS = ['bold', 'italic', 'strike', 'code', 'link', 'underline'] as const;

const NODE_TYPES = new Set<string>(RICH_TEXT_NODES);
const MARK_TYPES = new Set<string>(RICH_TEXT_MARKS);

/** Los nodos permitidos dentro de `doc.content`: todo menos la propia raíz. */
const CHILD_TYPES = new Set<string>(RICH_TEXT_NODES.filter((t) => t !== 'doc'));

/**
 * Valida la forma de un documento richText de forma estricta (R4.1).
 *
 * Devuelve `true` cuando el valor es ausente (`null`/`undefined` — el `required`
 * lo juzga el llamador) o un documento válido: raíz `doc` con `content` no
 * vacío, nodos y marks del vocabulario, `text: string` en los nodos `text`,
 * marks solo sobre nodos `text` y `link` con `attrs.href: string`.
 *
 * Un nodo desconocido (p. ej. `heading` con `attrs.level`, o una imagen que el
 * schema no registra) es un documento que el editor descartaría al reabrir:
 * mejor rechazarlo en la puerta que persistir algo que no se puede volver a
 * editar. Devuelve un motivo corto, sin nombre de campo, para que el llamador
 * componga el mensaje completo.
 */
export function validateRichTextDoc(value: unknown): true | string {
	if (value === null || value === undefined) return true;
	if (!isRichTextDoc(value)) return 'debe ser un documento richText (JSON de ProseMirror)';
	if (!Array.isArray(value.content) || value.content.length === 0) {
		return 'debe ser un documento con contenido: el vacío se persiste como null';
	}
	for (let i = 0; i < value.content.length; i += 1) {
		const reason = validateNode(value.content[i], `content[${i}]`);
		if (reason !== true) return reason;
	}
	return true;
}

function validateNode(value: unknown, path: string): true | string {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return `contiene un nodo mal formado en ${path}`;
	}
	const node = value as Record<string, unknown>;
	const type = node.type;
	if (typeof type !== 'string' || !CHILD_TYPES.has(type)) {
		return `contiene un nodo desconocido '${String(type)}' en ${path}`;
	}
	if (type === 'text') {
		if (typeof node.text !== 'string') {
			return `contiene un nodo text sin texto en ${path}`;
		}
		const marks = node.marks === undefined ? [] : node.marks;
		if (!Array.isArray(marks)) return `contiene marks mal formadas en ${path}`;
		for (const mark of marks) {
			const reason = validateMark(mark, path);
			if (reason !== true) return reason;
		}
		return true;
	}
	if (type === 'flexiBlock') {
		return validateBlockNode(node, path);
	}
	// Los nodos que no son `text` no llevan marks en el JSON de ProseMirror.
	if (node.marks !== undefined) {
		return `contiene marks fuera de un nodo text en ${path}`;
	}
	if (node.content === undefined) return true;
	if (!Array.isArray(node.content)) {
		return `contiene un content mal formado en ${path}`;
	}
	for (let i = 0; i < node.content.length; i += 1) {
		const reason = validateNode(node.content[i], `${path}.content[${i}]`);
		if (reason !== true) return reason;
	}
	return true;
}

/**
 * Forma del nodo `flexiBlock` (R6): atom, sin `content`, con los datos del bloque
 * en `attrs` usando el shape de una fila del campo `blocks` — `blockType: string`,
 * `blockName` string si aparece y el resto de claves los campos del bloque, cuyo
 * tipado juzga core (que conoce la config del campo), no este módulo.
 */
function validateBlockNode(node: Record<string, unknown>, path: string): true | string {
	if (node.content !== undefined) {
		return `contiene un nodo flexiBlock con content en ${path}`;
	}
	const attrs = node.attrs;
	if (typeof attrs !== 'object' || attrs === null || Array.isArray(attrs)) {
		return `contiene un nodo flexiBlock sin attrs en ${path}`;
	}
	const record = attrs as Record<string, unknown>;
	if (typeof record.blockType !== 'string' || record.blockType === '') {
		return `contiene un nodo flexiBlock sin attrs.blockType en ${path}`;
	}
	if (record.blockName !== undefined && typeof record.blockName !== 'string') {
		return `contiene un nodo flexiBlock con attrs.blockName que no es string en ${path}`;
	}
	return true;
}

/**
 * Los bloques embebidos de un documento (R6): los `attrs` de cada nodo
 * `flexiBlock`, con el path dentro del documento (`content[3]`,
 * `content[1].content[0]`) y los índices de nodo (`[3]`, `[1, 0]`, 0-based en
 * cada nivel), para que core valide cada bloque con las reglas del campo
 * `blocks` — mismo `blockType` permitido y mismos campos — y le asigne el
 * número de nodo del richText. El documento ya validó su forma
 * (`validateRichTextDoc`), así que aquí no se re-comprueba nada.
 */
export function collectRichTextBlocks(
	doc: RichTextDoc | null | undefined,
): Array<{ attrs: Record<string, unknown>; path: string; nodePath: number[] }> {
	const found: Array<{ attrs: Record<string, unknown>; path: string; nodePath: number[] }> = [];
	const visit = (nodes: unknown[], prefix: string, indices: number[]): void => {
		for (let i = 0; i < nodes.length; i += 1) {
			const node = nodes[i];
			if (typeof node !== 'object' || node === null || Array.isArray(node)) continue;
			const record = node as Record<string, unknown>;
			const nodePath = `${prefix}[${i}]`;
			const nextIndices = [...indices, i];
			if (record.type === 'flexiBlock' && typeof record.attrs === 'object' && record.attrs !== null && !Array.isArray(record.attrs)) {
				found.push({ attrs: record.attrs as Record<string, unknown>, path: nodePath, nodePath: nextIndices });
			}
			if (Array.isArray(record.content)) visit(record.content, `${nodePath}.content`, nextIndices);
		}
	};
	if (doc && Array.isArray(doc.content)) visit(doc.content, 'content', []);
	return found;
}

function validateMark(value: unknown, path: string): true | string {	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return `contiene una mark mal formada en ${path}`;
	}
	const mark = value as Record<string, unknown>;
	if (typeof mark.type !== 'string' || !MARK_TYPES.has(mark.type)) {
		return `contiene una mark desconocida '${String(mark.type)}' en ${path}`;
	}
	if (mark.type === 'link') {
		const attrs = mark.attrs;
		if (typeof attrs !== 'object' || attrs === null || Array.isArray(attrs)) {
			return `contiene una mark link sin attrs en ${path}`;
		}
		if (typeof (attrs as Record<string, unknown>).href !== 'string') {
			return `contiene una mark link sin attrs.href en ${path}`;
		}
	}
	return true;
}

/**
 * ¿El documento está vacío, a efectos de persistencia?
 *
 * Un `Editor` recién montado no emite `null`: `getJSON()` devuelve
 * `{ type: 'doc', content: [{ type: 'paragraph' }] }`. Emitir eso como valor de un
 * campo cuyo `emptyValue` es `null` rompería dos cosas del contrato: el documento
 * vacío dejaría de ser distinguible del ausente, y `required` no podría rechazarlo
 * (R2.2, R4.2). Por eso `onupdate` normaliza a `null` lo que no tiene contenido.
 *
 * La comprobación es conservadora: un documento con una imagen o con el nodo `block`
 * no tiene texto pero **sí** tiene contenido, y se emite entero.
 */
export function isEmptyDoc(doc: RichTextDoc | null | undefined): boolean {
	if (!doc || !Array.isArray(doc.content) || doc.content.length === 0) return true;
	return doc.content.every(esVacio);
}
