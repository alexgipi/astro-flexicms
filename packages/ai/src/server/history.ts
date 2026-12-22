import { randomUUID } from 'node:crypto';
import type { DatabaseAdapter, Where } from '@flexicms/db';
import type { Collection, CollectionField } from '@flexicms/core/flexi/types';
import type { UIMessage } from 'ai';
import { AI_DEFAULTS } from '../types';
import { redactToolErrorText, truncateToolResult } from './tool';

export const AI_CONVERSATIONS_TABLE = 'flexicms_ai_conversations';
export const AI_MESSAGES_TABLE = 'flexicms_ai_messages';

export type AiHistoryAssistant = 'admin' | 'site';

export interface AiConversationDto {
	id: string;
	assistant: AiHistoryAssistant | string;
	surface: AiHistoryAssistant | string;
	userId: string;
	title?: string | null;
	context?: Record<string, unknown> | null;
	createdAt?: string | null;
	updatedAt?: string | null;
	lastMessageAt?: string | null;
}

export interface AiStoredMessage {
	role: 'user' | 'assistant' | 'system';
	parts: unknown[];
}

/** Error de historial con status HTTP seguro (404/403) para endpoints/chat. */
export class AiHistoryError extends Error {
	readonly status: number;
	constructor(message: string, status = 404) {
		super(message);
		this.name = 'AiHistoryError';
		this.status = status;
	}
}

function denyAll(): boolean {
	return false;
}

function conversationFields(): CollectionField[] {
	return [
		{ name: 'id', type: 'text', required: true },
		{ name: 'assistant', type: 'text', required: true },
		{ name: 'surface', type: 'text', required: true },
		{ name: 'userId', type: 'text', required: true },
		{ name: 'title', type: 'text' },
		{ name: 'context', type: 'json' },
		{ name: 'lastMessageAt', type: 'date' },
	];
}

function messageFields(): CollectionField[] {
	return [
		{ name: 'conversationId', type: 'text', required: true },
		{ name: 'seq', type: 'number', required: true },
		{ name: 'role', type: 'text', required: true },
		{ name: 'parts', type: 'json', required: true },
	];
}

/**
 * Colecciones internas del historial (R9.2): ocultas en Admin y con access
 * denegado en REST/Local API; el plugin accede vía adapter interno. Las crea
 * `ensureSchema` al declararse en `config.collections` (índices R9.2).
 */
export function aiHistoryCollections(): Collection[] {
	return [
		{
			slug: AI_CONVERSATIONS_TABLE,
			labels: { singular: 'AI Conversation', plural: 'AI Conversations' },
			fields: conversationFields(),
			indexes: [{ fields: ['userId', 'updatedAt'] }],
			access: { read: denyAll, create: denyAll, update: denyAll, delete: denyAll },
			admin: { hidden: true },
		},
		{
			slug: AI_MESSAGES_TABLE,
			labels: { singular: 'AI Message', plural: 'AI Messages' },
			fields: messageFields(),
			indexes: [{ fields: ['conversationId', 'seq'], unique: true }],
			access: { read: denyAll, create: denyAll, update: denyAll, delete: denyAll },
			admin: { hidden: true },
		},
	];
}

function isoDate(value: unknown): string | null {
	if (value === null || value === undefined) return null;
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
	if (typeof value === 'string' || typeof value === 'number') {
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? null : date.toISOString();
	}
	return null;
}

export function toConversationDto(row: Record<string, unknown>): AiConversationDto {
	return {
		id: String(row.id ?? ''),
		assistant: String(row.assistant ?? ''),
		surface: String(row.surface ?? ''),
		userId: String(row.userId ?? ''),
		title: typeof row.title === 'string' ? row.title : null,
		context:
			row.context && typeof row.context === 'object' && !Array.isArray(row.context)
				? (row.context as Record<string, unknown>)
				: null,
		createdAt: isoDate(row.createdAt),
		updatedAt: isoDate(row.updatedAt),
		lastMessageAt: isoDate(row.lastMessageAt),
	};
}

function redactSecretsInText(text: string): string {
	return text
		.replace(/sk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
		.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]');
}

