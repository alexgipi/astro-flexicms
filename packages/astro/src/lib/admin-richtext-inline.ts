import type { FieldAiActionDescriptor, FieldAiActionResult } from '@flexicms/ai';
import {
	docToPlainText,
	isRichTextDoc,
	markdownToRichTextDoc,
	richTextDocToMarkdown,
	type RichTextOutlineNode,
} from '@flexicms/richtext/server';
import {
	getRichTextFieldBridge,
	type RichTextEditorSelection,
	type RichTextProposal,
} from './admin-richtext-bridge';
import type { RichTextOperation } from './admin-richtext-operations';
import { runFieldAiAction } from './admin-field-ai-client';
import { fieldAiTargetFromBridge } from './admin-field-ai-client';
import { getFieldAiSnapshot } from './admin-field-ai-bridge';
import { getDocFormBridge } from './admin-docform-bridge';

export type RichTextInlineScope = 'selection' | 'node' | 'document';

export interface RichTextInlineConversionArgs {
	actionId: string;
	actionLabel: string;
	mode: RichTextInlineScope;
	result: FieldAiActionResult;
	selection?: RichTextEditorSelection | null;
	nodeRef?: string;
	outline?: RichTextOutlineNode[];
}

export type RichTextInlineConversion =
	| { ok: true; operations: RichTextOperation[]; summary: string }
	| { ok: false; error: string };

const BLOCK_MARKDOWN_PATTERN = /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|~~~|---)/m;

function findOutlineNode(
	nodes: readonly RichTextOutlineNode[] | undefined,
	ref: string,
): RichTextOutlineNode | undefined {
	if (!nodes) return undefined;
	for (const node of nodes) {
		if (node.ref === ref) return node;
		const nested = findOutlineNode(node.children, ref);
		if (nested) return nested;
	}
	return undefined;
}

function valueToMarkdown(value: unknown): string | undefined {
	if (typeof value === 'string') return value;
	if (isRichTextDoc(value)) return richTextDocToMarkdown(value);
	return undefined;
}

function markdownToPlain(markdown: string): string {
	try {
		const doc = markdownToRichTextDoc(markdown, { skipValidation: true });
		return doc ? docToPlainText(doc) : markdown;
	} catch {
		return markdown;
	}
}

