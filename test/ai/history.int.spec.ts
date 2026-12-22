import { describe, expect, it } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ensureSchema } from '@flexicms/core/collections';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import type { FlexiCmsConfig, FlexiCmsRequest } from '@flexicms/core/flexi/types';
import {
	AI_CONVERSATIONS_TABLE,
	AI_MESSAGES_TABLE,
	AiHistoryError,
	appendAiHistoryTurn,
	deleteAiConversation,
	deleteAiHistoryForUser,
	getAiConversationHistory,
	listAiConversations,
	loadAiConversationMessages,
	pruneAiHistory,
	sanitizeHistoryParts,
} from '@flexicms/ai/server';
import {
	aiPlugin,
	ADMIN_HISTORY_ENDPOINT,
	AI_HISTORY_CLEANUP_TASK,
} from '@flexicms/plugin-ai';
import { MemoryDatabase } from '../__helpers/memory-db';

const usage = {
	inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function textChunks(text: string) {
	return [
		{ type: 'text-start' as const, id: 'text-1' },
		{ type: 'text-delta' as const, id: 'text-1', delta: text },
		{ type: 'text-end' as const, id: 'text-1' },
		{ type: 'finish' as const, finishReason: { unified: 'stop' as const, raw: undefined }, usage },
	];
}

function streamingModel(text = 'Respuesta del asistente') {
	return new MockLanguageModelV4({
		doStream: async () => ({
			stream: simulateReadableStream({ chunks: textChunks(text) }),
		}),
	});
}

async function createHistoryDb() {
	const db = new MemoryDatabase();
	const cfg = {
		name: 'ai-history-int',
		secret: 'test-secret',
		db,
		collections: [
			{
				slug: 'users',
				auth: true,
				fields: [{ name: 'email', type: 'email' }],
			},
			{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
	// Declara las tablas internas mediante dos colecciones mínimas equivalentes
	// (el plugin las inyecta al activar history).
	const plugin = aiPlugin({
		assistants: {
			admin: {
				model: streamingModel(),
				history: { enabled: true, retentionDays: 30 },
			},
		},
	});
	const config = plugin({ ...cfg, admin: { user: 'users' } } as FlexiCmsConfig);
	await ensureSchema(config);
	return { db, config };
}

describe('historial AI: sanitización y almacén', () => {
	it('sanitiza partes: sin reasoning/metadata, trunca outputs y redacta secretos', () => {
		const huge = 'x'.repeat(9000) + ' sk-supersecretkey123456 Bearer abc.def';
		const parts = sanitizeHistoryParts([
			{ type: 'reasoning', text: 'internal thoughts' },
			{ type: 'step-start' },
			{ type: 'text', text: 'Hola' },
			{
				type: 'tool-content_find',
				toolCallId: 'call-1',
				state: 'output-available',
				input: { collection: 'posts' },
				output: { secret: 'sk-supersecretkey123456', data: huge },
				callProviderMetadata: { provider: 'x' },
			},
			{
				type: 'tool-content_create',
				toolCallId: 'call-2',
				state: 'approval-responded',
				approval: { id: 'a1', approved: true, signature: 'signed-hmac' },
			},
		]);
		expect(parts).toHaveLength(3);
		expect(parts.some((part: any) => part.type === 'reasoning')).toBe(false);
		const toolPart = parts[1] as any;
		expect(toolPart.callProviderMetadata).toBeUndefined();
		const serialized = JSON.stringify(parts);
		expect(serialized).not.toContain('sk-supersecretkey123456');
		expect(serialized).not.toContain('signed-hmac');
		expect(typeof toolPart.output).toBe('string');
		expect(toolPart.output.length).toBeLessThanOrEqual(8000);
		expect(serialized).toContain('[redacted]');
	});

	it('append/list/load/delete respetan propiedad, orden y título', async () => {
		const { db } = await createHistoryDb();
		const userId = 'user-1';
		const first = await appendAiHistoryTurn(db, {
			conversationId: 'conv-1',
			assistant: 'admin',
			surface: 'admin',
			userId,
			context: { collection: 'posts', docId: 'doc-1' },
			messages: [
				{
					id: 'u1',
					role: 'user',
					parts: [{ type: 'text', text: 'Resume este documento por favor' }],
				},
				{
					id: 'a1',
					role: 'assistant',
					parts: [{ type: 'text', text: 'Claro' }],
				},
			],
		});
		expect(first.storedMessages).toBe(2);
		expect(first.conversation.title).toBe('Resume este documento por favor');
		expect(first.conversation.context).toEqual({ collection: 'posts', docId: 'doc-1' });

		const second = await appendAiHistoryTurn(db, {
			conversationId: 'conv-1',
			assistant: 'admin',
			surface: 'admin',
			userId,
			messages: [
				{ role: 'user', parts: [{ type: 'text', text: 'Segunda pregunta' }] },
				{ role: 'assistant', parts: [{ type: 'text', text: 'Segunda respuesta' }] },
			],
		});
		expect(second.conversation.title).toBe('Resume este documento por favor');

		const messages = await loadAiConversationMessages(db, {
			conversationId: 'conv-1',
			userId,
			assistant: 'admin',
		});
		expect(messages.map((message) => message.role)).toEqual([
			'user',
			'assistant',
			'user',
			'assistant',
		]);
		expect(messages[2]).toMatchObject({ id: 'conv-1-m3', role: 'user' });

		const history = await getAiConversationHistory(db, {
			conversationId: 'conv-1',
			userId,
			assistant: 'admin',
		});
		expect(history.conversation.id).toBe('conv-1');
		expect(history.messages).toHaveLength(4);

		const listed = await listAiConversations(db, { userId, assistant: 'admin' });
		expect(listed).toHaveLength(1);
		expect(listed[0].id).toBe('conv-1');
		expect(await listAiConversations(db, { userId: 'other', assistant: 'admin' })).toEqual([]);

		await expect(
			loadAiConversationMessages(db, {
				conversationId: 'conv-1',
				userId: 'other',
				assistant: 'admin',
			}),
		).rejects.toBeInstanceOf(AiHistoryError);
		expect(
			await deleteAiConversation(db, {
				conversationId: 'conv-1',
				userId: 'other',
				assistant: 'admin',
			}),
		).toBe(false);
		expect(
			await deleteAiConversation(db, {
				conversationId: 'conv-1',
				userId,
				assistant: 'admin',
			}),
		).toBe(true);
		expect(await db.list(AI_CONVERSATIONS_TABLE)).toHaveLength(0);
		expect(await db.list(AI_MESSAGES_TABLE)).toHaveLength(0);
	});

	it('no sobrescribe conversaciones de otro usuario', async () => {
		const { db } = await createHistoryDb();
		await appendAiHistoryTurn(db, {
			conversationId: 'conv-1',
			assistant: 'admin',
			surface: 'admin',
			userId: 'owner',
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'hola' }] }],
		});
		await expect(
			appendAiHistoryTurn(db, {
				conversationId: 'conv-1',
				assistant: 'admin',
				surface: 'admin',
				userId: 'intruder',
				messages: [{ role: 'user', parts: [{ type: 'text', text: 'hack' }] }],
			}),
		).rejects.toBeInstanceOf(AiHistoryError);
		expect(await db.list(AI_MESSAGES_TABLE)).toHaveLength(1);
	});

	it('retención elimina conversaciones antiguas por assistant y conserva recientes', async () => {
		const { db } = await createHistoryDb();
		const now = new Date('2026-12-21T00:00:00.000Z');
		await appendAiHistoryTurn(db, {
			conversationId: 'old-admin',
			assistant: 'admin',
			surface: 'admin',
			userId: 'u1',
			now: new Date('2026-01-01T00:00:00.000Z'),
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'viejo' }] }],
		});
		await appendAiHistoryTurn(db, {
			conversationId: 'old-site',
			assistant: 'site',
			surface: 'site',
			userId: 'u1',
			now: new Date('2026-01-01T00:00:00.000Z'),
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'viejo site' }] }],
		});
		const setUpdatedAt = (id: string, date: Date) => {
			const tables = (db as any).tables as Map<string, Map<string, Record<string, unknown>>>;
			const row = tables.get(AI_CONVERSATIONS_TABLE)?.get(id);
			if (row) row.updatedAt = date;
		};
		setUpdatedAt('old-admin', new Date('2026-01-01T00:00:00.000Z'));
		setUpdatedAt('old-site', new Date('2026-01-01T00:00:00.000Z'));
		await appendAiHistoryTurn(db, {
			conversationId: 'recent-admin',
			assistant: 'admin',
			surface: 'admin',
			userId: 'u1',
			now,
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'reciente' }] }],
		});
		const result = await pruneAiHistory(db, {
			now,
			retentionByAssistant: { admin: 30 },
		});
		expect(result).toEqual({ conversationsDeleted: 1, messagesDeleted: 1 });
		const remaining = await db.list(AI_CONVERSATIONS_TABLE);
		expect(remaining.map((row) => row.id).sort()).toEqual(['old-site', 'recent-admin']);
	});

	it('deleteAiHistoryForUser borra solo las del usuario', async () => {
		const { db } = await createHistoryDb();
		for (const [conversationId, userId] of [
			['c1', 'u1'],
			['c2', 'u1'],
			['c3', 'u2'],
		]) {
			await appendAiHistoryTurn(db, {
				conversationId,
				assistant: 'admin',
				surface: 'admin',
				userId,
				messages: [{ role: 'user', parts: [{ type: 'text', text: conversationId }] }],
			});
		}
		expect(await deleteAiHistoryForUser(db, { userId: 'u1' })).toBe(2);
		const remaining = await db.list(AI_CONVERSATIONS_TABLE);
		expect(remaining.map((row) => row.id)).toEqual(['c3']);
		expect(await db.list(AI_MESSAGES_TABLE)).toHaveLength(1);
	});
});

