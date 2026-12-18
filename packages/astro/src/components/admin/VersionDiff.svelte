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
		editURL,
		versionsURL,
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
		editURL: string;
		versionsURL: string;
		versionsCount: number;
		restoreURL: string;
		backURL: string;
		canRestore?: boolean;
		i18n: AdminI18nClientConfig;
	} = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;

	let againstId = $state(initialAgainstId);
	let modifiedOnly = $state(true);
	let restoring = $state(false);
	let beforePane = $state<HTMLDivElement>();
	let afterPane = $state<HTMLDivElement>();
	let comparisonMenu = $state<HTMLDetailsElement>();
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

	function selectComparison(id: string) {
		againstId = id;
		showMoreVersions = false;
		if (comparisonMenu) comparisonMenu.open = false;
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
	<header class="version-diff__record-header gutter--left gutter--right">
		<h1>{recordTitle}</h1>
		<nav aria-label={t('general.actions')}>
			<a href={editURL}>{t('version.edit')}</a>
			<a class="active" href={versionsURL} aria-current="page">
				{t('version.versions')} <span>{versionsCount}</span>
			</a>
		</nav>
	</header>
	<div class="version-diff__content">
		<header class="version-diff__titlebar gutter--left gutter--right">
			<h2 id="version-diff-title">{t('version.compare')}</h2>
			<label class="version-diff__checkbox">
				<input type="checkbox" bind:checked={modifiedOnly} />
				{t('version.modifiedOnly')}
			</label>
		</header>

		{#if errorMessage}
			<p class="version-diff__error" role="alert">{errorMessage}</p>
		{/if}

		<div class="version-diff__comparison-grid" aria-label={t('version.compare')}>
			<section class="version-diff__side-header version-diff__side-header--compare" aria-label={t('version.comparingAgainst')}>
				<h2>{t('version.comparingAgainst')}</h2>
				<details class="version-diff__menu" bind:this={comparisonMenu}>
					<summary aria-label={t('version.chooseComparison')}>
						{#if selectedComparison}
							<span class="version-diff__badges">
								{#each choiceLabels(selectedComparison, quickChoices.find((choice) => choice.version.id === selectedComparison.id)?.roles ?? []) as label (label)}
									<span class={`version-diff__badge ${badgeClass(label)}`}>{label}</span>
								{/each}
							</span>
							<span class="version-diff__choice-meta">{formatVersionDate(selectedComparison)}</span>
						{:else}
							{t('version.chooseComparison')}
						{/if}
					</summary>
					<div class="version-diff__menu-panel">
						{#if quickChoices.length > 0}
							<p class="version-diff__menu-heading">{t('version.recommendedComparisons')}</p>
							{#each quickChoices as choice (choice.version.id)}
								<button
									type="button"
									class="version-diff__choice"
									class:active={againstId === choice.version.id}
									aria-pressed={againstId === choice.version.id}
									onclick={() => selectComparison(choice.version.id)}
								>
									<span class="version-diff__badges">
										{#each choiceLabels(choice.version, choice.roles) as label (label)}
											<span class={`version-diff__badge ${badgeClass(label)}`}>{label}</span>
										{/each}
									</span>
									<span class="version-diff__choice-meta">{formatVersionDate(choice.version)}</span>
								</button>
							{/each}
						{/if}
						{#if moreChoices.length > 0}
							<button
								type="button"
								class="version-diff__more-toggle"
								aria-expanded={showMoreVersions}
								onclick={() => (showMoreVersions = !showMoreVersions)}
							>
								{showMoreVersions ? t('version.hideMore') : t('version.moreVersions', { count: moreChoices.length })}
							</button>
							{#if showMoreVersions}
								<p class="version-diff__menu-heading">{t('version.fullHistory')}</p>
								{#each moreChoices as version (version.id)}
									<button
										type="button"
										class="version-diff__choice"
										class:active={againstId === version.id}
										aria-pressed={againstId === version.id}
										onclick={() => selectComparison(version.id)}
									>
										<span class="version-diff__badges">
											{#each statusLabelsFor(version) as label (label)}
												<span class={`version-diff__badge ${badgeClass(label)}`}>{label}</span>
											{/each}
										</span>
										<span class="version-diff__choice-meta">{formatVersionDate(version)}</span>
									</button>
								{/each}
							{/if}
						{/if}
					</div>
				</details>
			</section>
			<section class="version-diff__side-header version-diff__side-header--current" aria-label={t('version.currentlyViewing')}>
				<h2>{t('version.currentlyViewing')}</h2>
				<div class="version-diff__current-summary">
					{#if selected}
						<span class="version-diff__badges">
							{#each selectedStatusLabels as label (label)}
								<span class={`version-diff__badge ${badgeClass(label)}`}>{label}</span>
							{/each}
						</span>
						<span class="version-diff__choice-meta">{formatVersionDate(selected)}</span>
					{/if}
					{#if canRestore}
						<button class="version-diff__restore" type="button" onclick={restoreSelected} disabled={restoring}>
							{restoring ? t('version.restoring') : t('version.restoreThisVersion')}
						</button>
					{/if}
				</div>
			</section>
			<section class="version-diff__panel version-diff__panel--compare" aria-label={`${t('version.comparingAgainst')} JSON`}>
				<h3>JSON</h3>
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
				<h3>JSON</h3>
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
	.version-diff { --version-diff-control-height: 2.75rem; display: flex; flex-direction: column; min-width: 0; min-height: calc(100dvh - 3.25rem); }
	.version-diff__record-header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-block: var(--admin-space-3); border-bottom: 1px solid var(--admin-border); }
	.version-diff__record-header h1 { min-width: 0; margin: 0; overflow: hidden; font-size: 1.35rem; text-overflow: ellipsis; white-space: nowrap; }
	.version-diff__record-header nav { display: flex; align-items: center; gap: var(--admin-space-2); flex: 0 0 auto; }
	.version-diff__record-header nav a { display: inline-flex; align-items: center; gap: .4rem; padding: .5rem .65rem; border-radius: var(--admin-radius-sm); color: var(--admin-fg); text-decoration: none; font-size: .85rem; }
	.version-diff__record-header nav a:hover { background: var(--admin-bg-subtle); }
	.version-diff__record-header nav a.active { background: var(--admin-bg-subtle); }
	.version-diff__record-header nav a span { min-width: 1.25rem; padding: .05rem .3rem; border-radius: var(--admin-radius-sm); background: var(--theme-elevation-200); text-align: center; font-size: .75rem; }
	.version-diff__content { display: flex; flex: 1 1 auto; flex-direction: column; gap: 0; min-width: 0; min-height: 0; }
	.version-diff__titlebar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-block: var(--admin-space-3); border-bottom: 1px solid var(--admin-border); }
	.version-diff__titlebar h2 { margin: 0; font-size: 1.5rem; }
	.version-diff__checkbox { display: flex; align-items: center; gap: .35rem; white-space: nowrap; }
	.version-diff__checkbox input { margin: 0; }
	.version-diff__comparison-grid { display: grid; flex: 1 1 auto; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "compare-head current-head" "compare-json current-json"; min-width: 0; min-height: 0; border-bottom: 1px solid var(--admin-border); }
	.version-diff__side-header { display: grid; align-content: start; gap: .5rem; min-width: 0; padding: .75rem var(--admin-space-3); border-bottom: 1px solid var(--admin-border); }
	.version-diff__side-header--compare { grid-area: compare-head; position: relative; z-index: 2; border-right: 1px solid var(--admin-border); }
	.version-diff__side-header--current { grid-area: current-head; }
	.version-diff__side-header h2 { margin: 0; font-size: .95rem; }
	.version-diff__current-summary { box-sizing: border-box; display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; height: var(--version-diff-control-height); min-height: var(--version-diff-control-height); padding: .35rem .5rem; border: 1px solid var(--admin-border); background: var(--admin-bg-subtle); }
	.version-diff__restore { margin-left: auto; padding: .4rem .7rem; border: 1px solid var(--theme-elevation-800); border-radius: var(--admin-radius-sm); background: var(--theme-elevation-800); color: var(--theme-elevation-0); font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; }
	.version-diff__restore:hover:not(:disabled) { background: var(--theme-elevation-600); }
	.version-diff__restore:disabled { opacity: .65; cursor: wait; }
	.version-diff__menu { position: relative; }
	.version-diff__menu summary { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: .75rem; height: var(--version-diff-control-height); min-height: var(--version-diff-control-height); padding: .4rem .65rem; border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); background: var(--admin-bg); cursor: pointer; list-style: none; }
	.version-diff__menu summary::-webkit-details-marker { display: none; }
	.version-diff__menu summary::after { content: '▾'; flex: 0 0 auto; color: var(--admin-fg-muted); }
	.version-diff__badges { display: inline-flex; align-items: center; flex-wrap: wrap; gap: .25rem; }
	.version-diff__choice-meta { color: var(--admin-fg-muted); font-size: .8rem; }
	.version-diff__menu summary .version-diff__choice-meta { margin-left: auto; text-align: right; }
	.version-diff__menu-panel { position: absolute; z-index: 20; top: calc(100% + .25rem); left: 0; display: grid; gap: .25rem; width: max(100%, min(40rem, calc(100vw - 2rem))); max-height: min(65vh, 36rem); overflow: auto; padding: .4rem; border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); background: var(--admin-bg); box-shadow: 0 .5rem 1.5rem rgb(31 35 40 / 18%); }
	.version-diff__menu-heading { margin: .25rem .4rem; color: var(--admin-fg-muted); font-size: .75rem; font-weight: 700; text-transform: uppercase; }
	.version-diff__choice { display: grid; justify-items: start; gap: .2rem; width: 100%; padding: .5rem; border: 0; border-radius: var(--admin-radius-sm); background: transparent; color: var(--admin-fg); font: inherit; text-align: left; cursor: pointer; }
	.version-diff__choice:hover, .version-diff__choice.active { background: var(--admin-bg-subtle); }
	.version-diff__choice.active { outline: 1px solid var(--admin-border); }
	.version-diff__more-toggle { width: 100%; padding: .5rem; border: 0; background: transparent; color: var(--admin-accent); font: inherit; text-align: left; cursor: pointer; }
	.version-diff__more-toggle:hover { text-decoration: underline; }
	.version-diff__badge { display: inline-flex; align-items: center; padding: .15rem .45rem; border-radius: 999px; background: var(--theme-elevation-150); color: var(--admin-fg); font-size: .75rem; line-height: 1.3; white-space: nowrap; }
	.badge--currently-published { background: var(--admin-accent-subtle); }
	.badge--previously-published, .badge--draft, .badge--autosave, .badge--previous-version { background: var(--theme-elevation-150); }
	.badge--current-draft { background: color-mix(in srgb, var(--admin-accent) 16%, transparent); }
	.version-diff__panel { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
	.version-diff__panel--compare { grid-area: compare-json; border-right: 1px solid var(--admin-border); }
	.version-diff__panel--current { grid-area: current-json; }
	.version-diff__panel h3 { margin: 0; padding: .55rem var(--admin-space-3); border-bottom: 1px solid var(--admin-border); background: var(--admin-bg); font-size: .8rem; font-weight: 600; }
	.version-diff__code { flex: 1 1 auto; min-height: 0; overflow: auto; background: var(--admin-bg-subtle); font: .8rem/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; }
	.version-diff__line { display: grid; grid-template-columns: 3rem minmax(0, 1fr); min-height: 1.55em; white-space: pre; }
	.version-diff__line code { font: inherit; padding-right: .75rem; }
	.version-diff__number { color: var(--admin-fg-muted); text-align: left; padding-left: 12px; user-select: none; }
	.version-diff__line.modified { background: color-mix(in srgb, var(--admin-accent) 16%, transparent); }
	.version-diff__line.removed { background: #ef444426; }
	.version-diff__line.added { background: #22c55e26; }
	.version-diff__line.replacement { background: #f59e0b26; }
	.version-diff__line.context { opacity: .78; }
	.version-diff__error { color: var(--theme-error-600); }
	@media (max-width: 760px) {
		.version-diff { min-height: auto; }
		.version-diff__record-header { align-items: flex-start; padding-block: var(--admin-space-3); }
		.version-diff__record-header nav { gap: var(--admin-space-1); }
		.version-diff__record-header nav a { padding: .4rem; }
		.version-diff__titlebar { align-items: flex-start; }
		.version-diff__comparison-grid { grid-template-columns: 1fr; grid-template-rows: auto minmax(14rem, 1fr) auto minmax(14rem, 1fr); grid-template-areas: "compare-head" "compare-json" "current-head" "current-json"; }
		.version-diff__side-header--compare { border-right: 0; }
		.version-diff__panel--compare { border-right: 0; border-bottom: 1px solid var(--admin-border); }
		.version-diff__menu summary { align-items: flex-start; flex-wrap: wrap; }
		.version-diff__menu summary, .version-diff__current-summary { height: auto; min-height: var(--version-diff-control-height); }
		.version-diff__menu summary .version-diff__choice-meta { margin-left: 0; text-align: left; }
		.version-diff__menu-panel { width: min(40rem, calc(100vw - 2rem)); }
		.version-diff__current-summary { align-items: flex-start; }
		.version-diff__restore { margin-left: 0; }
	}
</style>