function redactSecretsInValue(value: unknown, seen = new WeakSet<object>()): unknown {
	if (typeof value === 'string') return redactSecretsInText(value);
	if (Array.isArray(value)) return value.map((item) => redactSecretsInValue(item, seen));
	if (value && typeof value === 'object') {
		if (seen.has(value)) return null;
		seen.add(value);
		const out: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
			if (/^(authorization|apiKey|api_key|secret|password|token)$/i.test(key)) {
				out[key] = '[redacted]';
			} else {
				out[key] = redactSecretsInValue(item, seen);
			}
		}
		return out;
	}
	return value;
}

function sanitizeToolOutput(value: unknown): unknown {
	const truncated = truncateToolResult(value, AI_DEFAULTS.toolResultMaxChars);
	return redactSecretsInValue(truncated);
}

/**
 * Guarda solo partes aptas para historial (R9.3/R6.5): sin reasoning ni
 * metadata de proveedor, con outputs/errores truncados y secretos redactados.
 */
export function sanitizeHistoryParts(parts: unknown): unknown[] {
	if (!Array.isArray(parts)) return [];
	const out: unknown[] = [];
	for (const raw of parts) {
		if (!raw || typeof raw !== 'object') continue;
		const part = raw as Record<string, unknown>;
		const type = part.type;
		if (typeof type !== 'string') continue;
		// No se guarda reasoning interno ni metadata del proveedor.
		if (type === 'reasoning' || type === 'reasoning-file') continue;
		if (type === 'step-start') continue;
		const clean: Record<string, unknown> = { ...part };
		delete clean.callProviderMetadata;
		delete clean.resultProviderMetadata;
		delete clean.providerMetadata;
		if (typeof type === 'string' && (type.startsWith('tool-') || type === 'dynamic-tool')) {
			if ('output' in clean) clean.output = sanitizeToolOutput(clean.output);
			if (typeof clean.errorText === 'string') {
				clean.errorText = redactToolErrorText(clean.errorText);
			}
			if (clean.approval && typeof clean.approval === 'object') {
				const approval = { ...(clean.approval as Record<string, unknown>) };
				delete approval.signature;
				delete approval.descriptor;
				clean.approval = approval;
			}
		} else if (type === 'text' && typeof clean.text === 'string') {
			clean.text = redactSecretsInText(clean.text);
		}
		out.push(clean);
	}
	return out;
}

export function deriveConversationTitle(messages: ReadonlyArray<{ role: string; parts?: unknown }>): string | undefined {
	for (const message of messages) {
		if (message.role !== 'user') continue;
		const text = Array.isArray(message.parts)
			? message.parts
					.filter(
						(part): part is { type: 'text'; text: string } =>
							Boolean(
								part &&
									typeof part === 'object' &&
									(part as { type?: unknown }).type === 'text' &&
									typeof (part as { text?: unknown }).text === 'string',
							),
					)
					.map((part) => part.text)
					.join(' ')
					.trim()
			: '';
		if (text) return text.slice(0, 80);
	}
	return undefined;
}

function toUIMessageFromRow(row: Record<string, unknown>, conversationId: string): UIMessage {
	const seq = typeof row.seq === 'number' ? row.seq : Number(row.seq ?? 0);
	const parts = Array.isArray(row.parts) ? row.parts : [];
	return {
		id: `${conversationId}-m${seq}`,
		role: (row.role === 'assistant' || row.role === 'system' ? row.role : 'user'),
		parts,
	} as UIMessage;
}

function conversationWhere(
	conversationId: string,
	userId: string,
	assistant?: string,
): Where {
	const where: Where = {
		id: { equals: conversationId },
		userId: { equals: userId },
	};
	if (assistant) where.assistant = { equals: assistant };
	return where;
}

/** Propiedad y existencia de una conversación (404 si no es del usuario). */
export async function getOwnedConversation(
	db: DatabaseAdapter,
	args: { conversationId: string; userId: string; assistant?: string },
): Promise<Record<string, unknown>> {
	const row = await db.get(AI_CONVERSATIONS_TABLE, args.conversationId);
	if (
		!row ||
		String(row.userId ?? '') !== args.userId ||
		(args.assistant && String(row.assistant ?? '') !== args.assistant)
	) {
		throw new AiHistoryError('Conversation not found', 404);
	}
	return row;
}

