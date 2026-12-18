<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import { resolveCollectionLabels } from '@flexicms/core/flexi/labels';
	import type { CollectionLabels, ConfiguredLabel } from '@flexicms/core/flexi/types';
	import { buildGroupedAdminNavigation } from '../../lib/admin-navigation-model';
	import { importMap } from '@flexicms/import-map';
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
		beforeDashboard = undefined,
		afterDashboard = undefined,
	}: {
		collections: CollectionItem[];
		globals: GlobalItem[];
		i18n: AdminI18nClientConfig;
		beforeDashboard?: string | string[];
		afterDashboard?: string | string[];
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

	const beforeComponents = $derived(
		Array.isArray(beforeDashboard) ? beforeDashboard : beforeDashboard ? [beforeDashboard] : [],
	);
	const afterComponents = $derived(
		Array.isArray(afterDashboard) ? afterDashboard : afterDashboard ? [afterDashboard] : [],
	);
</script>

<div class="admin-home gutter--left gutter--right">

	{#each beforeComponents as ref (ref)}
		<svelte:component this={(importMap as Record<string, any>)[ref]} />
	{/each}

	<div class="dashboard-widgets">
	    <div class="widget">
			<div class="widget-wrapper">
			    <div aria-hidden="false" class="widget-content">
					<div class="collections">
					    <div class="collections__wrap">
                        	{#if defaultCollections.length > 0}
                                <div class="collections__group">
                            		<h2 class="collections__label">{t('navigation.collections')}</h2>
                            		<div class="collections__card-list admin-cards">
                            			{#each defaultCollections as col (col.slug)}
                            				<a class="admin-card" href={`/admin/c/${col.slug}`}>
                            					<span class="admin-card-label">{resolveCollectionLabels(col.slug, col.labels, translation.i18n.language, translation.i18n.fallbackLanguage).plural}</span>
                            					<span class="admin-card-add" aria-hidden="true">+</span>
                            				</a>
                            			{/each}
                            		</div>
                                </div>
                        	{/if}

                        	{#if defaultGlobals.length > 0}
                                <div class="collections__group">
                            		<h2 class="collections__label">{t('navigation.globals')}</h2>
                            		<div class="collections__card-list admin-cards">
                            			{#each defaultGlobals as g (g.slug)}
                            				<a class="admin-card" href={`/admin/g/${g.slug}`}>
                            					<span class="admin-card-label">{g.label}</span>
                            					<span class="admin-card-add" aria-hidden="true">+</span>
                            				</a>
                            			{/each}
                            		</div>
                                </div>
                        	{/if}

                        	{#each groupedSections as section (section.label)}
                                <div class="collections__group">
                            		<h2 class="collections__label">{section.label}</h2>
                            		<div class="collections__card-list admin-cards">
                            			{#each section.entries as entry (`${entry.kind}:${entry.slug}`)}
                            				<a class="admin-card" href={entry.href}>
                            					<span class="admin-card-label">{entry.label}</span>
                            					<span class="admin-card-add" aria-hidden="true">+</span>
                            				</a>
                            			{/each}
                            		</div>
                                </div>
                        	{/each}
						</div>
					</div>
			    </div>
			</div>
        </div>
	</div>

	{#each afterComponents as ref (ref)}
		<svelte:component this={(importMap as Record<string, any>)[ref]} />
	{/each}
</div>

<style>
	.admin-home {
		padding-bottom: var(--admin-space-4);
	}

	.admin-cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 12px;
	}

	.admin-card {
    	display: flex;
        justify-content: space-between;
        gap: var(--admin-space-2);
        padding: 16px;
        border: 1px solid var(--admin-border);
        border-radius: 4px;
        background: var(--admin-bg-subtle);
        text-decoration: none;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
        min-height: 80px;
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

	.widget {
        width: 100%;
        padding: 6px;
        opacity: 1;
        position: relative;
	}

	.collections {
        --gap: var(--base);
        --cols: 5;
        width: 100%;
        display: flex;
	}

	.collections__wrap {
        gap: var(--base);
        flex-direction: column;
        width: 100%;
        display: flex;
	}

	.collections__group {
        gap: var(--gap);
        flex-direction: column;
        display: flex;
	}

	.collections__label {
        margin: 0;
	}
</style>
