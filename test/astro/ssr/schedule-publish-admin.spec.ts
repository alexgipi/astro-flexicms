import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import type { Collection, Global } from '@flexicms/core/flexi/types';

/**
 * versions/spec V4.11 — el Admin ofrece programar publish/unpublish solo
 * cuando `versions.drafts.schedulePublish` está activo, y publica el job
 * mediante el endpoint del worker (no con un timer del request).
 */
it('Admin de publicación programada: prop, control y compilación SSR', async () => {
	const docForm = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
	const globalView = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
	const collectionPage = readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id].astro', 'utf8');
	const globalPage = readFileSync('../packages/astro/src/pages/admin/g/[global].astro', 'utf8');

	assert(docForm.includes('schedulePublishEnabled'), 'DocForm recibe el flag de la config');
	assert(docForm.includes('/api/flexicms-jobs/schedule-publish'), 'DocForm encola vía el endpoint del worker');
	assert(docForm.includes("t('form.schedulePublish')"));
	assert(docForm.includes("t('form.scheduleUnpublish')"));
	assert(docForm.includes('type="datetime-local"'), 'selector de fecha/hora futura');
	assert(globalView.includes('schedulePublishEnabled'));
	assert(globalView.includes('<DocForm') && globalView.includes('entity="global"'));
	assert(globalView.includes('{schedulePublishEnabled}'));
	assert(collectionPage.includes('schedulePublishEnabled={schedulePublishEnabled}'));
	assert(globalPage.includes('schedulePublishEnabled={schedulePublishEnabled}'));

	// Las páginas derivan el flag de la config normalizada, no de un valor fijo.
	assert(collectionPage.includes('versionsConfig.drafts.schedulePublish !== false'));
	assert(globalPage.includes('versionsConfig.drafts.schedulePublish !== false'));

	const compiledDocForm = compile(docForm, { filename: 'DocForm.svelte', generate: 'server' }).js.code;
	const compiledGlobalView = compile(globalView, { filename: 'GlobalView.svelte', generate: 'server' }).js.code;
	assert(compiledDocForm.length > 0);
	assert(compiledGlobalView.length > 0);

	const collection = { slug: 'posts', fields: [], versions: { drafts: { schedulePublish: true } } } as Collection;
	const global = { slug: 'settings', fields: [], versions: { drafts: true } } as unknown as Global;
	assert.equal(normalizeVersionsConfig(collection, 'collection').drafts.schedulePublish, true);
	assert.equal(normalizeVersionsConfig(global, 'global').drafts.schedulePublish, false, 'default sigue desactivado');
});
