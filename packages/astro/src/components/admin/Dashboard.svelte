<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import { resolveCollectionLabels } from '@flexicms/core/flexi/labels';
	import type { CollectionLabels, ConfiguredLabel } from '@flexicms/core/flexi/types';
	import { buildGroupedAdminNavigation } from '../../lib/admin-navigation-model';
	type CollectionItem = {
		slug: string;
		labels?: CollectionLabels;
		admin?: { group?: ConfiguredLabel | false };
	};
	type GlobalItem = { slug: string; label: string; admin?: { group?: ConfiguredLabel | false } };

	let {
		collections = [],
		globals = [],
		i18n,
	}: {
		collections: CollectionItem[];
		globals: GlobalItem[];
		i18n: AdminI18nClientConfig;
	} = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;
	const groupedSections = $derived(buildGroupedAdminNavigation(
		collections,
		globals,
		translation.i18n.language,
		translation.i18n.fallbackLanguage,
	));
	const defaultCollections = $derived(collections.filter((collection) => collection.admin?.group === undefined));
	const defaultGlobals = $derived(globals.filter((global) => global.admin?.group === undefined));
</script>

<div class="admin-home gutter--left gutter--right">
	<h1 class="admin-home-title">{t('navigation.dashboard')}</h1>

	{#if defaultCollections.length > 0}
		<h2 class="admin-home-subtitle">{t('navigation.collections')}</h2>
		<div class="admin-cards">
			{#each defaultCollections as col (col.slug)}
				<a class="admin-card" href={`/admin/c/${col.slug}`}>
					<span class="admin-card-label">{resolveCollectionLabels(col.slug, col.labels, translation.i18n.language, translation.i18n.fallbackLanguage).plural}</span>
					<span class="admin-card-add" aria-hidden="true">+</span>
				</a>
			{/each}
		</div>
	{/if}

	{#if defaultGlobals.length > 0}
		<h2 class="admin-home-subtitle">{t('navigation.globals')}</h2>
		<div class="admin-cards">
			{#each defaultGlobals as g (g.slug)}
				<a class="admin-card" href={`/admin/g/${g.slug}`}>
					<span class="admin-card-label">{g.label}</span>
					<span class="admin-card-add" aria-hidden="true">+</span>
				</a>
			{/each}
		</div>
	{/if}

	{#each groupedSections as section (section.label)}
		<h2 class="admin-home-subtitle">{section.label}</h2>
		<div class="admin-cards">
			{#each section.entries as entry (`${entry.kind}:${entry.slug}`)}
				<a class="admin-card" href={entry.href}>
					<span class="admin-card-label">{entry.label}</span>
					<span class="admin-card-add" aria-hidden="true">+</span>
				</a>
			{/each}
		</div>
	{/each}
</div>

<style>
	.admin-home {
		padding-block: var(--admin-space-4);
	}

	.admin-home-title {
		margin: 0 0 var(--admin-space-2);
		font-size: 1.5rem;
	}

	.admin-home-subtitle {
		margin: var(--admin-space-4) 0 var(--admin-space-2);
		color: var(--admin-fg-muted);
		font-size: 0.85rem;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.admin-cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: var(--admin-space-3);
	}

	.admin-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--admin-space-2);
		padding: var(--admin-space-3);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-md);
		background: var(--admin-bg);
		color: var(--admin-fg);
		text-decoration: none;
		transition: border-color 0.15s ease, box-shadow 0.15s ease;
	}

	.admin-card:hover {
		border-color: var(--admin-accent);
		box-shadow: 0 0 0 2px var(--admin-accent-subtle);
	}

	.admin-card-label {
		font-weight: 600;
	}

	.admin-card-add {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		border-radius: 50%;
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-size: 1.1rem;
		font-weight: 700;
		line-height: 1;
	}
</style>
