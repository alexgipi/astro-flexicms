/**
 * Helpers de IA para el campo `richText` (spec `specs/ai/richtext-editing/`).
 *
 * Este módulo es seguro en servidor y en navegador: no importa Tiptap ni
 * Svelte. Trabaja sobre el JSON de ProseMirror (`RichTextDoc`) y el
 * vocabulario de `doc.ts`.
 */

import {
	collectRichTextBlocks,
	isRichTextDoc,
	validateRichTextDoc,
	RICH_TEXT_MARKS,
	RICH_TEXT_NODES,
	type RichTextDoc,
} from './doc';

export const AI_RICHTEXT_LIMITS = {
	maxMarkdownChars: 12000,
	maxOutlineChars: 12000,
	maxOutlineNodes: 200,
	maxOperationChars: 20000,
	maxDocChars: 200000,
	maxSelectionChars: 4000,
	maxOperations: 20,
	maxProposalSummaryChars: 200,
	maxOutputChars: 20000,
} as const;

export interface RichTextBlockSchema {
	slug: string;
	fields?: ReadonlyArray<{ name: string; required?: boolean }>;
	disableBlockName?: boolean;
}

export interface RichTextBlockValidationOptions {
	blocks?: readonly RichTextBlockSchema[];
	/** Validador adicional del consumidor (campos required/tipos de la config real). */
	validateBlock?: (blockType: string, attrs: Record<string, unknown>) => true | string;
	/** Canonicaliza attrs (ids/formatDraftValue) antes de construir el nodo. */
	normalizeBlock?: (blockType: string, attrs: Record<string, unknown>) => Record<string, unknown>;
}

export interface RichTextBlockInput {
	blockType: string;
	id?: string;
	blockName?: string;
	[key: string]: unknown;
}

export interface RichTextOutlineMark {
	from: number;
	to: number;
	type: string;
	attrs?: Record<string, unknown>;
}

export interface RichTextOutlineNode {
	ref: string;
	type: string;
	text?: string;
	marks?: RichTextOutlineMark[];
	attrs?: Record<string, unknown>;
	children?: RichTextOutlineNode[];
}

export interface RichTextOutlineResult {
	outline: RichTextOutlineNode[];
	truncated?: boolean;
}

interface RawNode {
	type?: unknown;
	text?: unknown;
	marks?: unknown;
	attrs?: unknown;
	content?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRawNode(value: unknown): value is RawNode {
	return isRecord(value);
}

function childrenOf(node: RawNode): RawNode[] {
	return Array.isArray(node.content) ? node.content.filter(isRawNode) : [];
}

function nodeText(node: RawNode): string {
	if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
	if (!Array.isArray(node.content)) return '';
	return node.content.map((child) => (isRawNode(child) ? nodeText(child) : '')).join('');
}

// ---------------------------------------------------------------------------
// Fingerprint / revisión del documento
// ---------------------------------------------------------------------------

function stableStringify(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record)
		.filter((key) => record[key] !== undefined)
		.sort();
	return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

/**
 * Canonicaliza para la huella: el editor serializa la unión de attrs de todos
 * los bloques (null/'' en los campos ausentes) y Tiptap puede añadir `marks: []`;
 * esos valores vacíos no cambian el documento a efectos de revisión.
 */
function canonicalHashValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonicalHashValue);
	if (value && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(record).sort()) {
			const entry = record[key];
			if (entry === undefined || entry === null || entry === '') continue;
			if (Array.isArray(entry) && entry.length === 0) continue;
			out[key] = canonicalHashValue(entry);
		}
		return out;
	}
	return value;
}

/** Hash estable y determinista del documento (FNV-1a de su JSON canónico). */
export function richTextDocFingerprint(doc: unknown): string {
	const text = stableStringify(canonicalHashValue(doc ?? null));
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i += 1) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return `rt-${hash.toString(16).padStart(8, '0')}`;
}

// ---------------------------------------------------------------------------
// Outline direccionable
// ---------------------------------------------------------------------------

