import {
	AI_RICHTEXT_LIMITS,
	buildRichTextOutline,
	isEmptyDoc,
	isRichTextDoc,
	richTextDocFingerprint,
	richTextDocToMarkdown,
	type RichTextDoc,
	type RichTextOutlineNode,
} from '@flexicms/richtext/server';
import type { FormBlocksMeta } from '@flexicms/core/admin/form-meta';
import { richTextBlockValidationOptions } from './admin-form-context';
import {
	prepareRichTextOperations,
	type PreparedRichTextOperation,
	type RichTextOperation,
	type RichTextOperationTarget,
} from './admin-richtext-operations';

export interface RichTextEditorSelection {
	from: number;
	to: number;
	empty: boolean;
	text: string;
	ref?: string;
	/** Refs de nivel superior cuando la selección abarca varios nodos hermanos. */
	refs?: string[];
}

export interface RichTextEditorController {
	path: string;
	locale?: string;
	getDoc: () => RichTextDoc | null;
	getBlocks: () => FormBlocksMeta[];
	getSelection?: () => RichTextEditorSelection | null;
	applyDoc: (doc: RichTextDoc | null) => boolean | void;
	mode?: 'create' | 'edit';
	isEditable?: () => boolean;
}

export interface RichTextEditorSnapshot {
	path: string;
	locale?: string;
	revision: string;
	doc: RichTextDoc | null;
	outline: RichTextOutlineNode[];
	markdown: string;
	selection: RichTextEditorSelection | null;
}

export type RichTextProposalStatus =
	| 'pending'
	| 'accepted'
	| 'rejected'
	| 'stale'
	| 'superseded';

export interface RichTextProposalOperation {
	id: string;
	op: RichTextOperation['op'];
	label: string;
	target: RichTextOperationTarget;
	before?: unknown;
	after?: unknown;
	status: 'pending' | 'applied' | 'rejected';
}

export interface RichTextProposal {
	id: string;
	fieldPath: string;
	locale?: string;
	baseRevision: string;
	summary: string;
	status: RichTextProposalStatus;
	operations: RichTextProposalOperation[];
	createdAt: number;
	message?: string;
}

export interface RichTextProposeInput {
	fieldPath: string;
	locale?: string;
	summary: string;
	baseRevision?: string;
	operations: RichTextOperation[];
}

export type ProposeRichTextResult =
	| { ok: true; proposal: RichTextProposal }
	| { ok: false; stale: true; revision: string }
	| { ok: false; stale?: false; error: string };

export interface RichTextProposalResult {
	status: RichTextProposalStatus | 'error';
	appliedOperations: number;
	summary: string;
	revision?: string;
	message?: string;
}

export interface ApplyRichTextProposalOptions {
	/** Subconjunto de operaciones a aplicar; omitido = todas las pendientes. */
	operationIds?: string[];
}

export interface RichTextProposalSubscriptionEvent {
	fieldPath: string;
	locale?: string;
	proposal: RichTextProposal | null;
}

type Listener = (event: RichTextProposalSubscriptionEvent) => void;

interface InternalProposal {
	proposal: RichTextProposal;
	prepared: PreparedRichTextOperation[];
	inputs: RichTextOperation[];
	controllerKey: string;
	summary: string;
	/** Evita que el onUpdate del propio applyDoc marque la propuesta stale. */
	applying?: boolean;
}

const controllers = new Map<string, RichTextEditorController>();
const activeProposals = new Map<string, InternalProposal>();
const proposalsById = new Map<string, InternalProposal>();
const listeners = new Set<Listener>();
const waiters = new Map<
	string,
	{ resolve: (result: RichTextProposalResult) => void }
>();
let proposalCounter = 0;

function normalizeLocale(locale: string | undefined): string | undefined {
	return typeof locale === 'string' && locale.trim() !== '' ? locale.trim() : undefined;
}

export function richTextFieldKey(path: string, locale?: string): string {
	return `${path}\u0000${normalizeLocale(locale) ?? ''}`;
}

function controllerKey(path: string, locale?: string): string {
	return richTextFieldKey(path, locale);
}

