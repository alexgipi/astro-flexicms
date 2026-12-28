import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

it('GlobalView: adaptador de globals sobre DocForm', async () => {
	const source = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
	const compiled = compile(source, { filename: 'GlobalView.svelte', generate: 'server' }).js.code;
	const docForm = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');

	assert.ok(
		source.includes('<DocForm') && source.includes('entity="global"') && source.includes('mode="edit"'),
		'GlobalView debe montar DocForm como documento global',
	);
	assert.ok(
		source.includes('{initial}') &&
			source.includes('canSave={canUpdate}') &&
			source.includes('generate={slugLocks}'),
		'GlobalView debe reenviar el documento SSR y mapear permisos/slug a DocForm',
	);
	assert.ok(
		docForm.includes('entity = "collection"') && docForm.includes('isGlobal'),
		'DocForm debe distinguir colección y global',
	);
	assert.ok(
		docForm.includes('let draft = $state<Record<string, unknown>>(initDraft());') &&
			docForm.includes('formatDraftValue'),
		'DocForm debe formatear el draft inicial del global en SSR',
	);
	assert.ok(
		docForm.includes('extractSavedDocument(entity') &&
			docForm.includes('documentItemUrl(documentTarget)'),
		'DocForm debe resolver los endpoints y respuestas de global',
	);
	assert.ok(
		docForm.includes('formatRelativeTime') && docForm.includes('lastSavedText'),
		'El último guardado debe formatearse con el helper relativo compartido',
	);
	assert.ok(
		docForm.includes('documentApiViewUrl(documentTarget)') &&
			docForm.includes('href={apiTabHref}') &&
			!docForm.includes('/admin/collections/products/1/api'),
		'La pestaña API debe enlazar al visor API del documento/global',
	);
	assert.ok(compiled.length > 0, 'GlobalView debe compilar en SSR');
});
