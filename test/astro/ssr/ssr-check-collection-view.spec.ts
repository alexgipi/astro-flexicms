import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { formatCollectionCellValue } from '@flexicms/core/admin/collection-cell';

it('CollectionView: compilación SSR y restauración de historial', async () => {

const source = readFileSync('../packages/astro/src/components/admin/CollectionView.svelte', 'utf8');
compile(source, { filename: 'CollectionView.svelte', generate: 'server' });

assert.ok(!source.includes('hideRemoveFile'), 'CollectionView document deletion must not depend on hideRemoveFile');
assert.equal(
  [...source.matchAll(/class="admin-collection-action admin-collection-action-danger"/g)].length,
  2,
  'Expected document-delete actions in both table and card views',
);
assert.ok(source.includes('admin-collection-delete-batch'), 'Bulk document deletion should remain available');
assert.ok(source.includes('draftsEnabled && !uploadEnabled'), 'Draft-enabled non-upload collections create from the table without rendering the create form');
assert.ok(source.includes('fetch(`/api/${encodeURIComponent(slug)}?draft=true`'), 'Direct table creation uses the normal draft REST endpoint');
assert.ok(source.includes('/admin/c/${encodeURIComponent(slug)}/${encodeURIComponent(String(result.doc.id))}?created=1'), 'Successful direct creation opens the document editor');
assert.ok(source.includes("window.location.assign(`/admin/c/${encodeURIComponent(slug)}/create`);"), 'Failed empty-draft creation falls back to the full create form');
assert.ok(source.includes("window.addEventListener('pageshow', refreshAfterHistoryRestore)"), 'CollectionView refreshes when restored from browser history');
assert.ok(source.includes('if (!event.persisted) return;'), 'CollectionView only reloads after BFCache restoration');
assert.ok(
  source.includes('if (!event.persisted) return;\n\t\tselectedIds = [];\n\t\twindow.location.reload();'),
  'BFCache restoration reloads through SSR instead of the separate REST list path',
);
assert.ok(source.includes("if (draftsEnabled) params.set('draft', 'true')"), 'Interactive draft list refreshes request the latest draft snapshot');
assert.ok(source.includes("import { Toaster, toast } from 'svelte-sonner'"), 'CollectionView uses Sonner for table feedback');
assert.ok(source.includes('<Toaster position="bottom-right" richColors />'), 'CollectionView mounts its Sonner toaster');
assert.ok(source.includes("toast.success(t('notifications.deleted'))"), 'Single deletion reports translated success through Sonner');
assert.ok(source.includes("t('notifications.deletedCount', { count: deletedCount })"), 'Bulk deletion reports translated successful documents through Sonner');
assert.ok(!source.includes('admin-collection-ok') && !source.includes('admin-collection-error'), 'CollectionView no longer renders inline status banners');
assert.equal(formatCollectionCellValue(null, 'Title'), '<No Title>');
assert.equal(formatCollectionCellValue(undefined, 'Slug'), '<No Slug>');
assert.equal(formatCollectionCellValue('', 'Title'), '<No Title>');
assert.equal(formatCollectionCellValue([], 'Categories'), '<No Categories>');
assert.equal(formatCollectionCellValue('Published', 'Title'), 'Published');
assert.equal(formatCollectionCellValue(false, 'Enabled'), 'false');
assert.equal(formatCollectionCellValue(0, 'Inventory'), '0');
assert.equal(formatCollectionCellValue('0', 'Count'), '0');
assert.ok(source.includes('formatCollectionCellValue(renderRelation(field, raw), label)'), 'Empty rendered relationship cells use their field label');
const perPageSource = readFileSync('../packages/astro/src/components/admin/PerPageSelect.svelte', 'utf8');
compile(perPageSource, { filename: 'PerPageSelect.svelte', generate: 'server' });
assert.ok(perPageSource.includes("from '@floating-ui/dom'"), 'PerPageSelect uses the project floating-ui dependency');
assert.ok(perPageSource.includes('computePosition(reference, floating'), 'PerPageSelect positions its panel with floating-ui');
assert.ok(source.includes('{#if totalPages > 1}'), 'Page navigation only renders when there is more than one page');
assert.ok(source.includes("t('general.pageSummary', { start: pagingStart, end: pagingEnd, total: totalDocs })"), 'Pagination summary is localized with the Payload-style X-Y of Z format');
assert.ok(
  source.includes('<PerPageSelect value={limit} options={paginationLimits} onchange={changeLimit} />'),
  'Pagination renders the per-page selector with the collection options',
);
const collectionPage = readFileSync('../packages/astro/src/pages/admin/c/[collection].astro', 'utf8');
assert.ok(collectionPage.includes('draft: versionsConfig?.drafts.enabled ?? false'), 'The SSR collection list requests draft snapshots only when Drafts are enabled');
assert.ok(collectionPage.includes('initialLimit={initialLimit}'), 'The SSR collection list hydrates the per-page size from the URL');
assert.ok(
  collectionPage.includes('currentUserId={String(user?.id ?? \'\')}'),
  'The SSR collection list passes the current session user id to CollectionView',
);
assert.ok(source.includes('currentUserId = \'\','), 'CollectionView accepts the current session user id');
assert.ok(
  source.includes('function deletedOwnUser'),
  'CollectionView checks whether a deletion includes the current session user',
);
assert.equal(
  [...source.matchAll(/window\.location\.assign\('\/admin\/logout'\)/g)].length,
  3,
  'Deleting your own user (single, bulk and empty-trash) redirects to /admin/logout instead of reloading the list',
);
const collectionHelpers = readFileSync('../packages/core/src/collections.ts', 'utf8');
assert.ok(collectionHelpers.includes("latestVersionSnapshot(getDb(), collection, 'collection'"), 'SSR list data overlays each row with its latest version snapshot');
});