/** Revisión canónica del documento: vacío/null comparten huella. */
export function richTextRevision(doc: RichTextDoc | null | undefined): string {
	if (!isRichTextDoc(doc) || isEmptyDoc(doc)) {
		return richTextDocFingerprint(null);
	}
	return richTextDocFingerprint(doc);
}

export function registerRichTextEditor(controller: RichTextEditorController): () => void {
	const key = controllerKey(controller.path, controller.locale);
	controllers.set(key, controller);
	notifyFor(controller.path, controller.locale, activeProposals.get(key)?.proposal ?? null);
	return () => {
		if (controllers.get(key) === controller) {
			controllers.delete(key);
			const active = activeProposals.get(key);
			if (active && active.proposal.status === 'pending') {
				markFinal(active, 'stale', 'The richText editor is no longer mounted.');
			}
		}
	};
}

export function getRichTextEditor(
	path: string,
	locale?: string,
): RichTextEditorController | null {
	const key = controllerKey(path, locale);
	const exact = controllers.get(key);
	if (exact) return exact;
	if (normalizeLocale(locale) === undefined) {
		for (const controller of controllers.values()) {
			if (controller.path === path && controller.locale === undefined) return controller;
		}
		for (const controller of controllers.values()) {
			if (controller.path === path) return controller;
		}
	}
	return null;
}

/** ¿Hay un editor richText montado para este path/locale? */
export function hasMountedRichTextEditor(path: string, locale?: string): boolean {
	const normalized = normalizeLocale(locale);
	if (normalized !== undefined) {
		// Un campo no localizado registra el editor sin locale; sigue "montado"
		// aunque el formulario tenga un locale activo.
		return (
			controllers.has(controllerKey(path, normalized)) ||
			controllers.has(controllerKey(path, undefined))
		);
	}
	for (const controller of controllers.values()) {
		if (controller.path === path) return true;
	}
	return false;
}

export function getMountedRichTextPaths(): Array<{ path: string; locale?: string }> {
	return [...controllers.values()].map((controller) => ({
		path: controller.path,
		...(controller.locale !== undefined ? { locale: controller.locale } : {}),
	}));
}

export function getRichTextSnapshot(
	path: string,
	locale?: string,
): RichTextEditorSnapshot | null {
	const controller = getRichTextEditor(path, locale);
	if (!controller) return null;
	const doc = controller.getDoc();
	const outline = buildRichTextOutline(doc);
	return {
		path: controller.path,
		...(controller.locale !== undefined ? { locale: controller.locale } : {}),
		revision: richTextRevision(doc),
		doc,
		outline,
		markdown: richTextDocToMarkdown(doc),
		selection: controller.getSelection?.() ?? null,
	};
}

