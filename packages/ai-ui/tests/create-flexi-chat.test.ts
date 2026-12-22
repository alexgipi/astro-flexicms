import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineClientTool } from '@flexicms/ai';
import {
	lastAssistantMessageIsCompleteWithToolCalls,
	type ChatInit,
} from 'ai';

const chatState = vi.hoisted(() => ({
	init: null as ChatInit<any> | null,
	instances: [] as any[],
	outputs: [] as any[],
	approvals: [] as any[],
	sent: [] as any[],
	stopped: 0,
	disposed: 0,
}));

vi.mock('@ai-sdk/svelte', () => {
	class FakeChat {
		id: string;
		messages: any[];
		status = 'ready';
		error = undefined;
		state: any;
		constructor(init: any) {
			chatState.init = init;
			chatState.instances.push(this);
			this.id = init?.id ?? 'generated-id';
			this.messages = init?.messages ?? [];
			const self = this;
			this.state = {
				replaceMessage(index: number, message: any) {
					self.messages[index] = message;
				},
				pushMessage(message: any) {
					self.messages.push(message);
				},
				setMessages(messages: any[]) {
					self.messages = messages;
				},
			};
		}
		async sendMessage(message: any) {
			chatState.sent.push(message);
		}
		async addToolOutput(args: any) {
			chatState.outputs.push(args);
		}
		async addToolApprovalResponse(args: any) {
			chatState.approvals.push(args);
		}
		async stop() {
			chatState.stopped++;
		}
		async regenerate() {}
		async dispose() {
			chatState.disposed++;
		}
	}
	return { Chat: FakeChat };
});

vi.mock('ai', async (importOriginal) => {
	const actual = await importOriginal<typeof import('ai')>();
	class FakeDefaultChatTransport {
		options: any;
		constructor(options: any) {
			this.options = options;
		}
		async sendMessages() {
			return new ReadableStream();
		}
	}
	return {
		...actual,
		DefaultChatTransport: FakeDefaultChatTransport,
	};
});

import { createFlexiChat } from '../src/createFlexiChat';

beforeEach(() => {
	chatState.init = null;
	chatState.instances = [];
	chatState.outputs = [];
	chatState.approvals = [];
	chatState.sent = [];
	chatState.stopped = 0;
	chatState.disposed = 0;
});