function collectMarks(node: RawNode, text: string): RichTextOutlineMark[] {
	const marks: RichTextOutlineMark[] = [];
	if (typeof text !== 'string') return marks;
	let offset = 0;
	for (const child of childrenOf(node)) {
		if (child.type !== 'text' || typeof child.text !== 'string') continue;
		const length = child.text.length;
		if (Array.isArray(child.marks)) {
			for (const mark of child.marks) {
				if (!isRecord(mark) || typeof mark.type !== 'string') continue;
				const attrs = isRecord(mark.attrs) ? mark.attrs : undefined;
				marks.push({
					from: offset,
					to: offset + length,
					type: mark.type,
					...(attrs && Object.keys(attrs).length > 0 ? { attrs: { ...attrs } } : {}),
				});
			}
		}
		offset += length;
	}
	return marks;
}

function isTextblock(node: RawNode): boolean {
	const type = String(node.type ?? '');
	return type === 'paragraph' || type === 'codeBlock' || /^h[1-6]$/.test(type);
}

function buildOutlineNode(node: RawNode, ref: string): RichTextOutlineNode {
	const type = String(node.type ?? '');
	const attrs = isRecord(node.attrs) && Object.keys(node.attrs).length > 0
		? { attrs: { ...node.attrs } }
		: {};
	if (isTextblock(node)) {
		const text = nodeText(node);
		const marks = collectMarks(node, text);
		return {
			ref,
			type,
			...(text !== '' ? { text } : {}),
			...(marks.length > 0 ? { marks } : {}),
			...attrs,
		};
	}
	const children = childrenOf(node)
		.filter((child) => child.type !== 'text')
		.map((child, index) => buildOutlineNode(child, ref === '' ? String(index) : `${ref}.${index}`));
	const text = nodeText(node);
	return {
		ref,
		type,
		...(text !== '' && type === 'flexiBlock' ? { text } : {}),
		...attrs,
		...(children.length > 0 ? { children } : {}),
	};
}

/** Construye el outline direccionable (refs por índice) de un `RichTextDoc`. */
export function buildRichTextOutline(doc: RichTextDoc | null | undefined): RichTextOutlineNode[] {
	if (!isRichTextDoc(doc) || !Array.isArray(doc.content)) return [];
	return (doc.content as RawNode[])
		.filter(isRawNode)
		.map((node, index) => buildOutlineNode(node, String(index)));
}

/**
 * Igual que `filterRichTextOutline` pero sobre el documento: devuelve un doc con
 * solo los nodos pedidos (y sus descendientes), conservando la ruta/ancestros.
 */
export function filterRichTextDocByRefs(
	doc: RichTextDoc | null | undefined,
	refs: readonly string[],
): RichTextDoc {
	if (!isRichTextDoc(doc) || !Array.isArray(doc.content)) return { type: 'doc', content: [] };
	if (!Array.isArray(refs) || refs.length === 0) return doc;
	const wanted = new Set(refs.map((ref) => String(ref)));
	const filter = (nodes: RawNode[], prefix: string): unknown[] => {
		const out: unknown[] = [];
		nodes.forEach((node, index) => {
			const ref = prefix === '' ? String(index) : `${prefix}.${index}`;
			if (wanted.has(ref)) {
				out.push(JSON.parse(JSON.stringify(node)) as unknown);
				return;
			}
			if (isTextblock(node) || node.type === 'flexiBlock') return;
			const nonTextChildren = childrenOf(node).filter((child) => child.type !== 'text');
			if (nonTextChildren.length === 0) return;
			const kept = filter(nonTextChildren, ref);
			if (kept.length > 0) {
				out.push({
					...JSON.parse(JSON.stringify({ ...node, content: undefined })) as Record<string, unknown>,
					content: kept,
				});
			}
		});
		return out;
	};
	const top = childrenOf(doc as unknown as RawNode);
	const content = filter(top, '');
	return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] };
}

/** Filtra el outline a los nodos con `ref` pedidos (conserva ruta y descendientes). */
export function filterRichTextOutline(
	outline: readonly RichTextOutlineNode[],
	refs: readonly string[],
): RichTextOutlineNode[] {
	if (!Array.isArray(refs) || refs.length === 0) return [...outline];
	const wanted = new Set(refs.map((ref) => String(ref)));
	const filterNodes = (nodes: readonly RichTextOutlineNode[]): RichTextOutlineNode[] => {
		const out: RichTextOutlineNode[] = [];
		for (const node of nodes) {
			if (wanted.has(node.ref)) {
				out.push(node);
				continue;
			}
			if (!node.children || node.children.length === 0) continue;
			const children = filterNodes(node.children);
			if (children.length > 0) out.push({ ...node, children });
		}
		return out;
	};
	return filterNodes(outline);
}

