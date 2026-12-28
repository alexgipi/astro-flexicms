import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'vitest';
import { compile } from 'svelte/compiler';

const adminDir = resolve('../packages/astro/src/components/admin');
const chatShellPath = resolve('../packages/astro/src/lib/admin-chat-shell.ts');
const layoutPath = resolve('../packages/astro/src/layouts/AdminLayout.astro');
const chatTogglePath = resolve(adminDir, 'AI/ChatToggle.svelte');
const adminChatPath = resolve(adminDir, 'AI/AdminChat.svelte');
const chatPanelPath = resolve('../packages/ai-ui/src/components/ChatPanel.svelte');
const chatHeaderPath = resolve('../packages/ai-ui/src/components/ChatHeader.svelte');

function compileBoth(path: string, name: string): string {
	const source = readFileSync(path, 'utf8');
	for (const generate of ['client', 'server'] as const) {
		const { js } = compile(source, { filename: path, generate, name });
		assert.ok(js.code.length > 0, `${name} compila (${generate})`);
	}
	return source;
}

describe('chat de IA responsive', () => {
	it('define un breakpoint compacto y cierra el chat automáticamente al bajar de 1024px', () => {
		const shell = readFileSync(chatShellPath, 'utf8');
		assert.ok(shell.includes('CHAT_COMPACT_BREAKPOINT_PX = 1024'));
		assert.ok(shell.includes('CHAT_COMPACT_MEDIA_QUERY'));

		const toggle = compileBoth(chatTogglePath, 'ChatToggle');
		assert.ok(toggle.includes('CHAT_COMPACT_MEDIA_QUERY'));
		assert.ok(toggle.includes('window.matchMedia'));
		assert.ok(toggle.includes('addEventListener("change"'));
		assert.ok(toggle.includes('syncAdminChatShell(false)'));
		assert.ok(toggle.includes('persist();'));
	});

	it('en pantallas compactas el chat sale del grid y se superpone a ancho completo', () => {
		const layout = readFileSync(layoutPath, 'utf8');
		assert.ok(layout.includes('@media (max-width: 1024px)'));
		assert.ok(layout.includes('position: fixed;'));
		assert.ok(layout.includes('inset: 0;'));
		assert.ok(layout.includes('width: 100%;'));
		assert.ok(layout.includes('transform: translateX(100%);'));
		assert.ok(layout.includes('transform: translateX(0);'));

		const adminChat = compileBoth(adminChatPath, 'AdminChat');
		assert.ok(adminChat.includes('@media (max-width: 1024px)'));
		assert.ok(adminChat.includes('width: 100%;'));
	});

	it('el chat se puede cerrar desde su cabecera (overlay a ancho completo)', () => {
		const adminChat = readFileSync(adminChatPath, 'utf8');
		assert.ok(adminChat.includes('onclose={closeChat}'));
		assert.ok(adminChat.includes('closeLabel={t("general.closeChat")}'));
		assert.ok(adminChat.includes('syncAdminChatShell(false)'));
		assert.ok(adminChat.includes('CHAT_OPEN_CHANGE_EVENT'));

		const panel = compileBoth(chatPanelPath, 'ChatPanel');
		assert.ok(panel.includes('<ChatHeader {title} {onclose} {closeLabel} />'));

		const header = compileBoth(chatHeaderPath, 'ChatHeader');
		assert.ok(header.includes('aria-label={closeLabel'));
		assert.ok(header.includes('onclick={onclose}'));
	});
});
