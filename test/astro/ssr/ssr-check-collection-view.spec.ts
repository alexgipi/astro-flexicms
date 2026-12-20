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
  1,
  'Expected document-delete action in the table view; grid cards use the more-actions dropdown',
);
assert.ok(source.includes('<MoreActionsMenu'), 'Grid cards expose document actions through the more-actions menu');
assert.ok(source.includes("label: t('collections.duplicate')") && source.includes("label: t('collections.delete')"), 'Grid card menu keeps duplicate and delete actions');
assert.ok(source.includes('pickerMultiple'), 'Picker mode distinguishes single and multiple selection');
assert.ok(source.includes('checked={picker ? isPickedItem(item) : isSelected(item.id)}'), 'Picker checkboxes reflect the picked state of the upload field');
assert.ok(source.includes('ondblclick={picker ? (event) => unpickFromSurface(event, item) : undefined}'), 'Double click deselects a picked row/card');
assert.ok(source.includes('{#if !picker}\n\t\t\t\t\t\t<th class="admin-collection-th admin-collection-th-actions">'), 'Picker mode hides the document actions column');
assert.ok(source.includes('{#if selectedIds.length > 0 && canDelete && !picker}'), 'Bulk delete toolbar stays out of the picker drawer');
assert.ok(source.includes('{#if !picker || pickerMultiple}'), 'Single picker hides checkboxes; multiple picker connects them to selection');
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

const columnsPanel = readFileSync('../packages/astro/src/components/admin/ColumnsPanel.svelte', 'utf8');
compile(columnsPanel, { filename: 'ColumnsPanel.svelte', generate: 'server' });
const joinFieldSource = readFileSync('../packages/astro/src/components/admin/JoinField.svelte', 'utf8');
assert.ok(joinFieldSource.includes("import ColumnsPanel from './ColumnsPanel.svelte'"), 'JoinField reuses the shared ColumnsPanel editor');
assert.ok(source.includes('<ColumnsPanel\n\t\t\t\tcolumns={columnOrder}\n\t\t\t\tontoggle={toggleColumn}\n\t\t\t\tonreorder={reorderColumns}\n\t\t\t/>'), 'CollectionView uses the shared ColumnsPanel editor');
assert.ok(columnsPanel.includes('columns-pill') && !columnsPanel.includes('admin-columns-list'), 'ColumnsPanel uses Payload-style pills and drops the old admin-columns-list markup/styles');
assert.ok(source.includes('function setSort(name: string, direction'), 'CollectionView implements column sorting');
assert.ok(source.includes("params.append('sort', sortKeyParam(key))"), 'CollectionView sends the active sort to the collection API');
assert.ok(source.includes('url.searchParams.delete(\'sort\')'), 'CollectionView syncs the sort query param in the URL');
assert.ok(source.includes('aria-label={`Sort by ${colLabel} Ascending`}') && source.includes('aria-label={`Sort by ${colLabel} Descending`}'), 'Collection headers render asc/desc sort buttons');
assert.ok(source.includes('function setManualSort()') && source.includes('class:sort-column__button--active={manualOrder}'), 'Orderable collections expose the manual-order header button');
assert.ok(source.includes('orderDragDisabled'), 'Orderable collections disable drag handles while another field sort is active');
assert.ok(collectionPage.includes('initialSort={initialSort ?? []}') && collectionPage.includes('manualOrderAvailable={manualOrderAvailable}'), 'SSR passes initial sort and manual-order availability to CollectionView');
});