describe('plugin-ai: integración de historial y retención', () => {
	it('declara colecciones internas ocultas/denegadas, endpoints propios y task de retención', async () => {
		const { config, db } = await createHistoryDb();
		const conversations = config.collections.find((collection) => collection.slug === AI_CONVERSATIONS_TABLE);
		const messages = config.collections.find((collection) => collection.slug === AI_MESSAGES_TABLE);
		expect(conversations?.admin?.hidden).toBe(true);
		expect(messages?.admin?.hidden).toBe(true);
		expect(conversations?.access?.read).toBeTypeOf('function');
		expect(await conversations!.access!.read!({} as any)).toBe(false);
		expect(conversations?.indexes).toEqual([{ fields: ['userId', 'updatedAt'] }]);
		expect(messages?.indexes).toEqual([{ fields: ['conversationId', 'seq'], unique: true }]);

		const paths = (config.endpoints ?? []).map((endpoint) => `${endpoint.method} ${endpoint.path}`);
		expect(paths).toContain('post /admin/ai/chat');
		expect(paths).toContain('get /admin/ai/conversations');
		expect(paths).toContain('get /admin/ai/conversations/:id');
		expect(paths).toContain('delete /admin/ai/conversations/:id');
		expect(ADMIN_HISTORY_ENDPOINT).toBe('/api/admin/ai/conversations');

		const task = config.jobs?.tasks?.find((candidate) => candidate.slug === AI_HISTORY_CLEANUP_TASK);
		expect(task).toBeDefined();
		expect(task?.schedule?.[0]?.cron).toBe('0 3 * * *');
		expect(await db.tableExists(AI_CONVERSATIONS_TABLE)).toBe(true);
		expect(await db.tableExists(AI_MESSAGES_TABLE)).toBe(true);
		expect(db.compoundIndexes.get(AI_MESSAGES_TABLE)).toEqual([
			{ fields: ['conversationId', 'seq'], unique: true },
		]);

		// El hook afterDelete del usuario admin borra su historial.
		const users = config.collections.find((collection) => collection.slug === 'users');
		expect(users?.hooks?.afterDelete?.length).toBeGreaterThan(0);
		await appendAiHistoryTurn(db, {
			conversationId: 'conv-user',
			assistant: 'admin',
			surface: 'admin',
			userId: 'user-delete',
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'borrar' }] }],
		});
		for (const hook of users!.hooks!.afterDelete!) {
			await hook({ id: 'user-delete' } as any);
		}
		expect(await db.list(AI_CONVERSATIONS_TABLE)).toHaveLength(0);
	});

	it('chat con historial persiste el turno, reanuda y los endpoints listan/borran', async () => {
		const { db, config } = await createHistoryDb();
		const flexicms = createFlexicms(config);
		const chatEndpoint = config.endpoints!.find(
			(endpoint) => endpoint.path === '/admin/ai/chat' && endpoint.method === 'post',
		)!;
		const user = { id: 'user-1', email: 'admin@example.com' };
		const makeReq = (url: string, options: {
			body?: unknown;
			method?: string;
			headers?: Record<string, string>;
			routeParams?: Record<string, string>;
		} = {}) => {
			const request = new Request(`http://localhost${url}`, {
				method: options.method ?? 'POST',
				headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
				body: options.body === undefined ? undefined : JSON.stringify(options.body),
			});
			return Object.assign(request, {
				flexicms,
				config,
				user,
				routeParams: options.routeParams ?? {},
			}) as unknown as FlexiCmsRequest;
		};
		const conversationId = 'conv-chat-1';
		const first = await chatEndpoint.handler(
			makeReq('/api/admin/ai/chat', {
				body: {
					id: conversationId,
					messages: [
						{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hola asistente' }] },
					],
					context: { collection: 'posts', docId: 'doc-1', locale: 'es' },
				},
			}),
		);
		expect(first.status).toBe(200);
		expect(first.headers.get('x-flexicms-ai-conversation-id')).toBe(conversationId);
		const firstText = await first.text();
		expect(firstText).toContain('Respuesta del asistente');
		// El callback onEnd persiste de forma asíncrona; se espera al microtask.
		await new Promise((resolve) => setTimeout(resolve, 20));

		const stored = await getAiConversationHistory(db, {
			conversationId,
			userId: user.id,
			assistant: 'admin',
		});
		expect(stored.conversation.title).toBe('Hola asistente');
		expect(stored.messages).toHaveLength(2);
		expect(stored.messages[0]).toMatchObject({ role: 'user' });

		// Endpoint list (GET) propio y endpoint get/:id.
		const listEndpoint = config.endpoints!.find(
			(endpoint) => endpoint.path === '/admin/ai/conversations' && endpoint.method === 'get',
		)!;
		const listResponse = await listEndpoint.handler(
			makeReq('/api/admin/ai/conversations', { method: 'GET' }),
		);
		expect(listResponse.status).toBe(200);
		expect(listResponse.headers.get('cache-control')).toBe('no-store');
		const listed = await listResponse.json();
		expect(listed.docs.map((doc: any) => doc.id)).toEqual([conversationId]);

		const getEndpoint = config.endpoints!.find(
			(endpoint) => endpoint.path === '/admin/ai/conversations/:id' && endpoint.method === 'get',
		)!;
		const getResponse = await getEndpoint.handler(
			makeReq(`/api/admin/ai/conversations/${conversationId}`, {
				method: 'GET',
				routeParams: { id: conversationId },
			}),
		);
		expect(getResponse.status).toBe(200);
		const detail = await getResponse.json();
		expect(detail.conversation.id).toBe(conversationId);
		expect(detail.messages).toHaveLength(2);

		// Un usuario ajeno recibe 404 en detalle/borrado y no ve la conversación.
		const otherReq = makeReq(`/api/admin/ai/conversations/${conversationId}`, {
			method: 'GET',
			routeParams: { id: conversationId },
		});
		(otherReq as any).user = { id: 'other-user' };
		expect((await getEndpoint.handler(otherReq)).status).toBe(404);

		// Segunda solicitud con el mismo id: reanuda el historial persistido y
		// añade la nueva pregunta.
		const second = await chatEndpoint.handler(
			makeReq('/api/admin/ai/chat', {
				body: {
					id: conversationId,
					messages: [
						{ id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Segunda pregunta' }] },
					],
				},
			}),
		);
		expect(second.status).toBe(200);
		await second.text();
		await new Promise((resolve) => setTimeout(resolve, 20));
		const afterSecond = await loadAiConversationMessages(db, {
			conversationId,
			userId: user.id,
			assistant: 'admin',
		});
		expect(afterSecond.map((message) => message.role)).toEqual([
			'user',
			'assistant',
			'user',
			'assistant',
		]);

		// Borrado propio.
		const deleteEndpoint = config.endpoints!.find(
			(endpoint) => endpoint.path === '/admin/ai/conversations/:id' && endpoint.method === 'delete',
		)!;
		const deleteResponse = await deleteEndpoint.handler(
			makeReq(`/api/admin/ai/conversations/${conversationId}`, {
				method: 'DELETE',
				routeParams: { id: conversationId },
			}),
		);
		expect(deleteResponse.status).toBe(200);
		expect(await db.list(AI_CONVERSATIONS_TABLE)).toHaveLength(0);
		expect(await db.list(AI_MESSAGES_TABLE)).toHaveLength(0);
	});

	it('el task de retención se ejecuta por jobs-queue con su schedule', async () => {
		const { db, config } = await createHistoryDb();
		const flexicms = createFlexicms(config);
		await appendAiHistoryTurn(db, {
			conversationId: 'old-conv',
			assistant: 'admin',
			surface: 'admin',
			userId: 'u1',
			now: new Date('2020-01-01T00:00:00.000Z'),
			messages: [{ role: 'user', parts: [{ type: 'text', text: 'viejo' }] }],
		});
		const tables = (db as any).tables as Map<string, Map<string, Record<string, unknown>>>;
		const oldRow = tables.get(AI_CONVERSATIONS_TABLE)?.get('old-conv');
		if (oldRow) oldRow.updatedAt = new Date('2020-01-01T00:00:00.000Z');
		const queued = await flexicms.jobs.queue({
			task: AI_HISTORY_CLEANUP_TASK,
			input: {},
		});
		const run = await flexicms.jobs.run({ queue: queued.queue });
		expect(run.results.some((result) => result.status === 'succeeded')).toBe(true);
		expect(await db.list(AI_CONVERSATIONS_TABLE)).toHaveLength(0);
		expect(await db.list(AI_MESSAGES_TABLE)).toHaveLength(0);
	});

	it('historial desactivado (default) no añade colecciones, endpoints ni task', async () => {
		const db = new MemoryDatabase();
		const config = aiPlugin({
			assistants: { admin: { model: streamingModel() } },
		})({
			name: 'no-history',
			db,
			collections: [],
			globals: [],
		} as unknown as FlexiCmsConfig);
		expect(config.collections.some((c) => c.slug === AI_CONVERSATIONS_TABLE)).toBe(false);
		expect(config.jobs).toBeUndefined();
		expect((config.endpoints ?? []).some((e) => e.path.includes('conversations'))).toBe(false);
	});
});