describe('createFlexiChat (R4.5/R7.3)', () => {
	it('crea Chat con id, contexto en el body y DefaultChatTransport', async () => {
		const chat = createFlexiChat({
			id: 'chat-123',
			endpoint: '/api/admin/ai/chat',
			context: () => ({ collection: 'posts', formMounted: true }),
			credentials: 'same-origin',
		});
		expect(chat.id).toBe('chat-123');
		const init = chatState.init!;
		expect(init.id).toBe('chat-123');
		const transport = init.transport as any;
		expect(transport.options.api).toBe('/api/admin/ai/chat');
		const prepared = transport.options.prepareSendMessagesRequest({
			id: 'chat-123',
			messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
			headers: undefined,
		});
		expect(prepared.body).toEqual({
			id: 'chat-123',
			messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
			context: { collection: 'posts', formMounted: true },
		});
		await chat.sendMessage('Hola');
		expect(chatState.sent).toEqual([{ text: 'Hola' }]);
		await chat.stop();
		expect(chatState.stopped).toBe(1);
		await chat.addToolApprovalResponse({ id: 'ap1', approved: true });
		expect(chatState.approvals).toEqual([{ id: 'ap1', approved: true }]);
		await chat.dispose();
		expect(chatState.disposed).toBe(1);
	});

	it('envía id generado cuando no se pasa id', () => {
		const chat = createFlexiChat({ endpoint: '/api/ai/chat' });
		expect(chat.id).toMatch(/^[A-Za-z0-9-]+$/);
		expect(chatState.init!.id).toBe(chat.id);
	});

	it('clona mensaje y partes al actualizar el estado para disparar reactividad en streaming', () => {
		const chat = createFlexiChat({ endpoint: '/api/ai/chat' });
		const instance = chatState.instances[0];
		const raw = {
			id: 'a1',
			role: 'assistant' as const,
			parts: [{ type: 'reasoning' as const, text: 'hola', state: 'streaming' as const }],
		};
		instance.state.replaceMessage(0, raw);
		raw.parts[0].text = 'hola mundo';
		expect(instance.messages[0]).not.toBe(raw);
		expect(instance.messages[0].parts).not.toBe(raw.parts);
		expect(instance.messages[0].parts[0]).not.toBe(raw.parts[0]);
		expect(instance.messages[0].parts[0].text).toBe('hola');
	});

	it('ejecuta handlers de client tool, valida args y envía addToolOutput/error', async () => {
		const definition = defineClientTool({
			name: 'set_theme_colors',
			description: 'Cambia color',
			input: z.object({ primary: z.string().min(1) }),
			scope: 'site',
		});
		const seen: unknown[] = [];
		createFlexiChat({
			endpoint: '/api/ai/chat',
			tools: {
				set_theme_colors: {
					definition,
					handler: (input) => {
						seen.push(input);
						return { applied: true };
					},
				},
				async_tool: async (input: any) => ({ echo: input.x }),
			},
		});
		const init = chatState.init!;
		await init.onToolCall!({
			toolCall: {
				toolName: 'set_theme_colors',
				toolCallId: 'call-1',
				input: { primary: '#fff' },
				dynamic: false,
			},
		});
		await Promise.resolve();
		expect(seen).toEqual([{ primary: '#fff' }]);
		expect(chatState.outputs[0]).toEqual({
			state: 'output-available',
			tool: 'set_theme_colors',
			toolCallId: 'call-1',
			output: { applied: true },
		});

		// Args inválidos → error controlado (no ejecuta handler).
		await init.onToolCall!({
			toolCall: {
				toolName: 'set_theme_colors',
				toolCallId: 'call-2',
				input: { primary: '' },
				dynamic: false,
			},
		});
		await Promise.resolve();
		expect(chatState.outputs[1]).toEqual({
			state: 'output-error',
			tool: 'set_theme_colors',
			toolCallId: 'call-2',
			errorText: 'Invalid tool input.',
		});

		// Tool de servidor (no registrada en cliente): su output llega por el
		// stream; no debe emitirse un error de client tool.
		await init.onToolCall!({
			toolCall: { toolName: 'content_find', toolCallId: 'call-server', input: {}, dynamic: false },
		});
		expect(chatState.outputs.length).toBe(2);
		init.onFinish!({
			message: {
				id: 'a-server',
				role: 'assistant',
				parts: [
					{
						type: 'tool-content_find',
						toolCallId: 'call-server',
						state: 'output-available',
						input: {},
						output: {},
					},
				],
			},
			messages: [
				{
					id: 'a-server',
					role: 'assistant',
					parts: [
						{
							type: 'tool-content_find',
							toolCallId: 'call-server',
							state: 'output-available',
							input: {},
							output: {},
						},
					],
				},
			],
			isAbort: false,
			isDisconnect: false,
			isError: false,
		});
		expect(chatState.outputs.length).toBe(2);

		// Handler ausente en client tool → error controlado al terminar el stream
		// para que el loop continúe.
		await init.onToolCall!({
			toolCall: { toolName: 'missing_tool', toolCallId: 'call-3', input: {}, dynamic: true },
		});
		expect(chatState.outputs.length).toBe(2);
		init.onFinish!({
			message: {
				id: 'a3',
				role: 'assistant',
				parts: [
					{
						type: 'dynamic-tool',
						toolName: 'missing_tool',
						toolCallId: 'call-3',
						state: 'input-available',
						input: {},
					},
				],
			},
			messages: [
				{
					id: 'a3',
					role: 'assistant',
					parts: [
						{
							type: 'dynamic-tool',
							toolName: 'missing_tool',
							toolCallId: 'call-3',
							state: 'input-available',
							input: {},
						},
					],
				},
			],
			isAbort: false,
			isDisconnect: false,
			isError: false,
		});
		await Promise.resolve();
		expect(chatState.outputs[2]).toEqual({
			state: 'output-error',
			tool: 'missing_tool',
			toolCallId: 'call-3',
			errorText: 'Tool is not available in this client.',
		});

		// Handler async.
		await init.onToolCall!({
			toolCall: { toolName: 'async_tool', toolCallId: 'call-4', input: { x: 7 }, dynamic: false },
		});
		await Promise.resolve();
		expect(chatState.outputs[3]).toMatchObject({ output: { echo: 7 } });
	});

	it('sendAutomaticallyWhen usa lastAssistantMessageIsCompleteWithToolCalls', () => {
		createFlexiChat({ endpoint: '/api/ai/chat' });
		const init = chatState.init!;
		expect(typeof init.sendAutomaticallyWhen).toBe('function');
		const done = init.sendAutomaticallyWhen!({
			messages: [
				{
					id: 'a1',
					role: 'assistant',
					parts: [
						{
							type: 'tool-set_theme_colors',
							toolCallId: 'call-1',
							state: 'output-available',
							input: {},
							output: {},
						},
					],
				},
			],
		});
		expect(done).toBe(
			lastAssistantMessageIsCompleteWithToolCalls({
				messages: [
					{
						id: 'a1',
						role: 'assistant',
						parts: [
							{
								type: 'tool-set_theme_colors',
								toolCallId: 'call-1',
								state: 'output-available',
								input: {},
								output: {},
							},
						],
					},
				],
			}),
		);
	});
});