/** Carga los UIMessage persistidos de una conversación propia (reanudar). */
export async function loadAiConversationMessages(
	db: DatabaseAdapter,
	args: { conversationId: string; userId: string; assistant?: string },
): Promise<UIMessage[]> {
	await getOwnedConversation(db, args);
	const rows = await db.list(AI_MESSAGES_TABLE, {
		where: { conversationId: { equals: args.conversationId } },
		sort: [{ field: 'seq', direction: 'asc' }],
	});
	return rows.map((row) => toUIMessageFromRow(row, args.conversationId));
}

/**
 * Variante para el endpoint de chat: una conversación nueva (id aún no
 * persistido) devuelve `undefined`; si existe pero es de otro usuario o
 * assistant, lanza 404.
 */
export async function loadAiConversationMessagesForChat(
	db: DatabaseAdapter,
	args: { conversationId: string; userId: string; assistant?: string },
): Promise<UIMessage[] | undefined> {
	const row = await db.get(AI_CONVERSATIONS_TABLE, args.conversationId);
	if (!row) return undefined;
	if (
		String(row.userId ?? '') !== args.userId ||
		(args.assistant && String(row.assistant ?? '') !== args.assistant)
	) {
		throw new AiHistoryError('Conversation not found', 404);
	}
	const rows = await db.list(AI_MESSAGES_TABLE, {
		where: { conversationId: { equals: args.conversationId } },
		sort: [{ field: 'seq', direction: 'asc' }],
	});
	return rows.map((item) => toUIMessageFromRow(item, args.conversationId));
}

/**
 * Persiste un turno (mensajes nuevos + respuesta) en la conversación; crea la
 * conversación con el `id` solicitado (custom text id) si no existe. Verifica
 * propiedad antes de escribir.
 */
export async function appendAiHistoryTurn(
	db: DatabaseAdapter,
	args: {
		conversationId: string;
		assistant: AiHistoryAssistant | string;
		surface: AiHistoryAssistant | string;
		userId: string;
		context?: Record<string, unknown>;
		messages: ReadonlyArray<{ role: string; parts?: unknown; id?: string }>;
		now?: Date;
	},
): Promise<{ conversation: AiConversationDto; storedMessages: number }> {
	const now = args.now ?? new Date();
	const existing = await db.get(AI_CONVERSATIONS_TABLE, args.conversationId);
	if (existing) {
		if (
			String(existing.userId ?? '') !== args.userId ||
			String(existing.assistant ?? '') !== args.assistant
		) {
			throw new AiHistoryError('Conversation not found', 404);
		}
	} else {
		await db.create(AI_CONVERSATIONS_TABLE, {
			id: args.conversationId,
			assistant: args.assistant,
			surface: args.surface,
			userId: args.userId,
			title: deriveConversationTitle(args.messages) ?? null,
			context: args.context ?? {},
			lastMessageAt: now,
		});
	}

	const prepared = args.messages
		.map((message) => ({
			role: (message.role === 'assistant' || message.role === 'system' ? message.role : 'user') as
				| 'user'
				| 'assistant'
				| 'system',
			parts: sanitizeHistoryParts(message.parts),
		}))
		.filter((message) => message.parts.length > 0);

	const latestRows = await db.list(AI_MESSAGES_TABLE, {
		where: { conversationId: { equals: args.conversationId } },
		sort: [{ field: 'seq', direction: 'desc' }],
		limit: 1,
	});
	let nextSeq = latestRows[0] && typeof latestRows[0].seq === 'number' ? (latestRows[0].seq as number) + 1 : 1;
	for (const message of prepared) {
		await db.create(AI_MESSAGES_TABLE, {
			conversationId: args.conversationId,
			seq: nextSeq,
			role: message.role,
			parts: message.parts,
		});
		nextSeq++;
	}

	const patch: Record<string, unknown> = { lastMessageAt: now };
	if (args.context !== undefined) patch.context = args.context;
	if (existing && !existing.title) {
		const title = deriveConversationTitle(args.messages);
		if (title) patch.title = title;
	}
	if (existing) {
		await db.update(AI_CONVERSATIONS_TABLE, args.conversationId, patch);
	}
	const row = await db.get(AI_CONVERSATIONS_TABLE, args.conversationId);
	const conversation = toConversationDto(
		row ?? {
			...(existing ?? {}),
			...patch,
			id: args.conversationId,
			assistant: args.assistant,
			surface: args.surface,
			userId: args.userId,
			title: existing?.title ?? deriveConversationTitle(args.messages) ?? null,
			context: args.context ?? existing?.context ?? {},
		},
	);
	return { conversation, storedMessages: prepared.length };
}