/** Convierte un FieldAiActionResult en operaciones richText revisables (R5.4/R5.6). */
export function fieldAiResultToRichTextOperations(
	args: RichTextInlineConversionArgs,
): RichTextInlineConversion {
	const { result, mode, actionLabel } = args;
	const summary = actionLabel;
	if (result.kind === 'message') {
		return { ok: false, error: result.message };
	}
	if (result.kind === 'operations') {
		return {
			ok: true,
			summary,
			operations: result.operations as RichTextOperation[],
		};
	}
	if (result.kind === 'insert_after') {
		const selectionRefs = args.selection?.refs ?? [];
		const ref =
			mode === 'selection' && selectionRefs.length > 0
				? selectionRefs[selectionRefs.length - 1]
				: (args.nodeRef ?? args.selection?.ref);
		if (!ref) {
			return { ok: false, error: 'The action needs a selected node to insert after.' };
		}
		return {
			ok: true,
			summary,
			operations: [
				{ op: 'insert_after', ref, content: { markdown: result.markdown } },
			],
		};
	}
	// replace
	if (result.value !== undefined && result.text === undefined && result.markdown === undefined) {
		const markdown = valueToMarkdown(result.value);
		if (markdown === undefined) {
			return {
				ok: false,
				error: 'The replacement value is not a valid richText document or Markdown.',
			};
		}
		return fieldAiResultToRichTextOperations({
			...args,
			result: { ...result, markdown },
		});
	}
	const markdown = result.markdown;
	const text = result.text;
	if (markdown === undefined && text === undefined) {
		return { ok: false, error: 'The replacement result has no content.' };
	}
	if (mode === 'document') {
		const content = markdown ?? text ?? '';
		return {
			ok: true,
			summary,
			operations: [{ op: 'replace_doc', markdown: content }],
		};
	}
	const selectionRefs = (args.selection?.refs ?? []).filter(
		(ref) => typeof ref === 'string' && ref !== '',
	);
	if (mode === 'selection' && selectionRefs.length > 1) {
		if (markdown !== undefined) {
			return {
				ok: true,
				summary,
				operations: [
					{
						op: 'replace_nodes',
						refs: selectionRefs,
						content: { markdown },
					},
				],
			};
		}
		return {
			ok: true,
			summary,
			operations: [
				{
					op: 'replace_nodes',
					refs: selectionRefs,
					content: { text: text ?? '' },
				},
			],
		};
	}
	const ref =
		mode === 'node'
			? (args.nodeRef ?? args.selection?.ref)
			: (args.selection?.ref ?? args.nodeRef);
	if (!ref) {
		return {
			ok: false,
			error: `The action needs a target ${mode === 'node' ? 'node' : 'selection'}.`,
		};
	}
	const targetNode = findOutlineNode(args.outline, ref);
	const selectionText = args.selection?.text;
	if (
		mode === 'selection' &&
		selectionText &&
		selectionText !== '' &&
		targetNode?.text &&
		targetNode.text !== selectionText &&
		targetNode.text.includes(selectionText)
	) {
		if (markdown !== undefined && BLOCK_MARKDOWN_PATTERN.test(markdown)) {
			return {
				ok: false,
				error:
					'The selected text is only part of a block; use inline content without block Markdown.',
			};
		}
		const plain = text !== undefined ? text : markdownToPlain(markdown ?? '');
		const updated = targetNode.text.replace(selectionText, plain);
		return {
			ok: true,
			summary,
			operations: [
				{
					op: 'replace_node',
					ref,
					content: { text: updated, inline: true },
				},
			],
		};
	}
	const contentMarkdown = markdown ?? text ?? '';
	return {
		ok: true,
		summary,
		operations: [
			{
				op: 'replace_node',
				ref,
				content: { markdown: contentMarkdown },
			},
		],
	};
}

export type ProposeRichTextFromResult =
	| { status: 'proposed'; proposal: RichTextProposal }
	| { status: 'message'; message: string }
	| { status: 'stale'; revision: string }
	| { status: 'error'; error: string };

/** Crea la propuesta en el puente del editor a partir del resultado de field-ai. */
export function proposeRichTextFromActionResult(args: {
	path: string;
	locale?: string;
	actionId: string;
	actionLabel: string;
	mode: RichTextInlineScope;
	result: FieldAiActionResult;
	selection?: RichTextEditorSelection | null;
	nodeRef?: string;
}): ProposeRichTextFromResult {
	if (args.result.kind === 'message') {
		return { status: 'message', message: args.result.message };
	}
	const bridge = getRichTextFieldBridge(args.path, args.locale);
	if (!bridge) {
		return { status: 'error', error: 'No mounted richText editor for this field.' };
	}
	const active = bridge.getActiveProposal();
	if (active && active.status === 'pending') {
		return {
			status: 'error',
			error: 'There is an active proposal for this field; accept or discard it first.',
		};
	}
	const snapshot = bridge.getSnapshot();
	if (!snapshot) {
		return { status: 'error', error: 'The richText editor snapshot is not available.' };
	}
	const conversion = fieldAiResultToRichTextOperations({
		actionId: args.actionId,
		actionLabel: args.actionLabel,
		mode: args.mode,
		result: args.result,
		selection: args.selection ?? snapshot.selection,
		...(args.nodeRef !== undefined ? { nodeRef: args.nodeRef } : {}),
		outline: snapshot.outline,
	});
	if (!conversion.ok) {
		return { status: 'error', error: conversion.error };
	}
	const proposed = bridge.propose({
		summary: conversion.summary,
		baseRevision: snapshot.revision,
		operations: conversion.operations,
	});
	if (!proposed.ok) {
		if (proposed.stale) return { status: 'stale', revision: proposed.revision };
		return { status: 'error', error: proposed.error };
	}
	return { status: 'proposed', proposal: proposed.proposal };
}

