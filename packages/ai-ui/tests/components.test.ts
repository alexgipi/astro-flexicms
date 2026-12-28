import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { compile } from 'svelte/compiler';

const COMPONENTS = [
	'ChatPanel.svelte',
	'ChatMessages.svelte',
	'ChatMessage.svelte',
	'ChatHeader.svelte',
	'ChatComposer.svelte',
];

const TOOL_WIDGETS = [
	'ContentFindWidget.svelte',
	'ContentFindByIDWidget.svelte',
	'ContentFindGlobalWidget.svelte',
	'ContentDocumentWidget.svelte',
	'ContentDescribeWidget.svelte',
	'ContentCountWidget.svelte',
	'ContentFindDistinctWidget.svelte',
	'ContentMutationWidget.svelte',
	'ContentBatchWidget.svelte',
	'RichTextProposalWidget.svelte',
];

describe('ai-ui: componentes Svelte 5 mínimos', () => {
	it('compilan en cliente y servidor (chat y widgets por defecto)', () => {
		const dir = new URL('../src/components/', import.meta.url);
		for (const file of COMPONENTS) {
			const source = readFileSync(new URL(file, dir), 'utf8');
			assert.doesNotThrow(
				() => compile(source, { filename: file, generate: 'server' }),
				`${file} server`,
			);
			assert.doesNotThrow(
				() => compile(source, { filename: file, generate: 'client' }),
				`${file} client`,
			);
		}
		const widgetsDir = new URL('../src/components/tool-widgets/', import.meta.url);
		for (const file of TOOL_WIDGETS) {
			const source = readFileSync(new URL(file, widgetsDir), 'utf8');
			assert.doesNotThrow(
				() => compile(source, { filename: file, generate: 'server' }),
				`${file} server`,
			);
			assert.doesNotThrow(
				() => compile(source, { filename: file, generate: 'client' }),
				`${file} client`,
			);
		}
	});

	it('el panel pinta mensajes, aprobaciones, widgets y composer', () => {
		const dir = new URL('../src/components/', import.meta.url);
		const panel = readFileSync(new URL('ChatPanel.svelte', dir), 'utf8');
		const message = readFileSync(new URL('ChatMessage.svelte', dir), 'utf8');
		const composer = readFileSync(new URL('ChatComposer.svelte', dir), 'utf8');

		assert.ok(panel.includes('role="alert"'));
		assert.ok(panel.includes('fc-chat__error-details'));
		assert.ok(panel.includes('showErrorDetails'));
		assert.ok(panel.includes('aria-expanded={errorOpen}'));
		assert.ok(panel.includes('fc-chat__pending'));
		assert.ok(panel.includes('ChatComposer'));
		assert.ok(panel.includes('onapprove'));
		assert.ok(message.includes('message.parts'));
		assert.ok(message.includes('isToolMessagePart'));
		assert.ok(message.includes('renderMarkdown'));
		assert.ok(message.includes('toolWidgets'));
		assert.ok(message.includes('DEFAULT_TOOL_WIDGETS'));
		assert.ok(message.includes('<Widget part={toolPart} />'));
		assert.ok(message.includes('approval-requested'));
		assert.ok(message.includes('onApprove'));
		assert.ok(message.includes('summarizeApprovalInput'));
		assert.ok(message.includes('fc-chat-tool__approval-rows'));
		assert.ok(message.includes("text.trim() !== ''"), 'no pinta burbujas de texto vacío');
		assert.ok(composer.includes('<textarea'));
		assert.ok(composer.includes('handleKeydown'));
		assert.ok(composer.includes('stopLabel'));
	});

	it('usa tokens --fc-chat-* y no depende de @flexicms/translations ni @flexicms/astro', () => {
		const dir = new URL('../src/components/', import.meta.url);
		for (const file of [
			'ChatPanel.svelte',
			'ChatMessage.svelte',
			'ChatHeader.svelte',
			'ChatComposer.svelte',
		]) {
			const source = readFileSync(new URL(file, dir), 'utf8');
			assert.ok(source.includes('--fc-chat-'), `${file} usa tokens --fc-chat-*`);
		}
		for (const file of COMPONENTS) {
			const source = readFileSync(new URL(file, dir), 'utf8');
			assert.ok(!source.includes('@flexicms/translations'));
			assert.ok(!source.includes('@flexicms/astro'));
		}
		const widgetsDir = new URL('../src/components/tool-widgets/', import.meta.url);
		for (const file of TOOL_WIDGETS) {
			const source = readFileSync(new URL(file, widgetsDir), 'utf8');
			assert.ok(source.includes('--fc-chat-'), `${file} usa tokens --fc-chat-*`);
			assert.ok(!source.includes('@flexicms/translations'));
			assert.ok(!source.includes('@flexicms/astro'));
		}
	});

	it('los widgets de documentos usan useAsTitle/defaultColumns y enlazan en pestaña nueva', () => {
		const widgetsDir = new URL('../src/components/tool-widgets/', import.meta.url);
		const findWidget = readFileSync(new URL('ContentFindWidget.svelte', widgetsDir), 'utf8');
		const batchWidget = readFileSync(new URL('ContentBatchWidget.svelte', widgetsDir), 'utf8');
		const describeWidget = readFileSync(new URL('ContentDescribeWidget.svelte', widgetsDir), 'utf8');
		for (const source of [findWidget, batchWidget]) {
			assert.ok(source.includes('pickDocumentColumns'));
			assert.ok(source.includes('documentAdminHref'));
			assert.ok(source.includes('target="_blank"'));
			assert.ok(source.includes('rel="noopener noreferrer"'));
			assert.ok(source.includes('--fc-chat-'));
		}
		assert.ok(findWidget.includes('content_findTrash'));
		assert.ok(batchWidget.includes('batchDisplayRows'));
		assert.ok(describeWidget.includes('ownerMetaLabel'));
		assert.ok(describeWidget.includes('owner.trash'));
	});

	it('los widgets no pasan callbacks a $derived sin .by (Svelte 5 devolvería la función)', () => {
		const widgetsDir = new URL('../src/components/tool-widgets/', import.meta.url);
		for (const file of TOOL_WIDGETS) {
			const source = readFileSync(new URL(file, widgetsDir), 'utf8');
			assert.ok(
				!/\$derived\s*(?:<[^>]+>)?\s*\(\s*(?:async\s*)?\([^)]*\)\s*=>/.test(source),
				`${file} debe usar $derived.by(() => ...) para callbacks`,
			);
		}
		const batchWidget = readFileSync(new URL('ContentBatchWidget.svelte', widgetsDir), 'utf8');
		assert.ok(
			batchWidget.includes("$derived.by((): 'created' | 'updated' | 'deleted' | 'restored' =>"),
		);
	});
});
