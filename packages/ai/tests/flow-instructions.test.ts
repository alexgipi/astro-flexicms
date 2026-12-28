import { describe, expect, it } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
	CONTENT_FLOW_INSTRUCTIONS,
	buildContentFlowInstructions,
	createChatHandler,
	createContentTools,
	createFlexiAgent,
} from '../src/server/index';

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

function model() {
	return new MockLanguageModelV4({
		doStream: async () => ({
			stream: simulateReadableStream({ chunks: textChunks('Ok') }),
		}),
	});
}

function contentConfig(): FlexiCmsConfig {
	return {
		collections: [
			{
				slug: 'posts',
				fields: [{ name: 'title', type: 'text', required: true }],
			},
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

function request() {
	return new Request('http://localhost/api/admin/ai/chat', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
		}),
	});
}

function promptOf(m: MockLanguageModelV4): string {
	return JSON.stringify(m.doStreamCalls[0]?.prompt);
}

describe('contentTools.flowInstructions (agent-flows R5)', () => {
	it('el manifiesto compartido contiene los principios (a)–(f)', () => {
		const text = buildContentFlowInstructions();
		expect(text).toBe(CONTENT_FLOW_INSTRUCTIONS);
		expect(text).toContain('content_validate');
		expect(text).toContain('content_find');
		expect(text).toContain('related/joined collection');
		expect(text).toContain('admin.tree');
		expect(text).toContain('ancestor');
		expect(text).toContain('draft: true');
		expect(text).toContain("status: 'published'");
		expect(text).toContain('join');
		expect(text).toContain('"on"');
		expect(text).toContain('content_findTrash');
		expect(text).toContain('content_emptyTrash');
	});

	it('se compone aditivamente con las instructions del proyecto en el chat con contentTools', async () => {
		const m = model();
		const handler = createChatHandler({
			model: m,
			instructions: 'Project base instructions.',
			tools: createContentTools({ config: contentConfig() }),
		});
		const response = await handler(request());
		expect(response.status).toBe(200);
		await response.text();
		const prompt = promptOf(m);
		expect(prompt).toContain('Project base instructions.');
		expect(prompt).toContain('guided content workflow rules');
		expect(prompt).toContain('full chain of ancestor');
		expect(prompt).toContain('content_validate');
		expect(prompt).toContain('content_find');
		expect(prompt).toContain('draft: true');
	});

	it('contentTools.flowInstructions: false (o option false) omite las instructions de flujo', async () => {
		const m = model();
		const handler = createChatHandler({
			model: m,
			instructions: 'Project base instructions.',
			contentFlowInstructions: false,
			tools: createContentTools({
				config: contentConfig(),
				options: { flowInstructions: false },
			}),
		});
		await (await handler(request())).text();
		const prompt = promptOf(m);
		expect(prompt).toContain('Project base instructions.');
		expect(prompt).not.toContain('guided content workflow');
		expect(prompt).not.toContain('full chain of ancestor');
	});

	it('en jobs/servidor sin UI las tools siguen disponibles pero sin flow instructions', async () => {
		const m = new MockLanguageModelV4({
			doGenerate: async () => ({
				content: [{ type: 'text' as const, text: 'Resumen' }],
				finishReason: { unified: 'stop' as const, raw: undefined },
				usage,
				warnings: [],
			}),
		});
		const agent = createFlexiAgent({
			model: m,
			instructions: 'Job base instructions.',
			tools: createContentTools({ config: contentConfig() }),
			runtime: { source: 'job' },
		});
		const result = await agent.generate({ prompt: 'Haz algo' });
		expect(result.text).toBe('Resumen');
		const prompt = JSON.stringify(m.doGenerateCalls[0]?.prompt);
		expect(prompt).toContain('Job base instructions.');
		expect(prompt).not.toContain('guided content workflow');
		expect(prompt).not.toContain('full chain of ancestor');
	});
});
