import {
	AI_RICHTEXT_LIMITS,
	RichTextConversionError,
	collectRichTextBlocks,
	isEmptyDoc,
	isRichTextDoc,
	markdownToRichTextDoc,
	richTextBlocksToDoc,
	richTextBlocksToNodes,
	validateRichTextBlockAttrs,
	validateRichTextForField,
	type RichTextBlockInput,
	type RichTextBlockValidationOptions,
	type RichTextDoc,
} from '@flexicms/richtext/server';

export type RichTextContent =
	| { markdown: string }
	| { blocks: RichTextBlockInput[] }
	| { text: string; inline?: boolean };

export type RichTextOperation =
	| { op: 'replace_doc'; markdown?: string; blocks?: RichTextBlockInput[] }
	| { op: 'replace_node'; ref: string; content: RichTextContent }
	| { op: 'replace_nodes'; refs: string[]; content: RichTextContent }
	| { op: 'insert_before'; ref: string; content: RichTextContent }
	| { op: 'insert_after'; ref: string; content: RichTextContent }
	| { op: 'delete_node'; ref: string }
	| { op: 'update_block'; ref: string; attrs: Record<string, unknown> };

export interface RichTextOperationTarget {
	kind: 'document' | 'node' | 'block' | 'textblock';
	ref?: string;
	refs?: string[];
	range?: { from: number; to: number };
}

export interface PreparedRichTextOperation {
	id: string;
	op: RichTextOperation['op'];
	label: string;
	target: RichTextOperationTarget;
	before?: unknown;
	after?: unknown;
	input: RichTextOperation;
}

export interface PrepareRichTextOptions extends RichTextBlockValidationOptions {
	maxOperations?: number;
	maxOperationChars?: number;
}

export type RichTextPrepareResult =
	| { ok: true; doc: RichTextDoc; operations: PreparedRichTextOperation[] }
	| { ok: false; error: string };