export type RunRichTextInlineResult =
	| { status: 'proposed'; proposal: RichTextProposal }
	| { status: 'message'; message: string }
	| { status: 'stale'; revision?: string }
	| { status: 'error'; error: string }
	| { status: 'cancelled' };

/** Ejecuta una acción inline del editor contra `/api/admin/ai/field` y propone. */
export async function runRichTextInlineAction(args: {
	path: string;
	locale?: string;
	action: FieldAiActionDescriptor;
	actionLabel: string;
	mode: RichTextInlineScope;
	selection?: RichTextEditorSelection | null;
	nodeRef?: string;
	input?: Record<string, unknown>;
	signal?: AbortSignal;
	onDelta?: (text: string) => void;
	fetchImpl?: typeof fetch;
	endpoint?: string;
}): Promise<RunRichTextInlineResult> {
	const bridge = getRichTextFieldBridge(args.path, args.locale);
	if (!bridge) {
		return { status: 'error', error: 'No mounted richText editor for this field.' };
	}
	const snapshot = bridge.getSnapshot();
	if (!snapshot) {
		return { status: 'error', error: 'The richText editor snapshot is not available.' };
	}
	const active = bridge.getActiveProposal();
	if (active && active.status === 'pending') {
		return {
			status: 'error',
			error: 'There is an active proposal for this field; accept or discard it first.',
		};
	}
	const selection = args.selection ?? snapshot.selection;
	const nodeRef =
		args.mode === 'document'
			? undefined
			: args.mode === 'node'
				? (args.nodeRef ?? selection?.ref)
				: (selection?.ref ?? args.nodeRef);
	const fieldSnap = getFieldAiSnapshot(args.path, args.locale);
	const docBridge = getDocFormBridge();
	const target = {
		...fieldAiTargetFromBridge(args.locale),
		...(args.locale ? { locale: args.locale } : {}),
	};
	const requestRevision = snapshot.revision;
	try {
		const result = await runFieldAiAction({
			fieldPath: args.path,
			actionId: args.action.id,
			mode: args.mode,
			target,
			snapshot: {
				revision: requestRevision,
				fieldValue: snapshot.doc,
				outline: snapshot.outline,
				markdown: snapshot.markdown,
				...(selection?.text ? { selectionText: selection.text } : {}),
				...(nodeRef ? { nodeRef } : {}),
				...(fieldSnap?.document ? { document: fieldSnap.document } : {}),
				...(fieldSnap?.siblingData ? { siblingData: fieldSnap.siblingData } : {}),
				...(docBridge?.document?.id !== undefined ? { id: docBridge.document.id } : {}),
				...(docBridge?.mode ? { formMode: docBridge.mode } : {}),
			},
			...(args.input ? { input: args.input } : {}),
			...(args.signal ? { signal: args.signal } : {}),
			...(args.onDelta ? { onDelta: args.onDelta } : {}),
			...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
			...(args.endpoint ? { endpoint: args.endpoint } : {}),
		});
		const currentSnapshot = bridge.getSnapshot();
		if (!currentSnapshot || currentSnapshot.revision !== requestRevision) {
			return { status: 'stale' };
		}
		if (result.kind === 'message') {
			return { status: 'message', message: result.message };
		}
		return proposeRichTextFromActionResult({
			path: args.path,
			...(args.locale ? { locale: args.locale } : {}),
			actionId: args.action.id,
			actionLabel: args.actionLabel,
			mode: args.mode,
			result,
			selection,
			...(nodeRef ? { nodeRef } : {}),
		});
	} catch (error) {
		if (error instanceof Error && error.name === 'AbortError') {
			return { status: 'cancelled' };
		}
		return {
			status: 'error',
			error:
				error instanceof Error && error.message
					? error.message
					: 'The field AI action failed.',
		};
	}
}
