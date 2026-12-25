import { beforeEach, describe, expect, it, vi } from 'vitest';

const chatState = vi.hoisted(() => ({
	init: null as any,
	instances: [] as any[],
	sent: [] as any[],
	stopped: 0,
	disposed: 0,
	toolOutputs: [] as any[],
	approvals: [] as any[],
}));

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
		async stop() {
			chatState.stopped++;
		}
		addToolOutput(args: any) {
			chatState.toolOutputs.push(args);
		}
		addToolApprovalResponse(args: any) {
			chatState.approvals.push(args);
		}
		async dispose() {
			chatState.disposed++;
		}
	}
	return { Chat: FakeChat };
});

import { createFlexiChat } from '../src/createFlexiChat';

beforeEach(() => {
	chatState.init = null;
	chatState.instances = [];
	chatState.sent = [];
	chatState.stopped = 0;
	chatState.disposed = 0;
	chatState.toolOutputs = [];
	chatState.approvals = [];
});

describe('createFlexiChat', () => {
	it('crea Chat con id, DefaultChatTransport y envía { id, messages, context }', async () => {
		const chat = createFlexiChat({
			id: 'chat-123',
			endpoint: '/api/admin/ai/chat',
			credentials: 'same-origin',
			context: () => ({ formMounted: true }),
		});
		expect(chat.id).toBe('chat-123');
		const transport = chatState.init.transport;
		const prepared = transport.options.prepareSendMessagesRequest({
			id: 'chat-123',
			messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
		});
		expect(prepared.body).toEqual({
			id: 'chat-123',
			messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
			context: { formMounted: true },
		});
		await chat.sendMessage('Hola');
		expect(chatState.sent).toEqual([{ text: 'Hola' }]);
		chat.addToolApprovalResponse({ id: 'a1', approved: true });
		expect(chatState.approvals).toEqual([{ id: 'a1', approved: true }]);
		await chat.stop();
		expect(chatState.stopped).toBe(1);
		await chat.dispose();
		expect(chatState.disposed).toBe(1);
	});

	it('ejecuta client tools registradas y devuelve output con addToolOutput', async () => {
		createFlexiChat({
			endpoint: '/api/admin/ai/chat',
			tools: {
				admin_read_view_context: () => ({ mode: 'edit' }),
			},
		});
		const init = chatState.init;
		expect(typeof init.onToolCall).toBe('function');
		await init.onToolCall({
			toolCall: {
				toolName: 'admin_read_view_context',
				toolCallId: 'call-1',
				input: {},
			},
		});
		expect(chatState.toolOutputs).toEqual([
			{
				state: 'output-available',
				tool: 'admin_read_view_context',
				toolCallId: 'call-1',
				output: { mode: 'edit' },
			},
		]);
	});

	it('reenvía los data parts custom por onData (p. ej. flexicms-changed)', () => {
		const received: unknown[] = [];
		createFlexiChat({
			endpoint: '/api/admin/ai/chat',
			onData: (part) => received.push(part),
		});
		const init = chatState.init;
		expect(typeof init.onData).toBe('function');
		init.onData({
			type: 'data-flexicms-changed',
			data: { collections: ['tags'], globals: [] },
			transient: true,
		});
		expect(received).toEqual([
			{
				type: 'data-flexicms-changed',
				data: { collections: ['tags'], globals: [] },
				transient: true,
			},
		]);
	});

	it('clona mensaje y partes al actualizar el estado para reactividad en streaming', () => {
		const chat = createFlexiChat({ endpoint: '/api/admin/ai/chat' });
		const instance = chatState.instances[0];
		const raw = {
			id: 'a1',
			role: 'assistant' as const,
			parts: [{ type: 'text' as const, text: 'hola', state: 'streaming' as const }],
		};
		instance.state.replaceMessage(0, raw);
		raw.parts[0].text = 'hola mundo';
		expect(instance.messages[0]).not.toBe(raw);
		expect(instance.messages[0].parts).not.toBe(raw.parts);
		expect(instance.messages[0].parts[0]).not.toBe(raw.parts[0]);
		expect(instance.messages[0].parts[0].text).toBe('hola');
	});
});