interface RawNode {
	type?: unknown;
	text?: unknown;
	attrs?: unknown;
	content?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function asNode(value: unknown): RawNode | null {
	return isRecord(value) ? (value as RawNode) : null;
}

function childNodes(node: RawNode): RawNode[] {
	return Array.isArray(node.content)
		? node.content.map(asNode).filter((child): child is RawNode => child !== null)
		: [];
}

function isTextblock(node: RawNode): boolean {
	const type = String(node.type ?? '');
	return type === 'paragraph' || type === 'codeBlock' || /^h[1-6]$/.test(type);
}

function nodeText(node: unknown): string {
	const record = asNode(node);
	if (!record) return '';
	if (record.type === 'text') return typeof record.text === 'string' ? record.text : '';
	return childNodes(record).map(nodeText).join('');
}

function normalizeRef(ref: unknown): string {
	if (typeof ref !== 'string' || ref.trim() === '' || ref !== ref.trim()) return '';
	const segments = ref.split('.');
	if (segments.some((segment) => !/^\d+$/.test(segment))) return '';
	return ref;
}

function refPath(ref: string): number[] {
	return ref.split('.').map((segment) => Number(segment));
}

export interface ResolvedRichTextRef {
	node: RawNode;
	parent: RawNode[];
	index: number;
	path: number[];
}

/** Resuelve una ref del outline (índices por nivel sobre nodos no-text) en un documento. */
export function resolveRichTextRef(
	doc: RichTextDoc | null | undefined,
	rawRef: string,
): ResolvedRichTextRef | null {
	const ref = normalizeRef(rawRef);
	if (!ref || !isRichTextDoc(doc) || !Array.isArray(doc.content)) return null;
	const path = refPath(ref);
	let container: RawNode = doc as unknown as RawNode;
	let parent: RawNode[] = [];
	let index = -1;
	let node: RawNode | null = null;
	for (const segment of path) {
		const rawContent = Array.isArray(container.content) ? (container.content as unknown[]) : [];
		let seen = -1;
		let rawIndex = -1;
		let found: RawNode | null = null;
		for (let i = 0; i < rawContent.length; i += 1) {
			const candidate = asNode(rawContent[i]);
			if (!candidate || candidate.type === 'text') continue;
			seen += 1;
			if (seen === segment) {
				rawIndex = i;
				found = candidate;
				break;
			}
		}
		if (!found) return null;
		parent = rawContent as RawNode[];
		index = rawIndex;
		node = found;
		container = found;
	}
	if (!node) return null;
	return { node, parent, index, path };
}

function hasFlexiBlockDescendant(node: unknown, includeSelf: boolean): boolean {
	const record = asNode(node);
	if (!record) return false;
	if (includeSelf && record.type === 'flexiBlock') return true;
	return childNodes(record).some((child) =>
		hasFlexiBlockDescendant(child, child.type === 'flexiBlock'),
	);
}

function collectFlexiBlockIds(doc: RichTextDoc | null | undefined): Set<string> {
	const ids = new Set<string>();
	const occurrences = new Map<string, number>();
	for (const entry of collectRichTextBlocks(doc)) {
		if (typeof entry.attrs.id === 'string' && entry.attrs.id !== '') {
			ids.add(`id:${entry.attrs.id}`);
			continue;
		}
		const blockType = String(entry.attrs.blockType ?? '');
		const count = (occurrences.get(blockType) ?? 0) + 1;
		occurrences.set(blockType, count);
		ids.add(`anon:${blockType}:${count}`);
	}
	return ids;
}

function contentToDoc(
	input: Pick<Extract<RichTextOperation, { op: 'replace_doc' }>, 'markdown' | 'blocks'>,
	options: PrepareRichTextOptions,
): RichTextDoc | null {
	const hasMarkdown = typeof input.markdown === 'string';
	const hasBlocks = Array.isArray(input.blocks);
	if (!hasMarkdown && !hasBlocks) {
		throw new RichTextConversionError('La operación requiere markdown o blocks.');
	}
	if (hasMarkdown && hasBlocks) {
		throw new RichTextConversionError('Usa markdown o blocks, no ambos.');
	}
	let doc: RichTextDoc | null;
	if (hasBlocks) {
		doc = richTextBlocksToDoc(input.blocks!, options);
	} else {
		const markdown = input.markdown!;
		if (markdown.length > (options.maxOperationChars ?? AI_RICHTEXT_LIMITS.maxOperationChars)) {
			throw new RichTextConversionError('El contenido de la operación supera el máximo permitido.');
		}
		doc = markdownToRichTextDoc(markdown, { ...options, skipValidation: true });
		if (doc !== null) {
			const valid = validateRichTextForField(doc, options);
			if (valid !== true) {
				throw new RichTextConversionError(`Contenido inválido: ${valid}.`);
			}
		}
	}
	return doc;
}

function inlineContentFromText(text: string): unknown[] {
	const lines = text.split('\n');
	const out: unknown[] = [];
	lines.forEach((line, index) => {
		if (index > 0) out.push({ type: 'hardBreak' });
		if (line !== '') out.push({ type: 'text', text: line });
	});
	return out;
}

function contentToBlockNodes(
	content: RichTextContent,
	options: PrepareRichTextOptions,
): { nodes: unknown[] } {
	if (!isRecord(content)) {
		throw new RichTextConversionError('Contenido de operación inválido.');
	}
	const keys = Object.keys(content);
	if ('blocks' in content) {
		if (keys.some((key) => key !== 'blocks')) {
			throw new RichTextConversionError('Usa solo blocks en el contenido estructurado.');
		}
	} else if ('markdown' in content) {
		if (keys.some((key) => key !== 'markdown')) {
			throw new RichTextConversionError('Usa solo markdown en el contenido Markdown.');
		}
	} else if ('text' in content) {
		if (keys.some((key) => key !== 'text' && key !== 'inline')) {
			throw new RichTextConversionError('Usa solo text/inline en el contenido de texto.');
		}
	} else {
		throw new RichTextConversionError('El contenido debe declarar markdown, blocks o text.');
	}
	if ('blocks' in content) {
		return { nodes: richTextBlocksToNodes(content.blocks, options) };
	}
	if ('markdown' in content) {
		if (typeof content.markdown !== 'string') {
			throw new RichTextConversionError('markdown debe ser un string.');
		}
		if (content.markdown.length > (options.maxOperationChars ?? AI_RICHTEXT_LIMITS.maxOperationChars)) {
			throw new RichTextConversionError('El contenido de la operación supera el máximo permitido.');
		}
		const doc = markdownToRichTextDoc(content.markdown, { ...options, skipValidation: true });
		if (doc === null) return { nodes: [] };
		const valid = validateRichTextForField(doc, options);
		if (valid !== true) throw new RichTextConversionError(`Contenido inválido: ${valid}.`);
		return { nodes: clone(doc.content ?? []) };
	}
	if ('text' in content) {
		if (typeof content.text !== 'string') {
			throw new RichTextConversionError('text debe ser un string.');
		}
		if (content.text.length > (options.maxOperationChars ?? AI_RICHTEXT_LIMITS.maxOperationChars)) {
			throw new RichTextConversionError('El contenido de la operación supera el máximo permitido.');
		}
		const inline = inlineContentFromText(content.text);
		return {
			nodes: [{ type: 'paragraph', ...(inline.length > 0 ? { content: inline } : {}) }],
		};
	}
	throw new RichTextConversionError('El contenido debe declarar markdown, blocks o text.');
}

function contentToInlineNodes(content: RichTextContent): unknown[] {
	if (!isRecord(content)) {
		throw new RichTextConversionError('Contenido inline inválido.');
	}
	if ('text' in content) {
		if (typeof content.text !== 'string') {
			throw new RichTextConversionError('text debe ser un string.');
		}
		if (content.inline !== true) {
			throw new RichTextConversionError(
				'Este nodo es un bloque de texto: usa { text, inline: true } o Markdown.',
			);
		}
		return inlineContentFromText(content.text);
	}
	if ('markdown' in content) {
		if (typeof content.markdown !== 'string') {
			throw new RichTextConversionError('markdown debe ser un string.');
		}
		const doc = markdownToRichTextDoc(content.markdown);
		if (doc === null) {
			throw new RichTextConversionError(
				'El contenido Markdown de bloque no es válido dentro de un nodo de texto.',
			);
		}
		const blocks = (doc.content ?? []).map(asNode).filter((n): n is RawNode => n !== null);
		if (blocks.length !== 1 || !isTextblock(blocks[0]!)) {
			throw new RichTextConversionError(
				'El contenido Markdown de bloque no es válido dentro de un nodo de texto; usa texto inline.',
			);
		}
		const inner = blocks[0]!;
		if (inner.type === 'codeBlock') {
			throw new RichTextConversionError('No se puede insertar un codeBlock inline.');
		}
		return clone(childNodes(inner));
	}
	if ('blocks' in content) {
		throw new RichTextConversionError(
			'No se pueden insertar bloques dentro de un nodo de texto; usa Markdown inline o texto.',
		);
	}
	throw new RichTextConversionError('Contenido inline inválido.');
}

function describeTarget(node: RawNode | null, ref: string): string {
	if (!node) return ref;
	const type = String(node.type ?? '');
	if (type === 'flexiBlock') {
		const attrs = isRecord(node.attrs) ? node.attrs : {};
		return `bloque ${String(attrs.blockType ?? '')} (${ref})`;
	}
	if (type === 'paragraph') return `párrafo (${ref})`;
	if (/^h[1-6]$/.test(type)) return `título ${type} (${ref})`;
	if (type === 'bulletList' || type === 'orderedList') return `lista (${ref})`;
	if (type === 'blockquote') return `cita (${ref})`;
	if (type === 'codeBlock') return `bloque de código (${ref})`;
	return `${type || 'nodo'} (${ref})`;
}

function operationLabel(
	node: RawNode | null,
	ref: string,
	op: RichTextOperation['op'],
	detail?: string,
): string {
	const description = describeTarget(node, ref);
	switch (op) {
		case 'replace_doc':
			return 'Reemplazar documento';
		case 'replace_node':
			return `Reescribir ${description}`;
		case 'replace_nodes':
			return `Reescribir ${detail ?? 'varios nodos'} (${ref})`;
		case 'insert_before':
			return `Insertar antes de ${description}`;
		case 'insert_after':
			return `Insertar después de ${description}`;
		case 'delete_node':
			return `Eliminar ${description}`;
		case 'update_block':
			return `Actualizar ${description}`;
	}
}

function normalizeDocShape(doc: RichTextDoc): RichTextDoc {
	if (!Array.isArray(doc.content) || doc.content.length === 0) {
		return { type: 'doc', content: [{ type: 'paragraph' }] };
	}
	return doc;
}

function validateOperationSize(op: RichTextOperation, maxChars: number): void {
	try {
		const serialized = JSON.stringify(op);
		if (serialized.length > maxChars) {
			throw new RichTextConversionError('La operación supera el máximo de caracteres permitido.');
		}
	} catch (error) {
		if (error instanceof RichTextConversionError) throw error;
		throw new RichTextConversionError('La operación no es serializable.');
	}
}

/**
 * Valida operaciones de propuesta contra el documento base y calcula el
 * documento resultante sin mutar la entrada. Todas las refs se resuelven contra
 * el documento base; las operaciones sobre el mismo nodo o anidados deben
 * combinarse en una sola operación (error seguro si se solapan).
 */
export function prepareRichTextOperations(
	baseDoc: RichTextDoc | null | undefined,
	operations: readonly RichTextOperation[],
	options: PrepareRichTextOptions = {},
): RichTextPrepareResult {
	try {
		const maxOperations = options.maxOperations ?? AI_RICHTEXT_LIMITS.maxOperations;
		const maxChars = options.maxOperationChars ?? AI_RICHTEXT_LIMITS.maxOperationChars;
		if (!Array.isArray(operations) || operations.length === 0) {
			return { ok: false, error: 'operations must contain at least one operation.' };
		}
		if (operations.length > maxOperations) {
			return { ok: false, error: `operations cannot exceed ${maxOperations} items.` };
		}
		const base: RichTextDoc = isRichTextDoc(baseDoc)
			? clone(baseDoc)
			: { type: 'doc', content: [] };
		const hasEmptyBase = Array.isArray(base.content) && base.content.length === 0;
		const prepared: PreparedRichTextOperation[] = [];
		const pathList: Array<{ opIndex: number; path: number[]; ref?: string }> = [];

		operations.forEach((rawOp, index) => {
			if (!isRecord(rawOp) || typeof rawOp.op !== 'string') {
				throw new RichTextConversionError(`Operación ${index + 1} inválida.`);
			}
			const op = rawOp as unknown as RichTextOperation;
			validateOperationSize(op, maxChars);
			if (op.op === 'replace_doc') {
				if (operations.length > 1) {
					throw new RichTextConversionError(
						'replace_doc debe ser la única operación de la propuesta.',
					);
				}
				const nextDoc = contentToDoc(op, options);
				const normalized = nextDoc ? normalizeDocShape(nextDoc) : normalizeDocShape({ type: 'doc', content: [] });
				const beforeIds = collectFlexiBlockIds(base);
				if (beforeIds.size > 0) {
					const afterIds = collectFlexiBlockIds(normalized);
					const missing = [...beforeIds].filter((id) => !afterIds.has(id));
					if (missing.length > 0) {
						throw new RichTextConversionError(
							'replace_doc eliminaría flexiBlock existentes; inclúyelos con blocks o usa operaciones por nodo.',
						);
					}
				}
				const valid = validateRichTextForField(normalized, options);
				if (valid !== true) throw new RichTextConversionError(`Documento inválido: ${valid}.`);
				prepared.push({
					id: `op-${index + 1}`,
					op: op.op,
					label: operationLabel(null, '', op.op),
					target: { kind: 'document' },
					before: clone(base),
					after: clone(normalized),
					input: op,
				});
				return;
			}
			if (op.op === 'replace_nodes') {
				if (!Array.isArray(op.refs) || op.refs.length < 2) {
					throw new RichTextConversionError('replace_nodes requiere al menos dos refs.');
				}
				const normalizedRefs = op.refs.map((candidate) => normalizeRef(candidate));
				if (normalizedRefs.some((candidate) => !candidate)) {
					throw new RichTextConversionError(`Operación ${index + 1}: refs inválidas.`);
				}
				if (new Set(normalizedRefs).size !== normalizedRefs.length) {
					throw new RichTextConversionError('replace_nodes contiene refs repetidas.');
				}
				const resolvedList = normalizedRefs.map((candidate) => {
					const entry = resolveRichTextRef(base, candidate);
					if (!entry) {
						throw new RichTextConversionError(
							`La ref '${candidate}' no existe en la revisión actual.`,
						);
					}
					return { ref: candidate, ...entry };
				});
				resolvedList.sort((a, b) => {
					const len = Math.max(a.path.length, b.path.length);
					for (let i = 0; i < len; i += 1) {
						const diff = (a.path[i] ?? -1) - (b.path[i] ?? -1);
						if (diff !== 0) return diff;
					}
					return 0;
				});
				const firstPath = resolvedList[0]!.path;
				const parentPath = firstPath.slice(0, -1);
				const indices = resolvedList.map((entry) => entry.path[entry.path.length - 1]!);
				const sameParent = resolvedList.every((entry) => {
					const path = entry.path;
					if (path.length !== firstPath.length) return false;
					return path.slice(0, -1).every((segment, i) => segment === parentPath[i]);
				});
				if (!sameParent) {
					throw new RichTextConversionError(
						'replace_nodes requiere nodos hermanos en el mismo contenedor.',
					);
				}
				for (let i = 0; i < indices.length; i += 1) {
					const expected = indices[0]! + i;
					if (indices[i] !== expected) {
						throw new RichTextConversionError('replace_nodes requiere nodos contiguos.');
					}
				}
				for (const entry of resolvedList) {
					const path = entry.path;
					for (const prior of pathList) {
						const overlap =
							prior.ref === entry.ref ||
							prior.path.every((segment, i) => path[i] === segment) ||
							path.every((segment, i) => prior.path[i] === segment);
						if (overlap) {
							throw new RichTextConversionError(
								'Las operaciones sobre el mismo nodo o anidados deben combinarse en una sola operación.',
							);
						}
					}
					if (hasFlexiBlockDescendant(entry.node, false)) {
						throw new RichTextConversionError(
							'La operación reemplazaría flexiBlock anidados; refiérelos explícitamente.',
						);
					}
					pathList.push({ opIndex: index, path, ref: entry.ref });
				}
				const blocks = contentToBlockNodes(op.content, options);
				if (blocks.nodes.length === 0) {
					throw new RichTextConversionError('replace_nodes no tiene contenido de reemplazo.');
				}
				const refs = resolvedList.map((entry) => entry.ref);
				prepared.push({
					id: `op-${index + 1}`,
					op: op.op,
					label: operationLabel(
						resolvedList[0]!.node,
						`${refs[0]}–${refs[refs.length - 1]}`,
						op.op,
						`${refs.length} nodos`,
					),
					target: {
						kind: 'node',
						ref: refs[0],
						refs,
					},
					before: clone(resolvedList.map((entry) => entry.node)),
					after: clone(blocks.nodes),
					input: { ...op, refs, content: op.content },
				});
				return;
			}
			const ref = 'ref' in op ? normalizeRef(op.ref) : '';
			if (!ref) throw new RichTextConversionError(`Operación ${index + 1}: ref inválida.`);
			const resolved = resolveRichTextRef(base, ref);
			if (!resolved) {
				throw new RichTextConversionError(`La ref '${ref}' no existe en la revisión actual.`);
			}
			const path = resolved.path;
			for (const prior of pathList) {
				const overlap =
					prior.ref === ref ||
					prior.path.every((segment, i) => path[i] === segment) ||
					path.every((segment, i) => prior.path[i] === segment);
				if (overlap) {
					throw new RichTextConversionError(
						'Las operaciones sobre el mismo nodo o anidados deben combinarse en una sola operación.',
					);
				}
			}
			pathList.push({ opIndex: index, path, ref });
			const node = resolved.node;
			const targetKind: RichTextOperationTarget['kind'] =
				node.type === 'flexiBlock' ? 'block' : isTextblock(node) ? 'textblock' : 'node';
			const target: RichTextOperationTarget = { kind: targetKind, ref };

			if (op.op === 'delete_node') {
				if (hasFlexiBlockDescendant(node, false)) {
					throw new RichTextConversionError(
						'La operación eliminaría flexiBlock anidados; refiérelos explícitamente.',
					);
				}
				prepared.push({
					id: `op-${index + 1}`,
					op: op.op,
					label: operationLabel(node, ref, op.op),
					target,
					before: clone(node),
					input: op,
				});
				return;
			}
			if (op.op === 'update_block') {
				if (node.type !== 'flexiBlock' || !isRecord(node.attrs)) {
					throw new RichTextConversionError(`La ref '${ref}' no apunta a un flexiBlock.`);
				}
				if (!isRecord(op.attrs)) {
					throw new RichTextConversionError('update_block requiere attrs.');
				}
				const currentAttrs = node.attrs as Record<string, unknown>;
				if (
					op.attrs.blockType !== undefined &&
					op.attrs.blockType !== currentAttrs.blockType
				) {
					throw new RichTextConversionError('update_block no puede cambiar blockType.');
				}
				const merged: Record<string, unknown> = {
					...currentAttrs,
					...op.attrs,
					blockType: currentAttrs.blockType,
					...(currentAttrs.id !== undefined ? { id: currentAttrs.id } : {}),
				};
				const valid = validateRichTextBlockAttrs(merged, options);
				if (valid !== true) throw new RichTextConversionError(`Bloque inválido: ${valid}.`);
				prepared.push({
					id: `op-${index + 1}`,
					op: op.op,
					label: operationLabel(node, ref, op.op),
					target,
					before: clone(currentAttrs),
					after: clone(merged),
					input: { op: 'update_block', ref, attrs: merged },
				});
				return;
			}
			if (op.op === 'replace_node') {
				if (hasFlexiBlockDescendant(node, false)) {
					throw new RichTextConversionError(
						'La operación reemplazaría flexiBlock anidados; refiérelos explícitamente.',
					);
				}
				const replacement = resolveReplacementNodes(node, op.content, options);
				prepared.push({
					id: `op-${index + 1}`,
					op: op.op,
					label: operationLabel(node, ref, op.op),
					target,
					before: clone(node),
					after: clone(replacement.length === 1 ? replacement[0] : replacement),
					input: { ...op, content: op.content },
				});
				return;
			}
			if (op.op === 'insert_before' || op.op === 'insert_after') {
				const blocks = contentToBlockNodes(op.content, options);
				if (blocks.nodes.length === 0) {
					throw new RichTextConversionError('La inserción no tiene contenido.');
				}
				prepared.push({
					id: `op-${index + 1}`,
					op: op.op,
					label: operationLabel(node, ref, op.op),
					target,
					after: clone(blocks.nodes),
					input: op,
				});
				return;
			}
			throw new RichTextConversionError(`Operación '${String((op as { op?: unknown }).op)}' no soportada.`);
		});

		// Aplica de mayor a menor índice para que las refs base sigan siendo válidas.
		const ordered = [...prepared].sort((a, b) => {
			if (a.op === 'replace_doc') return -1;
			if (b.op === 'replace_doc') return 1;
			const pa = refPath(a.target.ref ?? '0');
			const pb = refPath(b.target.ref ?? '0');
			const len = Math.max(pa.length, pb.length);
			for (let i = 0; i < len; i += 1) {
				const diff = (pb[i] ?? -1) - (pa[i] ?? -1);
				if (diff !== 0) return diff;
			}
			return 0;
		});
		let working: RichTextDoc = hasEmptyBase && !prepared.some((p) => p.target.kind !== 'document')
			? normalizeDocShape(clone(base))
			: clone(base);
		for (const op of ordered) {
			if (op.op === 'replace_doc') {
				working = op.after as RichTextDoc;
				continue;
			}
			const ref = op.target.ref!;
			const resolved = resolveRichTextRef(working, ref);
			if (!resolved) {
				throw new RichTextConversionError(`La ref '${ref}' no existe al aplicar la operación.`);
			}
			const node = resolved.node;
			if (op.op === 'delete_node') {
				resolved.parent.splice(resolved.index, 1);
				continue;
			}
			if (op.op === 'update_block') {
				const input = op.input as Extract<RichTextOperation, { op: 'update_block' }>;
				node.attrs = clone(input.attrs);
				continue;
			}
			if (op.op === 'replace_node') {
				const input = op.input as Extract<RichTextOperation, { op: 'replace_node' }>;
				const nodes = resolveReplacementNodes(node, input.content, options) as RawNode[];
				resolved.parent.splice(resolved.index, 1, ...nodes);
				continue;
			}
			if (op.op === 'replace_nodes') {
				const input = op.input as Extract<RichTextOperation, { op: 'replace_nodes' }>;
				const refs = op.target.refs ?? input.refs;
				const entries = refs
					.map((candidate) => resolveRichTextRef(working, candidate))
					.filter((entry): entry is ResolvedRichTextRef => entry !== null)
					.sort((a, b) => b.index - a.index);
				if (entries.length !== refs.length || entries.length === 0) {
					throw new RichTextConversionError(
						'Una de las refs de replace_nodes no existe al aplicar la operación.',
					);
				}
				const parent = entries[0]!.parent;
				const minIndex = entries[entries.length - 1]!.index;
				for (const entry of entries) parent.splice(entry.index, 1);
				const nodes = contentToBlockNodes(input.content, options).nodes as RawNode[];
				parent.splice(minIndex, 0, ...nodes);
				continue;
			}
			if (op.op === 'insert_before' || op.op === 'insert_after') {
				const input = op.input as Extract<
					RichTextOperation,
					{ op: 'insert_before' | 'insert_after' }
				>;
				const nodes = contentToBlockNodes(input.content, options).nodes as RawNode[];
				const at = op.op === 'insert_before' ? resolved.index : resolved.index + 1;
				resolved.parent.splice(at, 0, ...nodes);
			}
		}
		const finalDoc = normalizeDocShape(working);
		const valid = validateRichTextForField(finalDoc, options);
		if (valid !== true) throw new RichTextConversionError(`Documento inválido: ${valid}.`);
		return { ok: true, doc: finalDoc, operations: prepared };
	} catch (error) {
		if (error instanceof RichTextConversionError) {
			return { ok: false, error: error.message };
		}
		return {
			ok: false,
			error: error instanceof Error ? error.message : 'Operación richText inválida.',
		};
	}
}

function resolveReplacementNodes(
	node: RawNode,
	content: RichTextContent,
	options: PrepareRichTextOptions,
): unknown[] {
	if (isTextblock(node)) {
		const inlineRequested =
			isRecord(content) &&
			(('text' in content && content.inline === true) ||
				('markdown' in content &&
					!/^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|~~~|---)/m.test(content.markdown)));
		if (inlineRequested) {
			const inline = contentToInlineNodes(content);
			const next: Record<string, unknown> = { ...clone(node) };
			if (inline.length > 0) next.content = inline;
			else delete next.content;
			return [next];
		}
	}
	const blocks = contentToBlockNodes(content, options);
	if (blocks.nodes.length === 0) {
		throw new RichTextConversionError('replace_node no tiene contenido de reemplazo.');
	}
	return blocks.nodes;
}

/** Documento resultante de aplicar operaciones (sin la información de diff). */
export function applyRichTextOperationsToDoc(
	baseDoc: RichTextDoc | null | undefined,
	operations: readonly RichTextOperation[],
	options: PrepareRichTextOptions = {},
): { ok: true; doc: RichTextDoc } | { ok: false; error: string } {
	const result = prepareRichTextOperations(baseDoc, operations, options);
	return result.ok ? { ok: true, doc: result.doc } : { ok: false, error: result.error };
}

export function emptyOrDocToNull(doc: RichTextDoc | null | undefined): RichTextDoc | null {
	if (!doc || isEmptyDoc(doc)) return null;
	return doc;
}