function trimOutlineNodes(
	nodes: RichTextOutlineNode[],
	budget: { nodes: number },
): RichTextOutlineNode[] {
	const out: RichTextOutlineNode[] = [];
	for (const node of nodes) {
		if (budget.nodes <= 0) break;
		budget.nodes -= 1;
		const next: RichTextOutlineNode = { ...node };
		if (next.children) {
			const children = trimOutlineNodes(next.children, budget);
			if (children.length > 0) next.children = children;
			else delete next.children;
		}
		out.push(next);
	}
	return out;
}

/** Acota el outline al máximo de nodos y de caracteres JSON (con marca `truncated`). */
export function limitRichTextOutline(
	outline: readonly RichTextOutlineNode[],
	maxChars: number = AI_RICHTEXT_LIMITS.maxOutlineChars,
	maxNodes: number = AI_RICHTEXT_LIMITS.maxOutlineNodes,
): RichTextOutlineResult {
	const budget = { nodes: maxNodes };
	let limited = trimOutlineNodes([...outline], budget);
	let truncated = limited.length < outline.length;
	let json = JSON.stringify(limited);
	while (json.length > maxChars && limited.length > 0) {
		// Recorta el último nodo de nivel superior (conservador y determinista).
		limited = limited.slice(0, -1);
		truncated = true;
		json = JSON.stringify(limited);
	}
	return { outline: limited, ...(truncated ? { truncated: true } : {}) };
}

// ---------------------------------------------------------------------------
// Documento -> Markdown
// ---------------------------------------------------------------------------

