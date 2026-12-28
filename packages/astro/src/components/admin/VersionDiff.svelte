<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import { toast } from 'svelte-sonner';
	import {
		MISSING,
		compareJSON,
		projectModifiedJSON,
		type JsonValue,
	} from '@flexicms/core/versions/compare';
	import {
		buildVersionLineDiff,
		modifiedOnlyRows,
		type VersionDiffRow,
	} from '@flexicms/core/versions/line-diff';
	import {
		adminVersionStatusLabels,
		buildVersionComparisonOptions,
		currentDraftVersionID,
		sortAdminVersions,
		type AdminVersionComparisonRecord,
	} from '@flexicms/core/versions/admin-state';
	import { isPublishedForLocale, type StatusLocale } from '@flexicms/core/versions/status';
	import { formatRelativeTime } from '@flexicms/core/admin/relative-time';
	import CheckboxField from './CheckboxField.svelte';
	import SelectField from './SelectField.svelte';

	type VersionItem = {
		id: string;
		version: JsonValue;
		autosave?: boolean;
		autosaveBaseVersionId?: string | null;
		createdAt?: string | Date;
		updatedAt?: string | Date;
		createdBy?: { type: 'user'; id: string; collection?: string } | { type: 'system' };
		status?: string;
	};

	let {
		i18n,
		versions,
		selectedId,
		initialAgainstId,
		currentlyPublishedId = null,
		statusLocale = null,
		recordTitle,
		description = '',
		editURL,
		versionsURL,
		apiURL = '',
		versionsCount,
		restoreURL,
		backURL,
		canRestore = true,
	}: {
		versions: VersionItem[];
		selectedId: string;
		initialAgainstId: string;
		currentlyPublishedId?: string | null;
		/** Locale activo del Admin para resolver `_status` localizado (R6.1). */
		statusLocale?: StatusLocale | null;
		recordTitle: string;
		description?: string;
		editURL: string;
		versionsURL: string;
		apiURL?: string;
		versionsCount: number;
		restoreURL: string;
		backURL: string;
		canRestore?: boolean;
		i18n: AdminI18nClientConfig;
	} = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;

	const MORE_VERSIONS_VALUE = '__more_versions__';

	let againstId = $state(initialAgainstId);
	let modifiedOnly = $state(true);
	let restoring = $state(false);
	let beforePane = $state<HTMLDivElement>();
	let afterPane = $state<HTMLDivElement>();
	let showMoreVersions = $state(false);
	let syncingScroll = false;
	let errorMessage = $state('');

	function statusRecord(item: VersionItem): AdminVersionComparisonRecord {
		const snapshot = item.version && typeof item.version === 'object' && !Array.isArray(item.version)
			? item.version as Record<string, unknown>
			: {};
		return {
			id: item.id,
			autosave: item.autosave === true,
			autosaveBaseVersionId: item.autosaveBaseVersionId,
			version: { _status: snapshot._status },
			createdAt: item.createdAt,
			updatedAt: item.updatedAt,
		};
	}

	const orderedStatusRecords = $derived(sortAdminVersions(versions.map(statusRecord)));
	const currentDraftId = $derived(currentDraftVersionID(
		orderedStatusRecords.find((version) => !version.autosave) ?? null,
		orderedStatusRecords.find((version) => version.autosave) ?? null,
	));
	const comparisonOptions = $derived(buildVersionComparisonOptions(
		orderedStatusRecords,
		selectedId,
		currentlyPublishedId,
		(status) => isPublishedForLocale(status, statusLocale),
	));
	const versionById = $derived(new Map(versions.map((version) => [version.id, version])));
	const quickChoices = $derived(comparisonOptions.quick.flatMap((choice) => {
		const version = versionById.get(choice.id);
		return version ? [{ version, roles: choice.roles }] : [];
	}));
	const moreChoices = $derived(comparisonOptions.more.flatMap((id) => {
		const version = versionById.get(id);
		return version ? [version] : [];
	}));
	const selectedComparison = $derived(versionById.get(againstId));
	const selected = $derived(versions.find((item) => item.id === selectedId));
	const against = $derived(versions.find((item) => item.id === againstId));
	const selectedStatusLabels = $derived(selected ? statusLabelsFor(selected) : []);
	const changes = $derived(selected && against ? compareJSON(against.version, selected.version) : []);
	const lineDiff = $derived.by(() => {
		if (!selected || !against) return null;
		const before = modifiedOnly ? projectModifiedJSON(against.version, changes) : against.version;
		const after = modifiedOnly ? projectModifiedJSON(selected.version, changes) : selected.version;
		if (before === MISSING || after === MISSING) return null;
		return buildVersionLineDiff(before as JsonValue, after as JsonValue, changes);
	});
	const rows = $derived.by((): VersionDiffRow[] => {
		if (!lineDiff) return [];
		return modifiedOnly ? modifiedOnlyRows(lineDiff.rows) : lineDiff.rows;
	});
	const comparisonSelectOptions = $derived.by(() => {
		const options: {
			value: string;
			label: string;
			description?: string;
			action?: boolean;
		}[] = [];
		const seen = new Set<string>();
		const addVersion = (version: VersionItem, roles: string[] = []) => {
			if (seen.has(version.id)) return;
			seen.add(version.id);
			options.push({
				value: version.id,
				label: choiceText(version, roles),
				description: formatVersionDate(version),
			});
		};
		for (const choice of quickChoices) addVersion(choice.version, choice.roles);
		if (selectedComparison) {
			addVersion(
				selectedComparison,
				quickChoices.find((choice) => choice.version.id === selectedComparison.id)?.roles ?? [],
			);
		}
		if (showMoreVersions) {
			for (const version of moreChoices) addVersion(version);
		}
		if (moreChoices.length > 0) {
			options.push({
				value: MORE_VERSIONS_VALUE,
				label: showMoreVersions
					? t('version.hideMore')
					: t('version.moreVersions', { count: moreChoices.length }),
				action: true,
			});
		}
		return options;
	});

	function translateVersionLabel(label: string): string {
		switch (label) {
			case 'Currently Published': return t('version.currentlyPublished');
			case 'Previously Published': return t('version.previouslyPublished');
			case 'Current Draft': return t('version.currentDraft');
			case 'Draft': return t('version.draft');
			case 'Autosave': return t('version.autosave');
			default: return t('version.previousVersion');
		}
	}

	function statusLabelsFor(version: VersionItem): string[] {
		return adminVersionStatusLabels(
			statusRecord(version),
			currentDraftId,
			currentlyPublishedId,
			(status) => isPublishedForLocale(status, statusLocale),
		).map(translateVersionLabel);
	}

	function choiceLabels(version: VersionItem, roles: string[] = []): string[] {
		const translatedRoles = roles.map(translateVersionLabel);
		return [...translatedRoles, ...statusLabelsFor(version).filter((label) => !translatedRoles.includes(label))];
	}

	function choiceText(version: VersionItem, roles: string[] = []): string {
		const labels = choiceLabels(version, roles);
		if (labels.length <= 1) return labels[0] ?? '';
		const [primary, ...rest] = labels;
		return `${primary} (${rest.join(', ')})`;
	}

	function badgeClass(label: string): string {
		switch (label) {
			case t('version.currentlyPublished'): return 'badge--currently-published';
			case t('version.previouslyPublished'): return 'badge--previously-published';
			case t('version.currentDraft'): return 'badge--current-draft';
			case t('version.draft'): return 'badge--draft';
			case t('version.autosave'): return 'badge--autosave';
			case t('version.previousVersion'): return 'badge--previous-version';
			default: return 'badge--draft';
		}
	}

	function formatVersionDate(version: VersionItem): string {
		const value = version.updatedAt ?? version.createdAt;
		if (value === undefined) return t('version.unknownDate');
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(translation.i18n.language);
	}

	function elapsedFor(version: VersionItem | undefined): string {
		if (!version) return '';
		const value = version.updatedAt ?? version.createdAt;
		if (value === undefined) return '';
		return formatRelativeTime(value, translation.i18n.language);
	}

	function selectComparison(id: string) {
		againstId = id;
	}

	function changeComparison(value: string | string[] | null) {
		if (typeof value !== 'string' || value === '' || value === MORE_VERSIONS_VALUE) return;
		selectComparison(value);
	}

	function handleComparisonAction(value: string) {
		if (value === MORE_VERSIONS_VALUE) showMoreVersions = !showMoreVersions;
	}

	function scrollSync(source: HTMLDivElement | undefined, target: HTMLDivElement | undefined) {
		if (!source || !target || syncingScroll) return;
		syncingScroll = true;
		target.scrollTop = source.scrollTop;
		requestAnimationFrame(() => { syncingScroll = false; });
	}

	async function restoreSelected() {
		if (!selected || restoring || !canRestore) return;
		if (!confirm(t('version.confirmRestore'))) return;
		restoring = true;
		errorMessage = '';
		try {
			const response = await fetch(restoreURL, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!response.ok) {
				const body = await response.json().catch(() => null);
				const message = body?.errors?.[0]?.message ?? body?.error ?? `HTTP ${response.status}`;
				throw new Error(String(message));
			}
			toast.success(t('version.restored'));
			window.location.assign(backURL);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : String(error);
			toast.error(errorMessage);
		} finally {
			restoring = false;
		}
	}

