import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

const source = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
const compiled = compile(source, { filename: 'GlobalView.svelte', generate: 'server' }).js.code;

assert.ok(
	source.includes('let doc = $state<Record<string, unknown>>(initial ?? {});'),
	'GlobalView should initialize its document from the Astro-provided initial value',
);
assert.ok(
	source.includes('let draft = $state<Record<string, unknown>>(formatDraft(doc));'),
	'GlobalView should create draft values synchronously for its first SSR render',
);
assert.ok(
	source.includes("typeof doc.updatedAt === 'string' ? doc.updatedAt : null"),
	'GlobalView autosave status should initialize from the SSR document timestamp',
);
assert.ok(
	source.includes("typeof updatedDoc.updatedAt === 'string'"),
	'GlobalView autosave status should use the server timestamp after a save',
);
assert.ok(
	source.includes('initialValue={doc[field.name]}'),
	'GlobalView should pass the populated relationship value separately from its normalized draft ID',
);
assert.ok(
	source.includes('if (!initial) await load();'),
	'GlobalView should only fetch client-side when Astro did not provide an initial document',
);
assert.ok(compiled.includes('formatDraftValue'), 'GlobalView SSR output should include field-value formatting');

console.log('GlobalView SSR initializes form data from Astro props before first render');

it('global-view.ssr.test checks', () => {});
