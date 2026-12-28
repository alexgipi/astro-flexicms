import type { Editor } from '@tiptap/core';
import { DOMSerializer, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { RichTextProposal, RichTextProposalOperation } from '../../../../lib/admin-richtext-bridge';

export interface RichTextAiDiffLabels {
	before: string;
	after: string;
	accept: string;
	discard: string;
	close: string;
	cancel: string;
	openInChat: string;
}

export interface RichTextAiLiveOverlay {
	id: number;
	status: 'running' | 'message' | 'error';
	actionLabel: string;
	delta: string;
	message?: string;
	error?: string;
}

export interface RichTextAiLiveCallbacks {
	onCancel: () => void;
	onClose: () => void;
	onOpenInChat: () => void;
}

export interface RichTextAiDiffCallbacks {
	onAccept: (operationId: string) => void;
	onDiscard: (operationId: string) => void;
}

function element<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className?: string,
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function stopButtonFocusLoss(button: HTMLButtonElement): void {
	const swallow = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
	};
	button.addEventListener('mousedown', swallow);
	button.addEventListener('pointerdown', swallow);
}

function actionButton(
	label: string,
	className: string,
	onClick: () => void,
): HTMLButtonElement {
	const button = element('button', className, label);
	button.type = 'button';
	stopButtonFocusLoss(button);
	button.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		onClick();
	});
	return button;
}

function normalizeExtraNodes(value: unknown): Record<string, unknown>[] {
	if (Array.isArray(value)) {
		return value.filter(
			(entry): entry is Record<string, unknown> =>
				typeof entry === 'object' && entry !== null && !Array.isArray(entry),
		);
	}
	if (!value || typeof value !== 'object') return [];
	const record = value as Record<string, unknown>;
	if (record.type === 'doc' && Array.isArray(record.content)) {
		return normalizeExtraNodes(record.content);
	}
	if (typeof record.type === 'string') return [record];
	return [];
}

function nodeSummary(node: ProseMirrorNode): string {
	if (node.type.name === 'flexiBlock') {
		const attrs = node.attrs ?? {};
		const fields = Object.entries(attrs)
			.filter(([key]) => key !== 'id' && key !== 'blockType' && key !== 'blockName')
			.map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
		const head = `Bloque ${String(attrs.blockType ?? '')}`.trim();
		return fields.length > 0 ? `${head}\n${fields.join('\n')}` : head;
	}
	return node.textContent;
}

/**
 * Pinta un valor de operación (nodo, lista de nodos o doc) con el schema real
 * del editor. El resultado es DOM seguro (sin HTML crudo): se serializa desde
 * nodos ProseMirror ya validados por el puente.
 */
export function renderRichTextValue(
	editor: Editor,
	container: HTMLElement,
	value: unknown,
): void {
	const rawNodes = normalizeExtraNodes(value);
	if (rawNodes.length === 0) {
		container.textContent = typeof value === 'string' ? value : '';
		return;
	}
	const serializer = DOMSerializer.fromSchema(editor.schema);
	const fragment = document.createDocumentFragment();
	let rendered = false;
	for (const raw of rawNodes) {
		try {
			const node = editor.schema.nodeFromJSON(raw);
			if (node.type.name === 'flexiBlock') {
				const summary = element('div', 'rte-ai-diff-block', nodeSummary(node));
				fragment.append(summary);
				rendered = true;
				continue;
			}
			const dom = serializer.serializeNode(node) as Node;
			fragment.append(dom);
			rendered = true;
		} catch {
			const fallback = element('pre', 'rte-ai-diff-fallback', JSON.stringify(raw, null, 2));
			fragment.append(fallback);
			rendered = true;
		}
	}
	if (!rendered) {
		container.textContent = typeof value === 'string' ? value : '';
		return;
	}
	// Serializa nodos de texto sueltos dentro de un bloque legible.
	const hasBlockChild = Array.from(fragment.childNodes).some(
		(child) => child.nodeType === Node.ELEMENT_NODE && !['SPAN'].includes((child as Element).tagName),
	);
	if (hasBlockChild) {
		container.append(fragment);
	} else {
		const paragraph = element('p');
		paragraph.append(fragment);
		container.append(paragraph);
	}
}

function appendSide(
	container: HTMLElement,
	editor: Editor,
	kind: 'old' | 'new',
	tag: string,
	value: unknown,
	asAttrs = false,
): void {
	const side = element(
		'div',
		kind === 'old'
			? 'rte-ai-diff-side rte-ai-diff-side--old'
			: 'rte-ai-diff-side rte-ai-diff-side--new',
	);
	side.dataset.diffSide = kind;
	side.append(element('span', 'rte-ai-diff-tag', tag));
	const content = element('div', 'rte-ai-diff-content');
	if (asAttrs) {
		// update_block guarda attrs antes/después.
		const pre = element('pre', 'rte-ai-diff-attrs', JSON.stringify(value, null, 2));
		content.append(pre);
	} else {
		renderRichTextValue(editor, content, value);
	}
	side.append(content);
	container.append(side);
}

/**
 * Construye la tarjeta de diff inline de una operación pendiente. Se inserta
 * como widget de ProseMirror directamente en el documento (sin mutarlo).
 */