</script>

<section class="version-diff" aria-labelledby="version-diff-title">
	<header class="version-diff__record-header doc-header gutter--left gutter--right">
		<div class="doc-header__header">
			<h1 class="doc-header__title render-title" title={recordTitle}>{recordTitle}</h1>
			<div class="doc-tabs">
				<div class="doc-tabs__tabs-container">
					<ul class="doc-tabs__tabs">
						<a
							class="btn doc-tab btn--icon-style-without-border btn--size-medium btn--withoutPopup btn--no-margin btn--style-tab btn--withoutPopup"
							title={t('version.edit')}
							href={editURL}
						>
							<span class="btn__content">
								<span class="btn__label">
									<span class="doc-tab__label">{t('version.edit')}</span>
								</span>
							</span>
						</a>
						<span
							aria-disabled="true"
							aria-current="page"
							class="btn doc-tab doc-tab--active btn--icon-style-without-border btn--size-medium btn--withoutPopup btn--no-margin btn--style-tab btn--disabled btn--withoutPopup"
							title={t('version.versions')}
						>
							<span class="btn__content">
								<span class="btn__label">
									<span class="doc-tab__label">
										{t('version.versions')}&nbsp;<span class="pill-version-count">{versionsCount}</span>
									</span>
								</span>
							</span>
						</span>
						{#if apiURL}
							<a
								class="btn doc-tab btn--icon-style-without-border btn--size-medium btn--withoutPopup btn--no-margin btn--style-tab btn--withoutPopup"
								title="API"
								href={apiURL}
							>
								<span class="btn__content">
									<span class="btn__label">
										<span class="doc-tab__label">API</span>
									</span>
								</span>
							</a>
						{/if}
					</ul>
				</div>
			</div>
		</div>
		{#if description}
			<div class="doc-header__after-header">
				<div class="custom-view-description">{description}</div>
			</div>
		{/if}
	</header>

	<div class="version-diff__content">
		<header class="version-diff__titlebar gutter--left gutter--right">
			<h2 id="version-diff-title">{t('version.compare')}</h2>
			<label class="version-diff__modified">
				<CheckboxField
					id="version-diff-modified-only"
					value={modifiedOnly}
					oninput={(checked) => (modifiedOnly = checked)}
				/>
				<span>{t('version.modifiedOnly')}</span>
			</label>
		</header>

		{#if errorMessage}
			<p class="version-diff__error gutter--left gutter--right" role="alert">{errorMessage}</p>
		{/if}

		<div class="version-diff__controls gutter--left gutter--right">
			<div class="version-diff__controls-grid">
				<section class="version-diff__version" aria-label={t('version.comparingAgainst')}>
					<div class="version-diff__version-labels">
						<span>{t('version.comparingAgainst')}</span>
						<span class="version-diff__time-elapsed">{elapsedFor(selectedComparison)}</span>
					</div>
					<div class="version-diff__select">
						<SelectField
							id="version-diff-compare"
							ariaLabel={t('version.chooseComparison')}
							options={comparisonSelectOptions}
							value={againstId}
							isClearable={false}
							searchable={false}
							placeholder={t('version.chooseComparison')}
							oninput={changeComparison}
							onaction={handleComparisonAction}
						/>
					</div>
				</section>

				<section class="version-diff__version" aria-label={t('version.currentlyViewing')}>
					<div class="version-diff__version-labels">
						<span>{t('version.currentlyViewing')}</span>
						<span class="version-diff__time-elapsed">{elapsedFor(selected)}</span>
					</div>
					<div class="version-diff__current-summary">
						{#if selected}
							<div class="version-diff__current-meta">
								<span class="version-diff__badges">
									{#each selectedStatusLabels as label (label)}
										<span class={`version-diff__badge ${badgeClass(label)}`}>{label}</span>
									{/each}
								</span>
								<span class="version-diff__choice-meta">{formatVersionDate(selected)}</span>
							</div>
						{/if}
						{#if canRestore}
							<button class="version-diff__restore" type="button" onclick={restoreSelected} disabled={restoring}>
								{restoring ? t('version.restoring') : t('version.restoreThisVersion')}
							</button>
						{/if}
					</div>
				</section>
			</div>
		</div>

		<div class="version-diff__diff gutter--left gutter--right">
			<section class="version-diff__panel version-diff__panel--compare" aria-label={`${t('version.comparingAgainst')} JSON`}>
				<div class="version-diff__code" bind:this={beforePane} onscroll={() => scrollSync(beforePane, afterPane)}>
					{#each rows as row (row.id)}
						<div class:modified={row.isModified} class:context={row.isContext} class:removed={row.kind === 'removed'} class:replacement={row.kind === 'modified'} class="version-diff__line">
							<span class="version-diff__number">{row.beforeLineNumber ?? ''}</span>
							<code>{row.beforeLine ?? ''}</code>
						</div>
					{/each}
				</div>
			</section>
			<section class="version-diff__panel version-diff__panel--current" aria-label={`${t('version.currentlyViewing')} JSON`}>
				<div class="version-diff__code" bind:this={afterPane} onscroll={() => scrollSync(afterPane, beforePane)}>
					{#each rows as row (row.id)}
						<div class:modified={row.isModified} class:context={row.isContext} class:added={row.kind === 'added'} class:replacement={row.kind === 'modified'} class="version-diff__line">
							<span class="version-diff__number">{row.afterLineNumber ?? ''}</span>
							<code>{row.afterLine ?? ''}</code>
						</div>
					{/each}
				</div>
			</section>
		</div>
	</div>
</section>

<style>
	.version-diff {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: calc(100dvh - 3.25rem);
		padding-bottom: 60px;
	}
	.version-diff__record-header { display: block; }
	.version-diff__record-header h1 { min-width: 0; }
	.version-diff__content { display: flex; flex: 1 1 auto; flex-direction: column; min-width: 0; min-height: 0; }

	.version-diff__titlebar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding-block: 16px;
		border-bottom: 1px solid var(--theme-elevation-100);
	}
	.version-diff__titlebar h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 500;
		line-height: 32px;
	}
	.version-diff__modified {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--theme-elevation-800);
		font-size: 13px;
		line-height: 20px;
		white-space: nowrap;
		cursor: pointer;
	}

	.version-diff__error {
		margin: 0;
		padding-block: 12px 0;
		color: var(--theme-error-600);
	}

	.version-diff__controls {
		position: relative;
		padding-block: 16px;
		border-bottom: 1px solid var(--theme-elevation-100);
	}
	.version-diff__controls::after {
		content: '';
		position: absolute;
		top: 0;
		left: 50%;
		width: 1px;
		height: 100%;
		background: var(--theme-elevation-100);
		pointer-events: none;
	}
	.version-diff__controls-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px;
	}
	.version-diff__version {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}
	.version-diff__version-labels {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 20px;
		color: var(--theme-elevation-1000);
		font-size: 13px;
		line-height: 20px;
	}
	.version-diff__time-elapsed {
		color: var(--theme-elevation-500);
		white-space: nowrap;
	}
	.version-diff__select :global(.sf-control) { min-height: 40px; }
	.version-diff__select :global(.sf-single) { font-weight: 500; }

	.version-diff__current-summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		box-sizing: border-box;
		min-height: 40px;
		padding: 8px 12px;
		background: var(--theme-elevation-50);
	}
	.version-diff__current-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
		min-width: 0;
	}
	.version-diff__restore {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		height: 24px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: 3px;
		background: var(--theme-elevation-800);
		color: var(--theme-elevation-0);
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 22px;
		white-space: nowrap;
		cursor: pointer;
	}
	.version-diff__restore:hover:not(:disabled) { background: var(--theme-elevation-600); }
	.version-diff__restore:disabled { opacity: .65; cursor: wait; }

	.version-diff__badges {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
	}
	.version-diff__badge {
		display: inline-flex;
		align-items: center;
		height: 24px;
		padding: 0 8px;
		border-radius: 3px;
		background: var(--theme-elevation-150);
		color: var(--theme-elevation-1000);
		font-size: 13px;
		font-weight: 400;
		line-height: 24px;
		white-space: nowrap;
	}
	.badge--currently-published { background: var(--admin-accent-subtle); }
	.badge--previously-published, .badge--draft, .badge--autosave, .badge--previous-version { background: var(--theme-elevation-150); }
	.badge--current-draft { background: color-mix(in srgb, var(--admin-accent) 16%, transparent); }
	.version-diff__choice-meta {
		color: var(--theme-elevation-500);
		font-size: 13px;
		line-height: 20px;
		white-space: nowrap;
	}

	.version-diff__diff {
		position: relative;
		display: grid;
		flex: 1 1 auto;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px;
		min-width: 0;
		min-height: 0;
		padding-top: 20px;
	}
	.version-diff__diff::after {
		content: '';
		position: absolute;
		top: 0;
		left: 50%;
		width: 1px;
		height: 100%;
		background: var(--theme-elevation-100);
		pointer-events: none;
	}
	.version-diff__panel {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: hidden; }
	.version-diff__code {
		flex: 1 1 auto;
		min-height: 0;
		overflow: auto;
		font: 13px/20px ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.version-diff__line {
		display: grid;
		grid-template-columns: 3rem minmax(0, 1fr);
		min-height: 20px;
		white-space: pre;
	}
	.version-diff__line code { font: inherit; padding-right: .75rem; }
	.version-diff__number {
		color: var(--theme-elevation-500);
		text-align: left;
		padding-left: 12px;
		user-select: none;
	}
	.version-diff__line.modified { background: color-mix(in srgb, var(--admin-accent) 16%, transparent); }
	.version-diff__line.removed { background: #ef444426; }
	.version-diff__line.added { background: #22c55e26; }
	.version-diff__line.replacement { background: #f59e0b26; }
	.version-diff__line.context { opacity: .78; }

	@media (max-width: 760px) {
		.version-diff { min-height: auto; }
		.version-diff__titlebar { align-items: flex-start; }
		.version-diff__controls-grid { grid-template-columns: 1fr; }
		.version-diff__controls::after,
		.version-diff__diff::after { display: none; }
		.version-diff__diff { grid-template-columns: 1fr; grid-template-rows: minmax(14rem, 1fr) minmax(14rem, 1fr); }
		.version-diff__current-summary { align-items: flex-start; flex-wrap: wrap; }
		.version-diff__restore { margin-left: 0; }
	}
</style>