function escapeMarkdownText(text: string): string {
	// Solo los caracteres que el parser inline interpretaría como mark/enlace.
	return text.replace(/([\\`*_~[\]])/g, '\\$1');
}

function inlineToMarkdown(nodes: readonly RawNode[]): string {
	let out = '';
	for (const node of nodes) {
		if (node.type === 'hardBreak') {
			out += '\n';
			continue;
		}
		if (node.type !== 'text') {
			if (Array.isArray(node.content)) {
				out += inlineToMarkdown(node.content.filter(isRawNode));
			}
			continue;
		}
		const text = typeof node.text === 'string' ? node.text : '';
		if (text === '') continue;
		const marks = Array.isArray(node.marks) ? node.marks.filter(isRecord) : [];
		const markTypes = new Set(marks.map((mark) => String(mark.type)));
		let piece = text;
		if (markTypes.has('code')) {
			piece = `\`${piece}\``;
		} else {
			// Escape solo lo que no vaya a ser interpretado como mark.
			if (!markTypes.has('italic') && !markTypes.has('bold') && !markTypes.has('strike')) {
				piece = escapeMarkdownText(piece);
			}
			if (markTypes.has('strike')) piece = `~~${piece}~~`;
			if (markTypes.has('bold')) piece = `**${piece}**`;
			if (markTypes.has('italic')) piece = `_${piece}_`;
			if (markTypes.has('underline')) piece = piece; // sin sintaxis markdown estándar
		}
		const link = marks.find((mark) => mark.type === 'link');
		if (link && isRecord(link.attrs) && typeof link.attrs.href === 'string') {
			piece = `[${piece}](${link.attrs.href})`;
		}
		out += piece;
	}
	return out;
}

function listItemToMarkdown(item: RawNode, indent: string, marker: string): string {
	const children = childrenOf(item);
	let out = '';
	let first = true;
	for (const child of children) {
		const type = String(child.type ?? '');
		if (type === 'bulletList' || type === 'orderedList') {
			const nested = listToMarkdown(child, `${indent}  `);
			out += `\n${nested}`;
			continue;
		}
		const content = nodeToMarkdownBlock(child, indent);
		if (first) {
			out += `${indent}${marker}${content}`;
			first = false;
		} else {
			out += `\n${indent}  ${content}`;
		}
	}
	if (first) out += `${indent}${marker}`;
	return out;
}

function listToMarkdown(node: RawNode, indent: string): string {
	const ordered = node.type === 'orderedList';
	const items = childrenOf(node).filter((child) => child.type === 'listItem');
	return items
		.map((item, index) => listItemToMarkdown(item, indent, ordered ? `${index + 1}. ` : '- '))
		.join('\n');
}

function nodeToMarkdownBlock(node: RawNode, indent = ''): string {
	const type = String(node.type ?? '');
	const children = childrenOf(node);
	if (type === 'paragraph') return inlineToMarkdown(children);
	if (/^h[1-6]$/.test(type)) {
		return `${'#'.repeat(Number(type.slice(1)))} ${inlineToMarkdown(children)}`;
	}
	if (type === 'blockquote') {
		const inner = children
			.map((child) => nodeToMarkdownBlock(child, indent))
			.join('\n\n');
		return inner
			.split('\n')
			.map((line) => `> ${line}`.trimEnd())
			.join('\n');
	}
	if (type === 'bulletList' || type === 'orderedList') return listToMarkdown(node, indent);
	if (type === 'codeBlock') {
		const text = nodeText(node);
		const fence = text.includes('```') ? '````' : '```';
		return `${fence}\n${text}\n${fence}`;
	}
	if (type === 'horizontalRule') return '---';
	if (type === 'flexiBlock') {
		const attrs = isRecord(node.attrs) ? node.attrs : {};
		const blockType = typeof attrs.blockType === 'string' ? attrs.blockType : 'block';
		const id = typeof attrs.id === 'string' && attrs.id !== '' ? ` id=${attrs.id}` : '';
		return `<!-- flexiBlock:${blockType}${id} -->`;
	}
	// Fallback: contenido en bloque o texto plano.
	if (children.length > 0) {
		return children.map((child) => nodeToMarkdownBlock(child, indent)).join('\n\n');
	}
	const text = nodeText(node);
	return text !== '' ? escapeMarkdownText(text) : '';
}

/** Documento richText -> Markdown del subconjunto soportado. */
export function richTextDocToMarkdown(doc: RichTextDoc | null | undefined): string {
	if (!isRichTextDoc(doc) || !Array.isArray(doc.content)) return '';
	const blocks = (doc.content as RawNode[])
		.filter(isRawNode)
		.map((node) => nodeToMarkdownBlock(node))
		.filter((block) => block !== '');
	return blocks.join('\n\n');
}

// ---------------------------------------------------------------------------
// Markdown -> Documento
// ---------------------------------------------------------------------------

export class RichTextConversionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'RichTextConversionError';
	}
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Valida un nodo `flexiBlock` (su `attrs`) contra el vocabulario de bloques del
 * campo. Los `null`/`undefined` de otros campos del bloque (el editor serializa
 * la unión de attrs) no cuentan como claves desconocidas.
 */
export function validateRichTextBlockAttrs(
	attrs: unknown,
	options: RichTextBlockValidationOptions = {},
): true | string {
	if (!isPlainRecord(attrs)) return 'el bloque no tiene attrs válidos';
	const blockType = typeof attrs.blockType === 'string' ? attrs.blockType : '';
	if (blockType === '') return 'el bloque no tiene blockType';
	if (attrs.id !== undefined && attrs.id !== null && typeof attrs.id !== 'string') {
		return 'el bloque tiene un id inválido';
	}
	if (attrs.blockName !== undefined && attrs.blockName !== null && typeof attrs.blockName !== 'string') {
		return 'el bloque tiene un blockName inválido';
	}
	if (options.blocks !== undefined) {
		const schema = options.blocks.find((block) => block.slug === blockType);
		if (!schema) return `el bloque '${blockType}' no está permitido en este campo`;
		const allowed = new Set<string>(['id', 'blockType', 'blockName']);
		for (const field of schema.fields ?? []) allowed.add(field.name);
		for (const [key, value] of Object.entries(attrs)) {
			if (allowed.has(key)) continue;
			if (value === undefined || value === null) continue;
			return `el bloque '${blockType}' contiene el campo desconocido '${key}'`;
		}
		for (const field of schema.fields ?? []) {
			if (!field.required) continue;
			const value = attrs[field.name];
			const empty =
				value === undefined ||
				value === null ||
				(typeof value === 'string' && value.trim() === '') ||
				(Array.isArray(value) && value.length === 0);
			if (empty) return `el bloque '${blockType}' requiere el campo '${field.name}'`;
		}
	}
	if (options.validateBlock) {
		const result = options.validateBlock(blockType, { ...attrs });
		if (result !== true) return result;
	}
	return true;
}

