import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { documentTitle } from '@flexicms/core/admin/document-title';
import { formatVersionTimestamp } from '@flexicms/core/versions/admin-state';

it('Breadcrumb: SSR', async () => {

const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
assert.ok(layout.includes('aria-label={t("admin.breadcrumb")}'), 'AdminLayout must translate breadcrumb nav');
assert.ok(layout.includes('aria-current="page"'), 'AdminLayout must mark current crumb');
assert.match(layout, /labelValue\?: ConfiguredLabel;\s+labelFallback\?: string/, 'AdminLayout must support localized configured labels in breadcrumbs');
assert.ok(!layout.includes('admin-header-label'), 'AdminLayout must drop legacy Admin label');

// documentTitle helper
assert.equal(documentTitle('title', { title: 'foo' }, 'fallback'), 'foo');
assert.equal(documentTitle('title', { title: '' }, 'fallback'), 'fallback');
assert.equal(documentTitle('title', { title: 0 }, 'fallback'), '0');
assert.equal(documentTitle('title', { title: false }, 'fallback'), 'false');
assert.equal(documentTitle(undefined, { title: 'foo' }, 'fallback'), 'fallback');
assert.equal(documentTitle('title', null, 'fallback'), 'fallback');

// formatVersionTimestamp
assert.equal(formatVersionTimestamp('2026-10-25T15:55:00.000Z'), new Date('2026-10-25T15:55:00.000Z').toLocaleString());
assert.equal(formatVersionTimestamp(undefined), 'Fecha desconocida');

const pages = [
	'../packages/astro/src/pages/admin/index.astro',
	'../packages/astro/src/pages/admin/account.astro',
	'../packages/astro/src/pages/admin/c/[collection].astro',
	'../packages/astro/src/pages/admin/c/[collection]/create.astro',
	'../packages/astro/src/pages/admin/c/[collection]/[id].astro',
	'../packages/astro/src/pages/admin/c/[collection]/[id]/versions.astro',
	'../packages/astro/src/pages/admin/c/[collection]/[id]/versions/[versionId].astro',
	'../packages/astro/src/pages/admin/g/[global].astro',
	'../packages/astro/src/pages/admin/g/[global]/versions.astro',
	'../packages/astro/src/pages/admin/g/[global]/versions/[versionId].astro',
];
for (const page of pages) {
	const source = readFileSync(page, 'utf8');
	assert.ok(source.includes('breadcrumbs='), `${page} must pass breadcrumbs prop`);
}

const comparePage = readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id]/versions/[versionId].astro', 'utf8');
assert.ok(comparePage.includes('href: `/admin/c/${encodeURIComponent(slug)}/${encodeURIComponent(id)}/versions`'), 'compare breadcrumb versions href');
});
