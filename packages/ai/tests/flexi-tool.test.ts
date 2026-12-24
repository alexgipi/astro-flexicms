import { describe, expect, it } from 'vitest';
import { simulateReadableStream, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import {
	createChatHandler,
	createFlexiAgent,
	defineFlexiTool,
	isFlexiTool,
	resolveFlexiTools,
} from '../src/server/index';

const usage = {
	inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function textResult(text: string) {
	return {
		content: [{ type: 'text' as const, text }],
		finishReason: { unified: 'stop' as const, raw: undefined },
		usage,
		warnings: [],
	};
}

function textChunks(text: string) {
	return [
		{ type: 'text-start' as const, id: 'text-1' },
		{ type: 'text-delta' as const, id: 'text-1', delta: text },
		{ type: 'text-end' as const, id: 'text-1' },
		{ type: 'finish' as const, finishReason: { unified: 'stop' as const, raw: undefined }, usage },
	];
}

function makeFlexicms() {
	const findCalls: any[] = [];
	const flexicms = {
		find: async (args: any) => {
			findCalls.push(args);
			return { docs: [{ id: 'p1', title: 'Hola' }] };
		},
	};
	return { flexicms, findCalls };
}

const postsTool = defineFlexiTool({
	description: 'Busca posts.',
	inputSchema: z.object({ limit: z.number().int().min(1).default(5) }),
	execute: async ({ limit }, ctx) => {
		await ctx.flexicms.find({
			collection: 'posts',
			limit,
			overrideAccess: false,
			user: ctx.user,
			req: ctx.req,
		});
		return { source: ctx.source, toolCallId: ctx.toolCallId, limit };
	},
});

describe('defineFlexiTool', () => {
	it('marca la tool y resuelve inyectando flexicms, req, user, source y abortSignal', async () => {
		const plain = tool({
			description: 'Plain.',
			inputSchema: z.object({}),
			execute: async () => ({ ok: true }),
		});
		expect(isFlexiTool(postsTool)).toBe(true);
		expect(isFlexiTool(plain)).toBe(false);

		const { flexicms, findCalls } = makeFlexicms();
		const req = { url: 'http://localhost/job' } as any;
		const user = { id: 'u1' };
		const resolved = resolveFlexiTools(
			{ posts: postsTool, plain },
			{ flexicms: flexicms as any, req, user, source: 'job' },
		)!;
		expect(resolved.plain).toBe(plain);

		const controller = new AbortController();
		const output = await (resolved.posts.execute as any)(
			{ limit: 3 },
			{
				toolCallId: 'call-9',
				abortSignal: controller.signal,
				messages: [],
				context: undefined,
			},
		);

		expect(output).toEqual({ source: 'job', toolCallId: 'call-9', limit: 3 });
		expect(findCalls[0]).toMatchObject({
			collection: 'posts',
			limit: 3,
			overrideAccess: false,
			user: { id: 'u1' },
			req,
		});
	});

	it('en jobs: createFlexiAgent inyecta el runtime en la ejecución', async () => {
		const { flexicms, findCalls } = makeFlexicms();
		const captured: any[] = [];
		const traced = defineFlexiTool({
			description: 'Busca posts.',
			inputSchema: z.object({ limit: z.number().int().min(1).default(5) }),
			execute: async ({ limit }, ctx) => {
				captured.push({ limit, ctx });
				return { docs: [{ id: 'p1' }] };
			},
		});
		const model = new MockLanguageModelV4({
			doGenerate: [
				{
					content: [
						{
							type: 'tool-call',
							toolCallId: 'call-1',
							toolName: 'posts',
							input: JSON.stringify({ limit: 2 }),
						},
					],
					finishReason: { unified: 'tool-calls', raw: undefined },
					usage,
					warnings: [],
				},
				textResult('Hecho'),
			],
		});
		const req = { url: 'http://localhost/job' } as any;
		const user = { id: 'job-user' };
		const agent = createFlexiAgent({
			model,
			tools: { posts: traced },
			runtime: { flexicms: flexicms as any, req, user, source: 'job' },
		});

		const result = await agent.generate({ prompt: 'Busca posts' });

		expect(result.text).toBe('Hecho');
		expect(captured).toHaveLength(1);
		expect(captured[0].limit).toBe(2);
		expect(captured[0].ctx).toMatchObject({
			source: 'job',
			user: { id: 'job-user' },
			req,
			toolCallId: 'call-1',
		});
		expect(captured[0].ctx.flexicms).toBe(flexicms);
		expect(findCalls).toHaveLength(0);
	});

	it('en el chat del Admin usa flexicms, req y user de la petición', async () => {
		const { flexicms, findCalls } = makeFlexicms();
		const captured: any[] = [];
		const traced = defineFlexiTool({
			description: 'Busca posts.',
			inputSchema: z.object({ limit: z.number().int().min(1).default(5) }),
			execute: async ({ limit }, ctx) => {
				captured.push({ limit, ctx });
				return { docs: [{ id: 'p1' }] };
			},
		});
		const model = new MockLanguageModelV4({
			doStream: [
				{
					stream: simulateReadableStream({
						chunks: [
							{
								type: 'tool-call',
								toolCallId: 'call-1',
								toolName: 'posts',
								input: JSON.stringify({ limit: 2 }),
							},
							{
								type: 'finish',
								finishReason: { unified: 'tool-calls', raw: undefined },
								usage,
							},
						],
					}),
				},
				{ stream: simulateReadableStream({ chunks: textChunks('Listo') }) },
			] as any,
		});
		const handler = createChatHandler({ model, tools: { posts: traced } });
		const request = new Request('http://localhost/api/admin/ai/chat', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Busca' }] }],
			}),
		});
		const user = { id: 'admin-1' };
		Object.assign(request, { flexicms, user });

		const response = await handler(request);

		expect(response.status).toBe(200);
		expect(await response.text()).toContain('Listo');
		expect(captured).toHaveLength(1);
		expect(captured[0].limit).toBe(2);
		expect(captured[0].ctx).toMatchObject({
			source: 'admin-chat',
			user: { id: 'admin-1' },
			req: request,
			toolCallId: 'call-1',
		});
		expect(captured[0].ctx.flexicms).toBe(flexicms);
		expect(findCalls).toHaveLength(0);
	});
});