/** Normaliza un `RichTextBlockInput` a los `attrs` de un nodo `flexiBlock`. */
export function richTextBlockInputToAttrs(
	input: RichTextBlockInput,
	options: RichTextBlockValidationOptions = {},
): Record<string, unknown> {
	if (!isPlainRecord(input)) {
		throw new RichTextConversionError('Cada bloque debe ser un objeto con blockType.');
	}
	const raw: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(input)) {
		if (key === '_key' || value === undefined) continue;
		raw[key] = value;
	}
	const blockType = typeof raw.blockType === 'string' ? raw.blockType.trim() : '';
	if (blockType === '') {
		throw new RichTextConversionError('Cada bloque requiere un blockType no vacío.');
	}
	const attrs: Record<string, unknown> = { ...raw, blockType };
	const valid = validateRichTextBlockAttrs(attrs, options);
	if (valid !== true) {
		throw new RichTextConversionError(`Bloque inválido: ${valid}.`);
	}
	const normalized = options.normalizeBlock
		? options.normalizeBlock(blockType, attrs)
		: attrs;
	const validNormalized = validateRichTextBlockAttrs(normalized, options);
	if (validNormalized !== true) {
		throw new RichTextConversionError(`Bloque inválido: ${validNormalized}.`);
	}
	return normalized;
}

/** Convierte una lista de bloques estructurados en nodos `flexiBlock`. */
export function richTextBlocksToNodes(
	blocks: readonly RichTextBlockInput[],
	options: RichTextBlockValidationOptions = {},
): unknown[] {
	if (!Array.isArray(blocks)) {
		throw new RichTextConversionError('blocks debe ser una lista de bloques.');
	}
	if (blocks.length === 0) {
		throw new RichTextConversionError('blocks no puede estar vacío.');
	}
	return blocks.map((input) => ({
		type: 'flexiBlock',
		attrs: richTextBlockInputToAttrs(input, options),
	}));
}

/** Documento de bloques estructurados (solo nodos `flexiBlock`). */
export function richTextBlocksToDoc(
	blocks: readonly RichTextBlockInput[],
	options: RichTextBlockValidationOptions = {},
): RichTextDoc {
	return { type: 'doc', content: richTextBlocksToNodes(blocks, options) };
}

/** Valida los `flexiBlock` de un documento contra la configuración de bloques del campo. */
export function validateRichTextBlocks(
	doc: RichTextDoc | null | undefined,
	options: RichTextBlockValidationOptions = {},
): true | string {
	if (!isRichTextDoc(doc)) return true;
	for (const entry of collectRichTextBlocks(doc)) {
		const result = validateRichTextBlockAttrs(entry.attrs, options);
		if (result !== true) return result;
	}
	return true;
}

/** Valida forma + bloques con la config del campo (devuelve motivo o `true`). */
export function validateRichTextForField(
	value: unknown,
	options: RichTextBlockValidationOptions = {},
): true | string {
	const shape = validateRichTextDoc(value);
	if (shape !== true) return shape;
	return validateRichTextBlocks(isRichTextDoc(value) ? value : null, options);
}

type Mark = { type: string; attrs?: Record<string, unknown> };

function textNode(text: string, marks: readonly Mark[]): unknown {
	return {
		type: 'text',
		text,
		...(marks.length > 0 ? { marks: marks.map((mark) => ({ ...mark })) } : {}),
	};
}

const ESCAPABLE = new Set([...'\\`*_~[]']);

function findClosing(text: string, from: number, delimiter: string): number {
	let index = from;
	while (index < text.length) {
		if (text.startsWith(delimiter, index) && text[index - 1] !== '\\') return index;
		index += 1;
	}
	return -1;
}