export function subscribeRichTextBridge(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function notifyFor(fieldPath: string, locale: string | undefined, proposal: RichTextProposal | null): void {
	const event: RichTextProposalSubscriptionEvent = {
		fieldPath,
		...(locale !== undefined ? { locale } : {}),
		proposal: proposal ? publicProposal(proposal) : null,
	};
	for (const listener of listeners) {
		try {
			listener(event);
		} catch {
			// un listener de UI no debe romper el puente
		}
	}
}

function publicProposal(proposal: RichTextProposal): RichTextProposal {
	return {
		...proposal,
		operations: proposal.operations.map((operation) => ({ ...operation })),
	};
}

function proposalResult(internal: InternalProposal): RichTextProposalResult {
	const proposal = internal.proposal;
	const applied = proposal.operations.filter((operation) => operation.status === 'applied').length;
	const controller = controllers.get(internal.controllerKey);
	return {
		status: proposal.status,
		appliedOperations: applied,
		summary: proposal.summary,
		...(controller ? { revision: richTextRevision(controller.getDoc()) } : {}),
		...(proposal.message ? { message: proposal.message } : {}),
	};
}

function resolveWaiter(internal: InternalProposal, result: RichTextProposalResult): void {
	const waiter = waiters.get(internal.proposal.id);
	if (!waiter) return;
	waiters.delete(internal.proposal.id);
	waiter.resolve(result);
}

function markFinal(
	internal: InternalProposal,
	status: RichTextProposalStatus,
	message?: string,
): RichTextProposalResult {
	if (internal.proposal.status !== 'pending') return proposalResult(internal);
	internal.proposal.status = status;
	if (message) internal.proposal.message = message;
	if (status !== 'accepted') {
		for (const operation of internal.proposal.operations) {
			if (operation.status === 'pending') operation.status = 'rejected';
		}
	}
	const key = richTextFieldKey(internal.proposal.fieldPath, internal.proposal.locale);
	if (activeProposals.get(key) === internal) activeProposals.delete(key);
	const result = proposalResult(internal);
	resolveWaiter(internal, result);
	notifyFor(internal.proposal.fieldPath, internal.proposal.locale, null);
	return result;
}

function validationOptionsFor(controller: RichTextEditorController) {
	return richTextBlockValidationOptions(
		{ blocks: controller.getBlocks?.() ?? [] } as { blocks: FormBlocksMeta[] },
		controller.mode ?? 'edit',
	);
}

interface RichTextRefEffect {
	parent: number[];
	start: number;
	end: number;
	shift: number;
	includeStart: boolean;
}

function refPathSegments(ref: string): number[] {
	return ref.split('.').map((segment) => Number(segment));
}

function preparedRefEffect(op: PreparedRichTextOperation): RichTextRefEffect | null {
	if (op.op === 'update_block' || op.op === 'replace_doc') return null;
	const refs = op.target.refs ?? (op.target.ref ? [op.target.ref] : []);
	if (refs.length === 0) return null;
	const paths = refs.map(refPathSegments);
	const parent = paths[0]!.slice(0, -1);
	const indices = paths.map((path) => path[path.length - 1]!);
	const start = Math.min(...indices);
	const end = Math.max(...indices);
	let inserted = 0;
	if (op.op === 'replace_node' || op.op === 'replace_nodes') {
		inserted = Array.isArray(op.after) ? op.after.length : 1;
	} else if (op.op === 'insert_before' || op.op === 'insert_after') {
		inserted = Array.isArray(op.after) ? op.after.length : 0;
	}
	if (op.op === 'insert_before' || op.op === 'insert_after') {
		return {
			parent,
			start,
			end,
			shift: inserted,
			includeStart: op.op === 'insert_before',
		};
	}
	return {
		parent,
		start,
		end,
		shift: inserted - (end - start + 1),
		includeStart: false,
	};
}

function remapRefWithEffects(ref: string, effects: readonly RichTextRefEffect[]): string {
	const segments = refPathSegments(ref);
	const mapped: number[] = [];
	for (let depth = 0; depth < segments.length; depth += 1) {
		const parent = segments.slice(0, depth);
		let index = segments[depth]!;
		for (const effect of effects) {
			if (
				effect.parent.length !== parent.length ||
				effect.parent.some((segment, i) => segment !== parent[i])
			) {
				continue;
			}
			if (effect.includeStart) {
				if (index >= effect.start) index += effect.shift;
			} else if (index > effect.end) {
				index += effect.shift;
			}
		}
		mapped.push(index);
	}
	return mapped.join('.');
}

function remapOperationInputs(
	inputs: readonly RichTextOperation[],
	selected: readonly PreparedRichTextOperation[],
): RichTextOperation[] {
	const effects = selected
		.map(preparedRefEffect)
		.filter((effect): effect is RichTextRefEffect => effect !== null);
	if (effects.length === 0) return inputs.map((input) => ({ ...input }));
	return inputs.map((input) => {
		if ('refs' in input && Array.isArray(input.refs)) {
			return {
				...input,
				refs: input.refs.map((ref) => remapRefWithEffects(ref, effects)),
			} as RichTextOperation;
		}
		if ('ref' in input && typeof input.ref === 'string') {
			return {
				...input,
				ref: remapRefWithEffects(input.ref, effects),
			} as RichTextOperation;
		}
		return { ...input };
	});
}

function proposalErrorResult(
	internal: InternalProposal,
	message: string,
	revision?: string,
): RichTextProposalResult {
	return {
		status: 'error',
		appliedOperations: internal.proposal.operations.filter(
			(operation) => operation.status === 'applied',
		).length,
		summary: internal.proposal.summary,
		...(revision !== undefined ? { revision } : {}),
		message,
	};
}

function finalizeResolvedProposal(
	internal: InternalProposal,
	reason?: string,
): RichTextProposalResult {
	const proposal = internal.proposal;
	if (proposal.status !== 'pending') return proposalResult(internal);
	if (proposal.operations.some((operation) => operation.status === 'pending')) {
		notifyFor(proposal.fieldPath, proposal.locale, proposal);
		return proposalResult(internal);
	}
	const total = proposal.operations.length;
	const applied = proposal.operations.filter((operation) => operation.status === 'applied').length;
	proposal.status = applied > 0 ? 'accepted' : 'rejected';
	if (applied > 0 && applied < total) {
		proposal.message = `${applied} of ${total} operations applied.`;
	} else if (applied === 0 && reason) {
		proposal.message = reason;
	}
	const key = richTextFieldKey(proposal.fieldPath, proposal.locale);
	if (activeProposals.get(key) === internal) activeProposals.delete(key);
	const result = proposalResult(internal);
	resolveWaiter(internal, result);
	notifyFor(proposal.fieldPath, proposal.locale, null);
	return result;
}

export function proposeRichText(input: RichTextProposeInput): ProposeRichTextResult {
	if (!input || typeof input !== 'object') {
		return { ok: false, error: 'Invalid richText proposal payload.' };
	}
	const fieldPath = typeof input.fieldPath === 'string' ? input.fieldPath.trim() : '';
	if (!fieldPath) return { ok: false, error: 'fieldPath is required.' };
	const locale = normalizeLocale(input.locale);
	const controller = getRichTextEditor(fieldPath, locale);
	if (!controller) {
		return { ok: false, error: `No mounted richText editor for field "${fieldPath}".` };
	}
	const summary =
		typeof input.summary === 'string' && input.summary.trim() !== ''
			? input.summary.trim().slice(0, AI_RICHTEXT_LIMITS.maxProposalSummaryChars)
			: 'RichText change';
	const currentDoc = controller.getDoc();
	const currentRevision = richTextRevision(currentDoc);
	const requestedRevision =
		typeof input.baseRevision === 'string' && input.baseRevision.trim() !== ''
			? input.baseRevision.trim()
			: undefined;
	if (requestedRevision && requestedRevision !== currentRevision) {
		return { ok: false, stale: true, revision: currentRevision };
	}
	const preparedResult = prepareRichTextOperations(
		currentDoc,
		input.operations,
		validationOptionsFor(controller),
	);
	if (!preparedResult.ok) {
		return { ok: false, error: preparedResult.error };
	}
	const key = richTextFieldKey(controller.path, controller.locale);
	const previous = activeProposals.get(key);
	if (previous && previous.proposal.status === 'pending') {
		markFinal(previous, 'superseded', 'Superseded by a newer proposal.');
	}
	proposalCounter += 1;
	const proposal: RichTextProposal = {
		id: `rtp-${proposalCounter}`,
		fieldPath: controller.path,
		...(controller.locale !== undefined ? { locale: controller.locale } : {}),
		baseRevision: currentRevision,
		summary,
		status: 'pending',
		createdAt: Date.now(),
		operations: preparedResult.operations.map((operation) => ({
			id: operation.id,
			op: operation.op,
			label: operation.label,
			target: { ...operation.target },
			...(operation.before !== undefined ? { before: operation.before } : {}),
			...(operation.after !== undefined ? { after: operation.after } : {}),
			status: 'pending',
		})),
	};
	const internal: InternalProposal = {
		proposal,
		prepared: preparedResult.operations,
		inputs: input.operations,
		controllerKey: key,
		summary,
	};
	activeProposals.set(key, internal);
	proposalsById.set(proposal.id, internal);
	notifyFor(proposal.fieldPath, proposal.locale, proposal);
	return { ok: true, proposal: publicProposal(proposal) };
}

export function getActiveRichTextProposal(
	path: string,
	locale?: string,
): RichTextProposal | null {
	const internal = activeProposals.get(richTextFieldKey(path, locale));
	return internal ? publicProposal(internal.proposal) : null;
}

export function getRichTextProposal(id: string): RichTextProposal | null {
	const internal = proposalsById.get(id);
	return internal ? publicProposal(internal.proposal) : null;
}

export function waitForRichTextDecision(
	id: string,
	signal?: AbortSignal,
): Promise<RichTextProposalResult> {
	const internal = proposalsById.get(id);
	if (!internal) {
		return Promise.resolve({
			status: 'error',
			appliedOperations: 0,
			summary: '',
			message: `Unknown proposal "${id}".`,
		});
	}
	if (internal.proposal.status !== 'pending') {
		return Promise.resolve(proposalResult(internal));
	}
	return new Promise((resolve) => {
		let settled = false;
		const finish = (result: RichTextProposalResult) => {
			if (settled) return;
			settled = true;
			signal?.removeEventListener('abort', onAbort);
			resolve(result);
		};
		waiters.set(id, { resolve: finish });
		const onAbort = () => {
			if (internal.proposal.status === 'pending') {
				markFinal(internal, 'rejected', 'Cancelled.');
			}
			const result = proposalResult(internal);
			waiters.delete(id);
			finish(result);
		};
		if (signal?.aborted) {
			onAbort();
			return;
		}
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

export function acceptRichTextProposal(
	id: string,
	options: ApplyRichTextProposalOptions = {},
): RichTextProposalResult {
	const internal = proposalsById.get(id);
	if (!internal) {
		return {
			status: 'error',
			appliedOperations: 0,
			summary: '',
			message: `Unknown proposal "${id}".`,
		};
	}
	const proposal = internal.proposal;
	if (proposal.status !== 'pending') return proposalResult(internal);
	const controller = controllers.get(internal.controllerKey);
	if (!controller) {
		return markFinal(internal, 'stale', 'The richText editor is no longer mounted.');
	}
	const currentDoc = controller.getDoc();
	const currentRevision = richTextRevision(currentDoc);
	if (currentRevision !== proposal.baseRevision) {
		return markFinal(internal, 'stale', 'The content changed; request a new proposal.');
	}
	const pendingOps = proposal.operations.filter((operation) => operation.status === 'pending');
	if (pendingOps.length === 0) {
		return markFinal(internal, 'rejected', 'No pending operations.');
	}
	let selectedIds: Set<string>;
	if (Array.isArray(options.operationIds)) {
		const requested = options.operationIds.filter((opId) => typeof opId === 'string');
		if (requested.length === 0) {
			return proposalErrorResult(internal, 'No operations selected.', currentRevision);
		}
		const known = new Set(pendingOps.map((operation) => operation.id));
		if (requested.some((opId) => !known.has(opId))) {
			return proposalErrorResult(internal, 'Unknown operation id.', currentRevision);
		}
		selectedIds = new Set(requested);
	} else {
		selectedIds = new Set(pendingOps.map((operation) => operation.id));
	}

	const entries = internal.prepared.map((prepared, index) => ({
		prepared,
		input: internal.inputs[index]!,
	}));
	const selectedEntries = entries.filter(({ prepared }) => selectedIds.has(prepared.id));
	const remainingEntries = entries.filter(({ prepared }) => !selectedIds.has(prepared.id));
	if (selectedEntries.length === 0) {
		return markFinal(internal, 'rejected', 'No operations applied.');
	}

	const preparedSelected = prepareRichTextOperations(
		currentDoc,
		selectedEntries.map(({ input }) => input),
		validationOptionsFor(controller),
	);
	if (!preparedSelected.ok) {
		return proposalErrorResult(internal, preparedSelected.error, currentRevision);
	}

	let preparedRemaining: PreparedRichTextOperation[] = [];
	let remappedInputs: RichTextOperation[] = [];
	if (remainingEntries.length > 0) {
		remappedInputs = remapOperationInputs(
			remainingEntries.map(({ input }) => input),
			preparedSelected.operations,
		);
		const remainingResult = prepareRichTextOperations(
			preparedSelected.doc,
			remappedInputs,
			validationOptionsFor(controller),
		);
		if (!remainingResult.ok) {
			return proposalErrorResult(internal, remainingResult.error, currentRevision);
		}
		preparedRemaining = remainingResult.operations.map((prepared, index) => ({
			...prepared,
			id: remainingEntries[index]!.prepared.id,
		}));
	}

	internal.applying = true;
	let applied = false;
	try {
		applied = controller.applyDoc(preparedSelected.doc) !== false;
	} finally {
		internal.applying = false;
	}
	if (!applied) {
		return markFinal(internal, 'rejected', 'The editor rejected the transaction.');
	}

	const newRevision = richTextRevision(controller.getDoc() ?? preparedSelected.doc);
	const remainingById = new Map<string, PreparedRichTextOperation>();
	remainingEntries.forEach((entry, index) => {
		const next = preparedRemaining[index];
		if (next) remainingById.set(entry.prepared.id, next);
	});
	proposal.operations = proposal.operations.map((operation) => {
		if (operation.status !== 'pending') return operation;
		if (selectedIds.has(operation.id)) {
			return { ...operation, status: 'applied' as const };
		}
		const next = remainingById.get(operation.id);
		if (!next) return operation;
		return {
			...operation,
			label: next.label,
			target: { ...next.target },
			...(next.before !== undefined ? { before: next.before } : {}),
			...(next.after !== undefined ? { after: next.after } : {}),
			status: 'pending' as const,
		};
	});
	internal.prepared = preparedRemaining;
	internal.inputs = remappedInputs;
	proposal.baseRevision = newRevision;

	if (preparedRemaining.length === 0) {
		return finalizeResolvedProposal(internal);
	}
	notifyFor(proposal.fieldPath, proposal.locale, proposal);
	return proposalResult(internal);
}

export function discardRichTextProposal(
	id: string,
	reason = 'Discarded by the user.',
	options: ApplyRichTextProposalOptions = {},
): RichTextProposalResult {
	const internal = proposalsById.get(id);
	if (!internal) {
		return {
			status: 'error',
			appliedOperations: 0,
			summary: '',
			message: `Unknown proposal "${id}".`,
		};
	}
	const proposal = internal.proposal;
	if (proposal.status !== 'pending') return proposalResult(internal);
	const pendingOps = proposal.operations.filter((operation) => operation.status === 'pending');
	let selectedIds: Set<string>;
	if (Array.isArray(options.operationIds)) {
		const requested = options.operationIds.filter((opId) => typeof opId === 'string');
		if (requested.length === 0) {
			return proposalErrorResult(internal, 'No operations selected.');
		}
		const known = new Set(pendingOps.map((operation) => operation.id));
		if (requested.some((opId) => !known.has(opId))) {
			return proposalErrorResult(internal, 'Unknown operation id.');
		}
		selectedIds = new Set(requested);
	} else {
		selectedIds = new Set(pendingOps.map((operation) => operation.id));
	}
	proposal.operations = proposal.operations.map((operation) =>
		operation.status === 'pending' && selectedIds.has(operation.id)
			? { ...operation, status: 'rejected' as const }
			: operation,
	);
	return finalizeResolvedProposal(internal, reason);
}

/** Notifica una edición del editor (usuario o transacción) y marca propuestas stale. */
export function notifyRichTextEditorChanged(path: string, locale?: string): void {
	const key = richTextFieldKey(path, locale);
	const internal = activeProposals.get(key);
	if (!internal || internal.proposal.status !== 'pending' || internal.applying) return;
	const controller = controllers.get(key);
	if (!controller) return;
	const revision = richTextRevision(controller.getDoc());
	if (revision !== internal.proposal.baseRevision) {
		markFinal(internal, 'stale', 'The content changed; request a new proposal.');
	}
}

export function setRichTextSelection(
	path: string,
	locale: string | undefined,
	selection: RichTextEditorSelection | null,
): void {
	const controller = getRichTextEditor(path, locale);
	if (!controller) return;
	(controller as RichTextEditorController & { selection?: RichTextEditorSelection | null }).selection =
		selection;
}

export function getRichTextSelection(
	path: string,
	locale?: string,
): RichTextEditorSelection | null {
	const controller = getRichTextEditor(path, locale);
	const stored = controller
		? (controller as RichTextEditorController & { selection?: RichTextEditorSelection | null })
				.selection
		: null;
	return stored ?? controller?.getSelection?.() ?? null;
}

/** Contexto acotado de selección richText para el chat (R3.6). */
export function getRichTextChatContext():
	| {
			fieldPath: string;
			locale?: string;
			ref?: string;
			selectionText?: string;
			revision: string;
			fieldType: 'richText';
	  }
	| undefined {
	let fallback: ReturnType<typeof buildChatContextForController> | undefined;
	for (const controller of controllers.values()) {
		const context = buildChatContextForController(controller);
		if (!context) continue;
		if (context.selectionText || context.ref) return context;
		fallback ??= context;
	}
	return fallback;
}

function buildChatContextForController(controller: RichTextEditorController) {
	const selection = getRichTextSelection(controller.path, controller.locale);
	if (!selection || selection.empty) {
		// Aún sin selección, el campo montado (y su nodo activo) puede ser el objetivo.
		return {
			fieldPath: controller.path,
			fieldType: 'richText' as const,
			...(controller.locale !== undefined ? { locale: controller.locale } : {}),
			...(selection?.ref ? { ref: selection.ref } : {}),
			revision: richTextRevision(controller.getDoc()),
		};
	}
	const text = selection.text.slice(0, AI_RICHTEXT_LIMITS.maxSelectionChars);
	return {
		fieldPath: controller.path,
		fieldType: 'richText' as const,
		...(controller.locale !== undefined ? { locale: controller.locale } : {}),
		...(selection.ref ? { ref: selection.ref } : {}),
		...(text ? { selectionText: text } : {}),
		revision: richTextRevision(controller.getDoc()),
	};
}

export interface RichTextFieldBridge {
	path: string;
	locale?: string;
	getSnapshot(): RichTextEditorSnapshot | null;
	getSchema(): {
		nodes: readonly string[];
		marks: readonly string[];
		blocks: Array<{ slug: string; fields?: Array<{ name: string; required?: boolean }> }>;
	};
	getSelection(): RichTextEditorSelection | null;
	subscribe(listener: Listener): () => void;
	propose(input: Omit<RichTextProposeInput, 'fieldPath'>): ProposeRichTextResult;
	applyProposal(id: string, options?: ApplyRichTextProposalOptions): RichTextProposalResult;
	discardProposal(id: string): RichTextProposalResult;
	getActiveProposal(): RichTextProposal | null;
	waitForDecision(id: string, signal?: AbortSignal): Promise<RichTextProposalResult>;
}

/** API ligada a un editor concreto (path+locale) con la forma del puente R2.2. */
export function getRichTextFieldBridge(
	path: string,
	locale?: string,
): RichTextFieldBridge | null {
	const controller = getRichTextEditor(path, locale);
	if (!controller) return null;
	const resolvedLocale = controller.locale;
	const normalizedNodes = ['doc', 'paragraph', 'text', 'flexiBlock', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'codeBlock', 'horizontalRule', 'hardBreak'];
	const marks = ['bold', 'italic', 'strike', 'code', 'link', 'underline'];
	return {
		path: controller.path,
		...(resolvedLocale !== undefined ? { locale: resolvedLocale } : {}),
		getSnapshot: () => getRichTextSnapshot(controller.path, resolvedLocale),
		getSchema: () => {
			const options = validationOptionsFor(controller);
			return {
				nodes: normalizedNodes,
				marks,
				blocks: (options.blocks ?? []).map((block) => ({
					slug: block.slug,
					...(block.fields ? { fields: block.fields.map((field) => ({ ...field })) } : {}),
				})),
			};
		},
		getSelection: () => getRichTextSelection(controller.path, resolvedLocale),
		subscribe: subscribeRichTextBridge,
		propose: (input) =>
			proposeRichText({
				...input,
				fieldPath: controller.path,
				...(resolvedLocale !== undefined ? { locale: resolvedLocale } : {}),
			}),
		applyProposal: acceptRichTextProposal,
		discardProposal: discardRichTextProposal,
		getActiveProposal: () => getActiveRichTextProposal(controller.path, resolvedLocale),
		waitForDecision: waitForRichTextDecision,
	};
}