/** Lista conversaciones propias (opcionalmente por superficie/assistant). */
export async function listAiConversations(
	db: DatabaseAdapter,
	args: { userId: string; assistant?: string; surface?: string; limit?: number },
): Promise<AiConversationDto[]> {
	const where: Where = { userId: { equals: args.userId } };
	if (args.assistant) where.assistant = { equals: args.assistant };
	if (args.surface) where.surface = { equals: args.surface };
	const rows = await db.list(AI_CONVERSATIONS_TABLE, {
		where,
		sort: [
			{ field: 'lastMessageAt', direction: 'desc' },
			{ field: 'updatedAt', direction: 'desc' },
		],
		limit: args.limit ?? 100,
	});
	return rows.map(toConversationDto);
}

/** Obtiene conversación + mensajes propios; lanza 404 si no es del usuario. */
export async function getAiConversationHistory(
	db: DatabaseAdapter,
	args: { conversationId: string; userId: string; assistant?: string; surface?: string },
): Promise<{ conversation: AiConversationDto; messages: UIMessage[] }> {
	const row = await getOwnedConversation(db, args);
	const messages = await loadAiConversationMessages(db, args);
	return { conversation: toConversationDto(row), messages };
}

/** Borra una conversación propia y sus mensajes. */
export async function deleteAiConversation(
	db: DatabaseAdapter,
	args: { conversationId: string; userId: string; assistant?: string },
): Promise<boolean> {
	let row: Record<string, unknown>;
	try {
		row = await getOwnedConversation(db, args);
	} catch {
		return false;
	}
	const messages = await db.list(AI_MESSAGES_TABLE, {
		where: { conversationId: { equals: args.conversationId } },
	});
	for (const message of messages) {
		await db.delete(AI_MESSAGES_TABLE, message.id as string | number);
	}
	await db.delete(AI_CONVERSATIONS_TABLE, row.id as string | number);
	return true;
}

/** Borra todas las conversaciones (y mensajes) de un usuario. */
export async function deleteAiHistoryForUser(
	db: DatabaseAdapter,
	args: { userId: string },
): Promise<number> {
	const rows = await db.list(AI_CONVERSATIONS_TABLE, {
		where: { userId: { equals: args.userId } },
	});
	for (const row of rows) {
		const messages = await db.list(AI_MESSAGES_TABLE, {
			where: { conversationId: { equals: String(row.id) } },
		});
		for (const message of messages) {
			await db.delete(AI_MESSAGES_TABLE, message.id as string | number);
		}
		await db.delete(AI_CONVERSATIONS_TABLE, row.id as string | number);
	}
	return rows.length;
}

/**
 * Retención (R9.6): elimina conversaciones cuya última actividad (`updatedAt`)
 * es anterior a `now - retentionDays` y sus mensajes. Por assistant.
 */
export async function pruneAiHistory(
	db: DatabaseAdapter,
	args: {
		now?: Date;
		retentionByAssistant: Record<string, number>;
	},
): Promise<{ conversationsDeleted: number; messagesDeleted: number }> {
	const now = args.now ?? new Date();
	let conversationsDeleted = 0;
	let messagesDeleted = 0;
	for (const [assistant, days] of Object.entries(args.retentionByAssistant)) {
		if (!Number.isFinite(days) || days <= 0) continue;
		const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
		const rows = await db.list(AI_CONVERSATIONS_TABLE, {
			where: {
				and: [
					{ assistant: { equals: assistant } },
					{ updatedAt: { less_than: cutoff } },
				],
			},
		});
		for (const row of rows) {
			const messages = await db.list(AI_MESSAGES_TABLE, {
				where: { conversationId: { equals: String(row.id) } },
			});
			for (const message of messages) {
				await db.delete(AI_MESSAGES_TABLE, message.id as string | number);
				messagesDeleted++;
			}
			await db.delete(AI_CONVERSATIONS_TABLE, row.id as string | number);
			conversationsDeleted++;
		}
	}
	return { conversationsDeleted, messagesDeleted };
}

/** Genera un id de conversación válido para el custom id text (R9.2). */
export function generateAiConversationId(): string {
	return randomUUID();
}