function parseInline(input: string, inherited: readonly Mark[] = []): unknown[] {
	const out: unknown[] = [];
	let buffer = '';
	const flush = () => {
		if (buffer !== '') {
			out.push(textNode(buffer, inherited));
			buffer = '';
		}
	};
	let i = 0;
	while (i < input.length) {
		const char = input[i]!;
		if (char === '\\' && i + 1 < input.length && ESCAPABLE.has(input[i + 1]!)) {
			buffer += input[i + 1]!;
			i += 2;
			continue;
		}
		if (char === '\n') {
			flush();
			out.push({ type: 'hardBreak' });
			i += 1;
			continue;
		}
		const rest = input.slice(i);
		// Código inline
		if (char === '`') {
			const end = findClosing(input, i + 1, '`');
			if (end > i + 1) {
				flush();
				out.push(textNode(input.slice(i + 1, end), [...inherited, { type: 'code' }]));
				i = end + 1;
				continue;
			}
		}
		// Enlace [texto](href)
		if (char === '[') {
			const closeLabel = findClosing(input, i + 1, ']');
			if (closeLabel !== -1 && input[closeLabel + 1] === '(') {
				const closeHref = input.indexOf(')', closeLabel + 2);
				if (closeHref !== -1) {
					const label = input.slice(i + 1, closeLabel);
					const href = input.slice(closeLabel + 2, closeHref).trim();
					if (href !== '') {
						flush();
						const linkMark: Mark = { type: 'link', attrs: { href } };
						const inner = parseInline(label, [...inherited, linkMark]);
						out.push(...inner);
						i = closeHref + 1;
						continue;
					}
				}
			}
		}
		const pairs: Array<[string, string, Mark | null]> = [
			['**', '**', { type: 'bold' }],
			['__', '__', { type: 'bold' }],
			['~~', '~~', { type: 'strike' }],
			['*', '*', { type: 'italic' }],
			['_', '_', { type: 'italic' }],
		];
		let matched = false;
		for (const [open, close, mark] of pairs) {
			if (open === '*' && input.startsWith('**', i)) continue;
			if (open === '_' && input.startsWith('__', i)) continue;
			if (!input.startsWith(open, i)) continue;
			const end = findClosing(input, i + open.length, close);
			if (end <= i + open.length) continue;
			if (mark) {
				flush();
				out.push(...parseInline(input.slice(i + open.length, end), [...inherited, mark]));
				i = end + close.length;
				matched = true;
				break;
			}
		}
		if (matched) continue;
		buffer += char;
		i += 1;
	}
	flush();
	return mergeAdjacentText(out);
}

function marksKey(marks: readonly Mark[]): string {
	return marks
		.map((mark) => `${mark.type}:${mark.attrs ? JSON.stringify(mark.attrs) : ''}`)
		.sort()
		.join('|');
}

function mergeAdjacentText(nodes: unknown[]): unknown[] {
	const out: unknown[] = [];
	for (const node of nodes) {
		const record = node as Record<string, unknown>;
		if (
			record.type === 'text' &&
			typeof record.text === 'string' &&
			out.length > 0
		) {
			const prev = out[out.length - 1] as Record<string, unknown>;
			if (
				prev.type === 'text' &&
				typeof prev.text === 'string' &&
				marksKey((prev.marks as Mark[] | undefined) ?? []) ===
					marksKey((record.marks as Mark[] | undefined) ?? [])
			) {
				prev.text = `${prev.text}${record.text}`;
				continue;
			}
		}
		out.push(node);
	}
	return out;
}

function inlineContent(text: string): unknown[] {
	return parseInline(text);
}

function isBlank(line: string): boolean {
	return line.trim() === '';
}

