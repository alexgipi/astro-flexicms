import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import assert from 'node:assert/strict';
import { compile } from 'svelte/compiler';

/** orderable O7.4: alternativa de teclado + anuncio aria-live en Collection y Join. */
it('orderable Admin: handlers de teclado ↑/↓ y aria-live', () => {
	const collection = readFileSync('../packages/astro/src/components/admin/CollectionView.svelte', 'utf8');
	const join = readFileSync('../packages/astro/src/components/admin/JoinField.svelte', 'utf8');
	compile(collection, { filename: 'CollectionView.svelte', generate: 'server' });
	compile(join, { filename: 'JoinField.svelte', generate: 'server' });

	assert.ok(collection.includes('function onOrderHandleKeydown(event: KeyboardEvent, id: unknown)'));
	assert.ok(collection.includes("event.key !== 'ArrowUp' && event.key !== 'ArrowDown'"));
	assert.ok(collection.includes('onkeydown={(event) => onOrderHandleKeydown(event, item.id)}'));
	assert.ok(collection.includes('aria-keyshortcuts="ArrowUp ArrowDown"'));
	assert.ok(collection.includes('aria-live="polite"'));
	assert.ok(collection.includes('orderAnnouncement = message'));

	assert.ok(join.includes('function onJoinReorderKeydown(event: KeyboardEvent, id: string)'));
	assert.ok(join.includes('onkeydown={(event) => onJoinReorderKeydown(event, rowId)}'));
	assert.ok(join.includes('aria-keyshortcuts="ArrowUp ArrowDown"'));
	assert.ok(join.includes('aria-live="polite"'));
});
