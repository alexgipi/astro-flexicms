import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';
import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
import { resolveAdminListLimit, resolveAdminListPagination } from '@flexicms/core/pagination';

it('Collection Admin list options: localizes a plain-text description and configures SSR/client pagination', () => {
	const viewPath = '../packages/astro/src/components/admin/CollectionView.svelte';
	const view = readFileSync(viewPath, 'utf8');
	compile(view, { filename: 'CollectionView.svelte', generate: 'server' });
	assert.ok(view.includes('description?: ConfiguredLabel'));
	assert.ok(view.includes('resolveConfiguredLabel(description, translation.i18n.language, translation.i18n.fallbackLanguage, \'\')'));
	assert.ok(view.includes('<div class="admin-collection-header__after-header-content">'));
	assert.ok(view.includes('<p class="admin-collection-description">{resolvedDescription}</p>'));
	assert.ok(view.includes('<div class="admin-collection-header__content">'));
	assert.ok(!view.includes('{@html resolvedDescription}'), 'Descriptions are rendered as escaped text');
	assert.ok(view.includes('options={paginationLimits}'));
	assert.ok(view.includes('if (limit === defaultLimit)'), 'The URL omits the collection-specific default');
	assert.ok(view.includes('!paginationLimits.includes(next)'), 'Client changes are limited to configured values');

	const page = readFileSync('../packages/astro/src/pages/admin/c/[collection].astro', 'utf8');
	assert.ok(page.includes('resolveAdminListPagination(coll?.admin?.pagination)'));
	assert.ok(page.includes('resolveAdminListLimit(limitRaw, listPagination)'));
	assert.ok(page.includes('description={description}'));
	assert.ok(page.includes('defaultLimit={listPagination.defaultLimit}'));
	assert.ok(page.includes('paginationLimits={listPagination.limits}'));
	assert.ok(page.includes('limit: initialLimit'), 'SSR queries use the normalized collection limit');

	assert.equal(resolveConfiguredLabel({ en: 'Manage posts' }, 'es', 'en', ''), 'Manage posts');
	assert.equal(resolveConfiguredLabel({ en: 'Manage posts', es: 'Administra entradas' }, 'es', 'en', ''), 'Administra entradas');
	assert.equal(resolveConfiguredLabel(undefined, 'es', 'en', ''), '');
	const pagination = resolveAdminListPagination({ limits: [15, 30] });
	assert.deepEqual(pagination, { defaultLimit: 15, limits: [15, 30] });
	assert.equal(resolveAdminListLimit(15, pagination), 15);
	assert.equal(resolveAdminListLimit(50, pagination), 15);
});
