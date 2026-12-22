import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { compile } from 'svelte/compiler';

describe('ai-ui: componentes Svelte 5 compilables', () => {
	it('ChatPanel, ChatMessages, ChatMessage, ChatReasoning, ChatHeader y ChatComposer compilan en cliente y servidor', () => {
		const dir = new URL('../src/components/', import.meta.url);
		for (const file of [
			'ChatPanel.svelte',
			'ChatMessages.svelte',
			'ChatMessage.svelte',
			'ChatReasoning.svelte',
			'ChatHeader.svelte',
			'ChatComposer.svelte',
		]) {
			const source = readFileSync(new URL(file, dir), 'utf8');
			assert.doesNotThrow(() =>
				compile(source, { filename: file, generate: 'server' }),
			);
			assert.doesNotThrow(() =>
				compile(source, { filename: file, generate: 'client' }),
			);
		}
	});

	it('ChatPanel/ChatMessage renderizan partes UIMessage con snippets de tool y aprobación', () => {
		const component = (file: string) =>
			readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf8');
		const panel = component('ChatPanel.svelte');
		const message = component('ChatMessage.svelte');
		const reasoning = component('ChatReasoning.svelte');
		const composer = component('ChatComposer.svelte');
		assert.ok(panel.includes('type ChatToolSnippet') || panel.includes('ChatToolSnippet'));
		assert.ok(panel.includes('onapprove'));
		assert.ok(panel.includes('role="alert"'));
		assert.ok(panel.includes('fc-chat__pending'), 'punto pulsante de espera');
		assert.ok(panel.includes('fc-chat__pulse'));
		assert.ok(!panel.includes('fc-chat__thinking'), 'sin loading global ajeno al reasoning');
		assert.ok(panel.includes('fc-chat__error-details'));
		assert.ok(panel.includes('showErrorDetails'));
		assert.ok(panel.includes('aria-expanded={errorOpen}'));
		assert.ok(message.includes("{#each message.parts ?? [] as part"));
		assert.ok(message.includes("part.type === 'text'"));
		assert.ok(message.includes('renderMarkdown(part.text)'));
		assert.ok(message.includes('fc-chat-message__bubble--markdown'));
		assert.ok(panel.includes('markdown = true'));
		assert.ok(message.includes('isReasoningMessagePart'));
		assert.ok(message.includes('<ChatReasoning'));
		assert.ok(message.includes('{@render tool('));
		assert.ok(message.includes('{@render approval('));
		assert.ok(message.includes("'approval-requested'"));
		assert.ok(message.includes("'output-denied'"));
		assert.ok(reasoning.includes('aria-expanded={open}'));
		assert.ok(reasoning.includes('labels.loading'));
		assert.ok(reasoning.includes('labels.reasoning'));
		assert.ok(reasoning.includes('part.text'));
		assert.ok(composer.includes('aria-multiline="true"'));
		assert.ok(composer.includes('event.isComposing'));
		assert.ok(composer.includes('contenteditable'));
		assert.ok(composer.includes('getData(\'text/plain\')'));
		assert.ok(composer.includes('stopLabel'));
	});

	it('ChatComposer inserta menciones @campo inline en el texto y las envía con sus referencias (R13.3)', () => {
		const component = (file: string) =>
			readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf8');
		const panel = component('ChatPanel.svelte');
		const composer = component('ChatComposer.svelte');
		assert.ok(panel.includes('mentionItems'));
		assert.ok(panel.includes('(text: string, references?: ChatReference[]) => void'));
		assert.ok(!panel.includes('references = []'));
		assert.ok(!panel.includes('onremoveReference'));
		assert.ok(!panel.includes('onmentionselect'));
		assert.ok(composer.includes("from '../mentions'"));
		assert.ok(composer.includes('detectMentionTrigger'));
		assert.ok(composer.includes('role="listbox"'));
		assert.ok(composer.includes('role="option"'));
		assert.ok(composer.includes('aria-selected'));
		assert.ok(composer.includes("event.key === 'ArrowDown'"));
		assert.ok(composer.includes("event.key === 'ArrowUp'"));
		assert.ok(composer.includes("event.key === 'Escape'"));
		// Mención inline en el contenteditable (no chips fuera del texto).
		assert.ok(composer.includes("mention.className = 'fc-chat-mention'"));
		assert.ok(composer.includes("mention.contentEditable = 'false'"));
		assert.ok(composer.includes('mention.dataset.mentionId = item.id'));
		assert.ok(composer.includes('mention.dataset.mentionLabel = item.label'));
		assert.ok(composer.includes('mention.textContent = `@${item.label}`'));
		assert.ok(composer.includes('textBeforeCaret'));
		assert.ok(composer.includes('rangeFromTextOffsets'));
		assert.ok(composer.includes('collectMentionReferences'));
		assert.ok(composer.includes('onsend?.(text, references)'));
		assert.ok(composer.includes('adjacentMention'));
		assert.ok(composer.includes('removeMention'));
		assert.ok(composer.includes(':global(.fc-chat-mention)'));
		assert.ok(!composer.includes('fc-chat-composer__box'));
		assert.ok(!composer.includes('fc-chat-reference'));
		// Scroll del picker con flechas.
		assert.ok(composer.includes('scrollActiveMentionIntoView'));
		assert.ok(composer.includes("querySelector<HTMLElement>('[aria-selected=\"true\"]')"));
		assert.ok(composer.includes("scrollIntoView?.({ block: 'nearest' })"));
		assert.ok(composer.includes('bind:this={mentionListEl}'));
	});

	it('ChatPanel conserva tokens --fc-chat-* y no depende del Admin ni de translations', () => {
		const dir = new URL('../src/', import.meta.url);
		for (const file of [
			'components/ChatPanel.svelte',
			'components/ChatMessage.svelte',
			'components/ChatReasoning.svelte',
			'components/ChatHeader.svelte',
			'components/ChatComposer.svelte',
		]) {
			const source = readFileSync(new URL(file, dir), 'utf8');
			assert.ok(source.includes('--fc-chat-'), `${file} usa tokens --fc-chat-*`);
		}
		for (const file of [
			'components/ChatPanel.svelte',
			'components/ChatMessages.svelte',
			'components/ChatMessage.svelte',
			'components/ChatReasoning.svelte',
			'components/ChatHeader.svelte',
			'components/ChatComposer.svelte',
		]) {
			const source = readFileSync(new URL(file, dir), 'utf8');
			assert.ok(!source.includes('@flexicms/translations'), `${file} no acopla translations`);
			assert.ok(!source.includes('@flexicms/astro'), `${file} no acopla astro`);
		}
	});
});
