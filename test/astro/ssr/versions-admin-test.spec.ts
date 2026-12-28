import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import {
	adminDocumentStatus,
	adminVersionStatusLabels,
	autosaveFingerprint,
	buildVersionComparisonOptions,
	currentDraftVersionID,
	defaultVersionComparisonID,
	isUnchangedPublished,
	shouldScheduleAutosave,
} from '@flexicms/core/versions/admin-state';
import { validationFieldErrorsFromResponse } from '@flexicms/core/admin/field-form';

it('Versions Admin: SSR, seguridad, publish y autosave', async () => {

const component = readFileSync('../packages/astro/src/components/admin/VersionDiff.svelte', 'utf8');
const serverOutput = compile(component, { filename: 'VersionDiff.svelte', generate: 'server' }).js.code;
assert(serverOutput.length > 0);
assert(component.includes("t('version.modifiedOnly')"));
assert(component.includes("t('version.comparingAgainst')"));
assert(component.includes("t('version.moreVersions'"));
assert(component.includes('version-diff__badge'));
assert(component.includes('version-diff__record-header'));
assert(component.includes('versionsCount'));
assert(!component.includes('Volver al documento'));
assert(!component.includes('shortID'));
assert(component.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'));
assert(component.includes('text-align: left;') && component.includes('padding-left: 12px'));
assert(!component.includes('min-height: 7.25rem'));
assert(component.includes("t('version.restoreThisVersion')"));
assert(component.includes('onscroll={() => scrollSync'));
assert(component.includes('@media (max-width: 760px)'));
assert(component.includes('<CheckboxField'), 'Modified only reuses the custom checkbox field');
assert(component.includes('<SelectField'), 'version selector reuses the custom select field');
assert(component.includes('formatRelativeTime'), 'comparison headers show elapsed time like Payload');
assert(!component.includes('<h3>JSON</h3>'), 'JSON panel headers are not rendered');
assert(component.includes('padding: 8px 12px'), 'current version box matches the Payload control height without clipping Restore');
assert(!component.includes('innerHTML'));
assert(!component.includes('{@html'));

const draftSnapshot = { title: 'Sin cambios', _status: 'draft' };
const publishedSnapshot = { title: 'Sin cambios', _status: 'published' };
const savedFingerprint = autosaveFingerprint(draftSnapshot);
assert.equal(autosaveFingerprint(publishedSnapshot), savedFingerprint, 'status transitions do not trigger autosave');
assert(isUnchangedPublished('published', publishedSnapshot, savedFingerprint), 'unchanged Publish is recognized as a no-op');
assert(!isUnchangedPublished('draft', draftSnapshot, savedFingerprint), 'drafts can still be published');
assert(!isUnchangedPublished('published', { ...publishedSnapshot, title: 'Editado' }, savedFingerprint), 'edited published content can be published');
assert(!isUnchangedPublished('published', publishedSnapshot, ''), 'missing baseline never suppresses Publish');
const retryableAutosave = {
	enabled: true,
	ready: true,
	saving: false,
	fingerprint: 'edited content',
	lastSavedFingerprint: 'previous content',
	lastFailedFingerprint: '',
};
assert(shouldScheduleAutosave(retryableAutosave), 'new unsaved content schedules an autosave');
assert(!shouldScheduleAutosave({
	...retryableAutosave,
	lastFailedFingerprint: 'edited content',
}), 'the same failed payload does not cause an automatic retry loop');
assert(shouldScheduleAutosave({
	...retryableAutosave,
	fingerprint: 'newer edit',
	lastFailedFingerprint: 'edited content',
}), 'a changed payload is eligible for a fresh autosave');
assert(!shouldScheduleAutosave({
	...retryableAutosave,
	fingerprint: 'previous content',
}), 'a payload already saved does not autosave again');
assert.deepEqual(validationFieldErrorsFromResponse({ errors: [
	{ field: 'variantTypes', message: 'Selecciona al menos un tipo de variante.' },
	{ field: 'priceInEUR', message: 'Introduce un precio.' },
	{ message: 'Error general sin campo' },
] }), {
	variantTypes: 'Selecciona al menos un tipo de variante.',
	priceInEUR: 'Introduce un precio.',
}, 'server validation responses are mapped to field paths for inline feedback');
assert.deepEqual(validationFieldErrorsFromResponse({ error: 'Forbidden' }), {}, 'non-field API errors are not displayed as field errors');
assert.equal(adminDocumentStatus('draft', true), 'Changed');
assert.equal(adminDocumentStatus('published', true), 'Published', 'a stale published-version prop does not keep the status at Changed');
assert.equal(adminDocumentStatus('draft', false), 'Draft');
assert.equal(adminDocumentStatus(undefined, false, true), 'Draft');

const initialDraftVersion = { id: 'v1', autosave: false, version: { _status: 'draft' } };
const initialAutosave = { id: 'v2', autosave: true, autosaveBaseVersionId: 'v1', version: { _status: 'draft' } };
assert.equal(currentDraftVersionID(initialDraftVersion, null), 'v1', 'a new document draft is the current draft before any autosave');
assert.deepEqual(adminVersionStatusLabels(initialDraftVersion, 'v1', null), ['Current Draft']);
assert.equal(currentDraftVersionID(initialDraftVersion, initialAutosave), 'v2');
assert.deepEqual(adminVersionStatusLabels(initialDraftVersion, 'v2', null), ['Draft']);
assert.deepEqual(adminVersionStatusLabels(initialAutosave, 'v2', null), ['Autosave', 'Current Draft']);

const publishedVersion = { id: 'v3', autosave: false, version: { _status: 'published' } };
assert.equal(currentDraftVersionID(publishedVersion, initialAutosave), null, 'publishing closes the prior autosave cycle');
assert.deepEqual(adminVersionStatusLabels(initialAutosave, null, 'v3'), ['Autosave', 'Draft']);
assert.deepEqual(adminVersionStatusLabels(publishedVersion, null, 'v3'), ['Currently Published']);

const postPublishAutosave = { id: 'v4', autosave: true, autosaveBaseVersionId: 'v3', version: { _status: 'draft' } };
assert.equal(currentDraftVersionID(publishedVersion, postPublishAutosave), 'v4');
assert.deepEqual(adminVersionStatusLabels(postPublishAutosave, 'v4', 'v3'), ['Autosave', 'Current Draft']);

const comparisonHistory = [
	{ id: 'p-old', autosave: false, version: { _status: 'published' }, updatedAt: '2026-10-01T00:00:00Z' },
	{ id: 'd-old', autosave: true, autosaveBaseVersionId: 'p-old', version: { _status: 'draft' }, updatedAt: '2026-10-02T00:00:00Z' },
	{ id: 'p-current', autosave: false, version: { _status: 'published' }, updatedAt: '2026-10-03T00:00:00Z' },
	{ id: 'd-current', autosave: true, autosaveBaseVersionId: 'p-current', version: { _status: 'draft' }, updatedAt: '2026-10-04T00:00:00Z' },
];
assert.equal(defaultVersionComparisonID(comparisonHistory, 'd-current'), 'p-current', 'drafts compare to the latest published version');
assert.equal(defaultVersionComparisonID(comparisonHistory, 'p-current'), 'd-old', 'non-drafts default to their immediately older version');
assert.deepEqual(buildVersionComparisonOptions(comparisonHistory, 'p-current', 'p-current'), {
	quick: [
		{ id: 'd-old', roles: ['Previous Version'] },
		{ id: 'p-old', roles: ['Previously Published'] },
	],
	more: ['d-current'],
}, 'current published views show the previous version and prior publication as shortcuts');
assert.deepEqual(buildVersionComparisonOptions(comparisonHistory, 'd-current', 'p-current'), {
	quick: [
		{ id: 'p-current', roles: ['Currently Published', 'Previous Version'] },
		{ id: 'p-old', roles: ['Previously Published'] },
	],
	more: ['d-old'],
}, 'overlapping shortcut roles are combined and every other version remains available');

const docForm = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
const globalView = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
const collectionCreate = readFileSync('../packages/astro/src/pages/admin/c/[collection]/create.astro', 'utf8');
assert(compile(docForm, { filename: 'DocForm.svelte', generate: 'server' }).js.code.length > 0);
assert(compile(globalView, { filename: 'GlobalView.svelte', generate: 'server' }).js.code.length > 0);
assert(collectionCreate.includes('normalizeVersionsConfig(coll, "collection")'), 'the create route reads the collection draft configuration');
assert(collectionCreate.includes('draftsEnabled={versionsConfig?.drafts.enabled ?? false}'), 'the create route passes draft support to DocForm');
assert(docForm.includes('mode === "create" && draftsEnabled && !upload'), 'non-upload create forms bootstrap an initial draft only when drafts are enabled');
assert(docForm.includes('await save("draft")'), 'the bootstrap uses the standard draft save pipeline');
assert(docForm.includes('disabled={disabledField(f) || creatingInitialDraft}'), 'fields are locked during initial draft creation');
assert(docForm.includes('class:creatingInitialDraft={creatingInitialDraft}'), 'the form marks the temporary bootstrap state');
assert(docForm.includes('.admin-docform-form.creatingInitialDraft :global(.field-label .fw-hint)'), 'the temporary lock hides only the read-only label hint');
assert(docForm.includes('window.location.replace('), 'successful creates replace /create in browser history');
assert(docForm.includes('autosaveFingerprint(toBody())'), 'autosave fingerprint excludes workflow status');
assert(docForm.includes('shouldScheduleAutosave'), 'autosave effects suppress retries for unchanged failed payloads');
assert(docForm.includes('lastFailedAutosaveFingerprint'), 'failed autosave payload is tracked');
assert(docForm.includes('validationFieldErrorsFromResponse'), 'server field errors are shown inline');
assert(docForm.includes('isUnchangedPublished'), 'unchanged Publish is guarded in the form handler');
assert(docForm.includes('lastPersistedFingerprints[saveLocale] = fingerprint'), 'saved content baseline is refreshed after successful saves for the saved locale');
assert(docForm.includes('adminDocumentStatus'), 'status badge derives from the active version status');
assert(docForm.includes('await refreshVersionsCount()'), 'version counter refreshes after successful saves');
assert(docForm.includes('syncDraftFromServer();') && docForm.includes('markDraftSaved(saveLocale);'), 'shared autosave applies hook-transformed values to the visible draft and refreshes the saved baseline');
assert(docForm.includes('preserveDraftKeys'), 'autosave reconciliation preserves nested row keys');
const endpoints = readFileSync('../packages/astro/src/lib/admin/document-endpoints.ts', 'utf8');
assert(docForm.includes('documentVersionCountUrl(documentTarget)'), 'count refresh uses the shared endpoint helper');
assert(endpoints.includes('where: JSON.stringify({ parent: { equals: String(target.id ?? \'\') } })'), 'collection count refresh is scoped to the current document');
assert(endpoints.includes('{ limit: 1 }'), 'global count refresh queries the global history');
assert(globalView.includes('<DocForm') && globalView.includes('entity="global"') && globalView.includes('canSave={canUpdate}') && globalView.includes('generate={slugLocks}'), 'GlobalView adapts global props to the shared form');
// R8.4 (localization/spec): el estado visible del form es el del locale
// activo (`effectiveStatus`); sin localización coincide con el string único.
assert(docForm.includes('effectiveStatus === "draft" && revertVersionId'), 'revert action is hidden after publication');

const collectionList = readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id]/versions.astro', 'utf8');
const globalList = readFileSync('../packages/astro/src/pages/admin/g/[global]/versions.astro', 'utf8');
const collectionCompare = readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id]/versions/[versionId].astro', 'utf8');
const globalCompare = readFileSync('../packages/astro/src/pages/admin/g/[global]/versions/[versionId].astro', 'utf8');
for (const page of [collectionList, globalList, collectionCompare, globalCompare]) {
	assert(page.includes('overrideAccess: false'), 'Admin versions pages must enforce readVersions');
}
assert(collectionList.includes('history.totalDocs'));
assert(globalList.includes('history.totalDocs'));
assert(collectionList.includes('currentDraftVersionID') && collectionList.includes('adminVersionStatusLabels'));
assert(globalList.includes('currentDraftVersionID') && globalList.includes('adminVersionStatusLabels'));
for (const page of [collectionList, globalList]) {
	assert(page.includes("status === 'Currently Published' ? 'badge--currently-published' : ''"));
	assert(page.includes('background: var(--theme-elevation-150)'), 'all version badges default to the theme gray token');
	assert(page.includes('background: var(--admin-accent-subtle)'), 'only Currently Published has the accent badge style');
	assert(!page.includes('badge--autosave'), 'Autosave does not get a blue style');
	assert(page.includes('<DocumentHeader'), 'versions list reuses the document header with title, description and tabs');
	assert(page.includes('description={description}'), 'versions list keeps the collection or global description');
	assert(page.includes('versionsCount={totalDocs}'), 'the Versions tab keeps the authorized version count');
	assert(page.includes('class="admin-collection-table-wrap"') && page.includes('class="admin-collection-table"'), 'versions table reuses the collection list table styling');
	assert(page.includes('class="admin-collection-cell-link" href={compareHref(version)}'), 'the first column links to the comparison page');
	assert(page.includes("t('version.compareAction')"), 'the right-most column keeps the Compare link');
	assert(page.includes('resolveVersionUpdatedByLabels'), 'Updated by resolves the user title through useAsTitle');
	assert(page.includes('updatedByLabels.get(version.id) ?? version.createdBy.id'), 'Updated by falls back to the user ID when no title is resolved');
	assert(!page.includes('version.createdBy.id}${'), 'Updated by does not render the raw user ID with collection suffix');
}
const documentHeader = readFileSync('../packages/astro/src/components/admin/DocumentHeader.astro', 'utf8');
assert(documentHeader.includes('doc-header__title') && documentHeader.includes('doc-tabs'), 'shared document header mirrors DocForm');
assert(documentHeader.includes('pill-version-count') && documentHeader.includes('labels.edit') && documentHeader.includes('apiLabel'), 'shared header has Edit, Versions and API tabs');
const attribution = readFileSync('../packages/astro/src/lib/admin-version-attribution.ts', 'utf8');
assert(attribution.includes('admin?.useAsTitle'), 'version attribution reads useAsTitle from the user collection');
assert(attribution.includes('labels.set(version.id, title)'), 'version attribution only overrides the ID when a title is resolved');
assert(docForm.includes('adminDocumentStatus(effectiveStatus, Boolean(revertVersionId)'));
assert(docForm.includes('isGlobal') && docForm.includes('lastSavedText'), 'the global status bar reuses the shared status and relative last-saved text');
assert(!readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id].astro', 'utf8').includes('doc?._status === "draft"'));
assert(!readFileSync('../packages/astro/src/pages/admin/g/[global].astro', 'utf8').includes('loaded._status === "draft"'));
assert(collectionCompare.includes('<VersionDiff'));
assert(globalCompare.includes('<VersionDiff'));
assert(collectionCompare.includes('currentlyPublishedId={currentlyPublishedId}'));
assert(globalCompare.includes('currentlyPublishedId={currentlyPublishedId}'));
});