function matchHeading(line: string): { level: number; text: string } | null {
	const match = /^(#{1,6})[ \t]+(.*)$/.exec(line);
	if (!match) return null;
	return { level: match[1]!.length, text: match[2]! };
}

function isHorizontalRule(line: string): boolean {
	return /^(?:\s{0,3})([-*_])(?:\s*\1){2,}\s*$/.test(line);
}

function isFence(line: string): boolean {
	return /^\s*(```+|~~~+)/.test(line);
}

function isBulletStart(line: string): { indent: number; text: string } | null {
	const match = /^(\s*)([-*+])[ \t]+(.*)$/.exec(line);
	if (!match) return null;
	return { indent: match[1]!.replace(/\t/g, '  ').length, text: match[3]! };
}

function isOrderedStart(line: string): { indent: number; text: string } | null {
	const match = /^(\s*)(\d+)[.)][ \t]+(.*)$/.exec(line);
	if (!match) return null;
	return { indent: match[1]!.replace(/\t/g, '  ').length, text: match[3]! };
}

function isBlockStart(line: string): boolean {
	return (
		isBlank(line) ||
		matchHeading(line) !== null ||
		isHorizontalRule(line) ||
		isFence(line) ||
		FLEXI_BLOCK_COMMENT.test(line.trim()) ||
		/^\s*>/.test(line) ||
		isBulletStart(line) !== null ||
		isOrderedStart(line) !== null
	);
}

function parseParagraph(lines: readonly string[]): unknown {
	const parts: unknown[] = [];
	let buffer = '';
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index]!;
		const hardBreak = / {2,}$/.test(line) || /\\$/.test(line);
		const cleaned = hardBreak ? line.replace(/ {2,}$/, '').replace(/\\$/, '') : line;
		buffer += cleaned;
		if (index < lines.length - 1) {
			if (hardBreak) {
				parts.push(...parseInline(buffer));
				buffer = '';
				parts.push({ type: 'hardBreak' });
			} else {
				buffer += ' ';
			}
		}
	}
	if (buffer !== '') parts.push(...parseInline(buffer));
	const content = mergeAdjacentText(parts);
	return {
		type: 'paragraph',
		...(content.length > 0 ? { content } : {}),
	};
}

function parseList(
	lines: readonly string[],
	start: number,
	indent: number,
	ordered: boolean,
	options: MarkdownToRichTextOptions = {},
): { node: unknown; next: number } {
	const items: unknown[] = [];
	let index = start;
	const markerAt = (line: string) => (ordered ? isOrderedStart(line) : isBulletStart(line));
	while (index < lines.length) {
		const line = lines[index]!;
		const marker = markerAt(line);
		if (!marker) break;
		if (marker.indent < indent) break;
		if (marker.indent > indent) break;
		index += 1;
		const itemLines: string[] = [marker.text];
		// Continuación del ítem: líneas no vacías e indentadas más que el marcador,
		// o líneas de la lista anidada.
		while (index < lines.length) {
			const nextLine = lines[index]!;
			if (isBlank(nextLine)) {
				// Una línea en blanco seguida de otra continuación indentada mantiene el ítem.
				const after = lines[index + 1];
				if (after !== undefined && /^\s+/.test(after)) {
					index += 1;
					itemLines.push('');
					continue;
				}
				break;
			}
			const nextMarker = markerAt(nextLine);
			if (nextMarker && nextMarker.indent <= indent) break;
			itemLines.push(nextLine);
			index += 1;
		}
		// Primera línea: párrafo; el resto se parsea como bloques (listas anidadas,
		// párrafos de continuación).
		const content: unknown[] = [];
		const first = itemLines[0] ?? '';
		content.push({
			type: 'paragraph',
			...(inlineContent(first).length > 0 ? { content: inlineContent(first) } : {}),
		});
		const restLines = itemLines.slice(1);
		if (restLines.length > 0) {
			for (const node of parseBlocks(restLines, options)) content.push(node);
		}
		items.push({ type: 'listItem', content });
	}
	return {
		node: { type: ordered ? 'orderedList' : 'bulletList', content: items },
		next: index,
	};
}

const FLEXI_BLOCK_COMMENT = /^<!--\s*flexiBlock:([A-Za-z0-9_.-]+)(?:\s+id=([^\s]+))?\s*-->$/;

function parseFlexiBlockComment(line: string, options: MarkdownToRichTextOptions): unknown | null {
	const match = FLEXI_BLOCK_COMMENT.exec(line.trim());
	if (!match) return null;
	const blockType = match[1]!;
	const input: RichTextBlockInput = {
		blockType,
		...(match[2] ? { id: match[2] } : {}),
	};
	try {
		return {
			type: 'flexiBlock',
			attrs: richTextBlockInputToAttrs(input, options),
		};
	} catch (error) {
		throw error instanceof RichTextConversionError
			? error
			: new RichTextConversionError('Bloque flexiBlock inválido.');
	}
}

function parseBlocks(
	lines: readonly string[],
	options: MarkdownToRichTextOptions = {},
): unknown[] {
	const out: unknown[] = [];
	let index = 0;
	while (index < lines.length) {
		const line = lines[index]!;
		if (isBlank(line)) {
			index += 1;
			continue;
		}
		if (FLEXI_BLOCK_COMMENT.test(line.trim())) {
			out.push(parseFlexiBlockComment(line, options));
			index += 1;
			continue;
		}
		const fence = /^\s*(```+|~~~+)(.*)$/.exec(line);
		if (fence) {
			const marker = fence[1]!;
			const language = fence[2]!.trim();
			index += 1;
			const codeLines: string[] = [];
			while (index < lines.length && !lines[index]!.trim().startsWith(marker)) {
				codeLines.push(lines[index]!);
				index += 1;
			}
			if (index < lines.length) index += 1;
			const text = codeLines.join('\n');
			out.push({
				type: 'codeBlock',
				...(text !== '' ? { content: [textNode(text, [])] } : {}),
				...(language !== '' ? { attrs: { language } } : {}),
			});
			continue;
		}
		const heading = matchHeading(line);
		if (heading) {
			const content = parseInline(heading.text);
			out.push({
				type: `h${heading.level}`,
				...(content.length > 0 ? { content } : {}),
			});
			index += 1;
			continue;
		}
		if (isHorizontalRule(line)) {
			out.push({ type: 'horizontalRule' });
			index += 1;
			continue;
		}
		if (/^\s*>/.test(line)) {
			const quoteLines: string[] = [];
			while (index < lines.length && /^\s*>/.test(lines[index]!)) {
				quoteLines.push(lines[index]!.replace(/^\s*>[ \t]?/, ''));
				index += 1;
			}
			const content = parseBlocks(quoteLines, options);
			out.push({
				type: 'blockquote',
				...(content.length > 0 ? { content } : [{ type: 'paragraph' }]),
			});
			continue;
		}
		if (isBulletStart(line)) {
			const indent = isBulletStart(line)!.indent;
			const { node, next } = parseList(lines, index, indent, false, options);
			out.push(node);
			index = next;
			continue;
		}
		if (isOrderedStart(line)) {
			const indent = isOrderedStart(line)!.indent;
			const { node, next } = parseList(lines, index, indent, true, options);
			out.push(node);
			index = next;
			continue;
		}
		// Párrafo hasta el siguiente bloque o línea en blanco.
		const paragraphLines: string[] = [line];
		index += 1;
		while (index < lines.length && !isBlockStart(lines[index]!)) {
			paragraphLines.push(lines[index]!);
			index += 1;
		}
		out.push(parseParagraph(paragraphLines));
	}
	return out;
}