export function createProposalDiffCard(
	editor: Editor,
	proposal: RichTextProposal,
	operation: RichTextProposalOperation,
	labels: RichTextAiDiffLabels,
	callbacks: RichTextAiDiffCallbacks,
): HTMLElement {
	const card = element('div', 'rte-ai-diff-card');
	card.contentEditable = 'false';
	card.dataset.aiProposal = proposal.id;
	card.dataset.aiOp = operation.id;
	card.dataset.aiOpType = operation.op;
	card.setAttribute('role', 'group');
	card.setAttribute('aria-label', operation.label);
	card.addEventListener('keydown', (event) => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		callbacks.onDiscard(operation.id);
	});

	const head = element('div', 'rte-ai-diff-head');
	const title = element('span', 'rte-ai-diff-label', operation.label);
	head.append(title);

	const actions = element('div', 'rte-ai-diff-actions');
	actions.append(
		actionButton(labels.accept, 'rte-ai-diff-btn rte-ai-diff-btn--accept', () =>
			callbacks.onAccept(operation.id),
		),
		actionButton(labels.discard, 'rte-ai-diff-btn rte-ai-diff-btn--discard', () =>
			callbacks.onDiscard(operation.id),
		),
	);
	head.append(actions);
	card.append(head);

	const body = element('div', 'rte-ai-diff-body');
	const showBefore =
		operation.before !== undefined &&
		operation.op !== 'insert_before' &&
		operation.op !== 'insert_after';
	const showAfter = operation.after !== undefined && operation.op !== 'delete_node';

	const isAttrs = operation.op === 'update_block';
	if (showBefore) appendSide(body, editor, 'old', labels.before, operation.before, isAttrs);
	if (showAfter) appendSide(body, editor, 'new', labels.after, operation.after, isAttrs);

	if (body.childNodes.length === 0) {
		const empty = element('p', 'rte-ai-diff-empty', '—');
		body.append(empty);
	}
	card.append(body);
	return card;
}

/**
 * Tarjeta inline para el estado de una generación (streaming, mensaje o error).
 * El preview se actualiza directamente en el DOM sin despachar transacciones.
 */
export function createLiveCard(
	editor: Editor,
	live: RichTextAiLiveOverlay,
	labels: RichTextAiDiffLabels,
	callbacks: RichTextAiLiveCallbacks,
): HTMLElement {
	const card = element(
		'div',
		`rte-ai-diff-card rte-ai-live-card rte-ai-live-card--${live.status}`,
	);
	card.contentEditable = 'false';
	card.dataset.aiLive = live.status;
	card.setAttribute('role', live.status === 'error' ? 'alert' : 'status');
	card.setAttribute('aria-live', 'polite');

	const head = element('div', 'rte-ai-diff-head');
	const title = element('div', 'rte-ai-live-title');
	if (live.status === 'running') {
		title.append(element('span', 'rte-ai-spinner'));
		title.append(element('span', 'rte-ai-diff-label', live.actionLabel));
	} else {
		title.append(element('span', 'rte-ai-diff-label', live.actionLabel));
	}
	head.append(title);

	const actions = element('div', 'rte-ai-diff-actions');
	if (live.status === 'running') {
		actions.append(
			actionButton(labels.openInChat, 'rte-ai-diff-btn rte-ai-diff-btn--ghost', () => {
				callbacks.onOpenInChat();
			}),
			actionButton(labels.cancel, 'rte-ai-diff-btn rte-ai-diff-btn--discard', () => {
				callbacks.onCancel();
			}),
		);
	} else {
		actions.append(
			actionButton(labels.close, 'rte-ai-diff-btn rte-ai-diff-btn--discard', () => {
				callbacks.onClose();
			}),
		);
	}
	head.append(actions);
	card.append(head);

	if (live.status === 'running') {
		const preview = element('div', 'rte-ai-diff-side rte-ai-diff-side--new rte-ai-live-preview');
		preview.dataset.diffSide = 'new';
		preview.append(element('span', 'rte-ai-diff-tag', labels.after));
		const content = element('div', 'rte-ai-diff-content rte-ai-live-preview-text');
		content.textContent = live.delta;
		preview.append(content);
		card.append(preview);
	} else if (live.status === 'message') {
		card.append(element('p', 'rte-ai-live-message', live.message ?? ''));
	} else {
		card.append(element('p', 'rte-ai-live-error', live.error ?? ''));
	}
	return card;
}

export function findDecorationRange(
	doc: any,
	ref: string,
): { from: number; to: number; node: any } | null {
	const segments = ref.split('.').map((part) => Number(part));
	if (segments.some((part) => !Number.isInteger(part) || part < 0)) return null;
	let node: any = doc;
	let contentStart = 0;
	let childPos = 0;
	let target: any = null;
	for (const index of segments) {
		let child: any = null;
		let offset = 0;
		node.forEach((candidate: any, candidateOffset: number, candidateIndex: number) => {
			if (candidateIndex === index) {
				child = candidate;
				offset = candidateOffset;
			}
		});
		if (!child) return null;
		childPos = contentStart + offset;
		target = child;
		contentStart = childPos + 1;
		node = child;
	}
	if (!target) return null;
	return { from: childPos, to: childPos + target.nodeSize, node: target };
}

export function serializeDocumentPreview(editor: Editor, doc: unknown): DocumentFragment {
	const fragment = document.createDocumentFragment();
	const host = element('div');
	renderRichTextValue(editor, host, doc);
	while (host.firstChild) fragment.append(host.firstChild);
	return fragment;
}