it('Versions Admin: `_status` localizado se resuelve por locale activo (R6.1, V7.3)', async () => {
const files = [
	'../packages/astro/src/pages/admin/c/[collection]/[id].astro',
	'../packages/astro/src/pages/admin/c/[collection]/[id]/versions.astro',
	'../packages/astro/src/pages/admin/c/[collection]/[id]/versions/[versionId].astro',
	'../packages/astro/src/pages/admin/g/[global].astro',
	'../packages/astro/src/pages/admin/g/[global]/versions.astro',
	'../packages/astro/src/pages/admin/g/[global]/versions/[versionId].astro',
	'../packages/astro/src/pages/admin/c/[collection]/trash/[id].astro',
	'../packages/astro/src/pages/admin/account.astro',
	'../packages/astro/src/pages/api/admin/related-form.ts',
];
for (const file of files) {
	const source = readFileSync(file, 'utf8');
	assert(source.includes('isPublishedForLocale('), `${file} resuelve el status con el locale activo`);
	assert(!source.includes("_status === 'published'"), `${file} no compara el status localizado contra un string`);
	assert(!source.includes('_status === "published"'), `${file} no compara el status localizado contra un string`);
}
for (const file of files.filter((name) => name.endsWith('/versions.astro'))) {
	const source = readFileSync(file, 'utf8');
	assert(source.includes('statusFromCookie(Astro.cookies, flexicmsConfig)'), `${file} toma el locale del cookie del Admin`);
	assert(source.includes('isCurrentlyPublished ? latestPublished?.id ?? null : null'), `${file} mantiene Currently Published con drafts posteriores`);
	assert(source.includes('(status) => isPublishedForLocale(status, statusLocale)'), `${file} resuelve los badges por locale`);
}
for (const file of files.filter((name) => name.includes('/versions/[versionId].astro'))) {
	assert(readFileSync(file, 'utf8').includes('{statusLocale}'), `${file} pasa el locale al diff`);
}
const diff = readFileSync('../packages/astro/src/components/admin/VersionDiff.svelte', 'utf8');
assert(diff.includes('statusLocale?: StatusLocale | null'), 'VersionDiff acepta el locale activo');
assert(compile(diff, { filename: 'VersionDiff.svelte', generate: 'server' }).js.code.length > 0);
});