export interface MarkdownToRichTextOptions extends RichTextBlockValidationOptions {
	/** Si es true no llama a `validateRichTextDoc` (uso interno/tests). */
	skipValidation?: boolean;
}

/**
 * Markdown del subconjunto soportado -> `RichTextDoc`.
 * Lanza `RichTextConversionError` si el resultado no pasa la validación del campo.
 */
export function markdownToRichTextDoc(
	markdown: string,
	options: MarkdownToRichTextOptions = {},
): RichTextDoc | null {
	if (typeof markdown !== 'string') {
		throw new RichTextConversionError('El contenido Markdown debe ser un string.');
	}
	const normalized = markdown.replace(/\r\n?/g, '\n').trim();
	if (normalized === '') return null;
	if (/<\/?[a-zA-Z][^>]*>/.test(normalized)) {
		throw new RichTextConversionError('El Markdown no admite HTML crudo.');
	}
	const content = parseBlocks(normalized.split('\n'), options);
	if (content.length === 0) return null;
	const doc: RichTextDoc = { type: 'doc', content };
	if (!options.skipValidation) {
		const valid = validateRichTextForField(doc, options);
		if (valid !== true) {
			throw new RichTextConversionError(`Markdown inválido para richText: ${valid}.`);
		}
	}
	return doc;
}

/** ¿El texto plano / markdown usa solo el subconjunto reconocido por el conversor? */
export function isRichTextMarkdownSafe(markdown: string): boolean {
	try {
		markdownToRichTextDoc(markdown);
		return true;
	} catch {
		return false;
	}
}

export const RICH_TEXT_AI_NODE_TYPES = RICH_TEXT_NODES;
export const RICH_TEXT_AI_MARK_TYPES = RICH_TEXT_MARKS;
