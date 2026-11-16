<script lang="ts">
	import { SIDEBAR_KEY } from '@flexicms/core/preferences';
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import { resolveCollectionLabels } from '@flexicms/core/flexi/labels';
	import type { CollectionLabels, ConfiguredLabel } from '@flexicms/core/flexi/types';
	import { buildGroupedAdminNavigation } from '../../lib/admin-navigation-model';
	import LanguageSelector from './LanguageSelector.svelte';
	import LogoutButton from './LogoutButton.svelte';

	type CollectionItem = {
		slug: string;
		labels?: CollectionLabels;
		admin?: { group?: ConfiguredLabel | false };
	};
	type GlobalItem = { slug: string; label: string; admin?: { group?: ConfiguredLabel | false } };

	let {
		collections = [],
		globals = [],
		initialCollectionsOpen = true,
		initialGlobalsOpen = true,
		initialGroupOpen = {},
		initialNavOpen = true,
		showLogout = false,
		i18n,
	}: {
		collections: CollectionItem[];
		globals: GlobalItem[];
		initialCollectionsOpen?: boolean;
		initialGlobalsOpen?: boolean;
		initialGroupOpen?: Record<string, boolean>;
		initialNavOpen?: boolean;
		showLogout?: boolean;
		i18n: AdminI18nClientConfig;
	} = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;

	const collectionLabels = $derived(
		collections.map((col) => ({
			slug: col.slug,
			label: resolveCollectionLabels(col.slug, col.labels, translation.i18n.language, translation.i18n.fallbackLanguage).plural,
		})),
	);
	const groupedSections = $derived(buildGroupedAdminNavigation(
		collections,
		globals,
		translation.i18n.language,
		translation.i18n.fallbackLanguage,
	));
	const defaultCollections = $derived(collections.filter((col) => col.admin?.group === undefined));
	const defaultGlobals = $derived(globals.filter((global) => global.admin?.group === undefined));

	type SectionKey = 'collections' | 'globals';

	function initialCollectionsValue(): boolean {
		return initialCollectionsOpen;
	}

	function initialGlobalsValue(): boolean {
		return initialGlobalsOpen;
	}

	let collectionsOpen = $state(initialCollectionsValue());
	let globalsOpen = $state(initialGlobalsValue());
	function initialGroupState(): Record<string, boolean> {
		const stableIDs = new Set(groupedSections.flatMap((section) => section.preferenceIDs));
		const state = Object.fromEntries(
			Object.entries(initialGroupOpen).filter(([key, value]) => stableIDs.has(key) && typeof value === 'boolean'),
		) as Record<string, boolean>;
		for (const section of groupedSections) {
			if (section.preferenceIDs.some((id) => Object.hasOwn(state, id))) continue;
			const legacyLabel = section.legacyLabels.find((label) => Object.hasOwn(initialGroupOpen, label));
			if (legacyLabel === undefined) continue;
			for (const id of section.preferenceIDs) state[id] = initialGroupOpen[legacyLabel];
		}
		return state;
	}
	let groupOpen = $state(initialGroupState());
	let navOpen = $state(initialNavOpen);
	let pathname = $state('');

	$effect(() => {
		pathname = window.location.pathname;
	});

	function persist() {
		const collapsedGroups = Object.fromEntries(
			Object.entries(groupOpen).filter(([, isOpen]) => isOpen === false),
		);
		fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				key: SIDEBAR_KEY,
				value: { collections: collectionsOpen, globals: globalsOpen, groups: collapsedGroups, navOpen },
			}),
		}).catch(() => {
			// sin persistencia si la petición falla
		});
	}

	function toggleNav() {
		navOpen = !navOpen;
		document
			.querySelector<HTMLElement>('.admin-shell')
			?.style.setProperty(
				'--admin-sidebar-current-width',
				navOpen ? 'var(--admin-sidebar-width)' : '0px',
			);
		persist();
	}

	function toggleSection(key: SectionKey) {
		if (key === 'collections') {
			collectionsOpen = !collectionsOpen;
		} else {
			globalsOpen = !globalsOpen;
		}
		persist();
	}

	function isGroupOpen(section: (typeof groupedSections)[number]): boolean {
		return section.preferenceIDs.every((id) => !Object.hasOwn(groupOpen, id) || groupOpen[id] !== false);
	}

	function toggleGroup(section: (typeof groupedSections)[number]) {
		const nextOpen = !isGroupOpen(section);
		groupOpen = {
			...groupOpen,
			...Object.fromEntries(section.preferenceIDs.map((id) => [id, nextOpen])),
		};
		persist();
	}

	function isActive(href: string): boolean {
		return pathname === href;
	}
</script>

<button
	class="admin-sidebar-toggle"
	type="button"
	onclick={toggleNav}
	aria-label={navOpen ? t('general.collapseNavigation') : t('general.expandNavigation')}
	aria-expanded={navOpen}
	aria-controls="admin-sidebar-nav"
>
	{#if navOpen}
		<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-chevron-left" aria-hidden="true">
			<path d="m15 18-6-6 6-6" />
		</svg>
	{:else}
		<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-menu" aria-hidden="true">
			<path d="M4 5h16" />
			<path d="M4 12h16" />
			<path d="M4 19h16" />
		</svg>
	{/if}
</button>

<nav class="admin-sidebar" class:collapsed={!navOpen} id="admin-sidebar-nav">
	<div class="admin-sidebar-body">
    	{#if defaultGlobals.length > 0}
    		<section class="admin-sidebar-section">
    			<h2 class="admin-sidebar-heading">
    				<button
    					class="admin-sidebar-title"
    					type="button"
    					onclick={() => toggleSection('globals')}
    					aria-expanded={globalsOpen}
    				>
    					<span>{t('navigation.globals')}</span>
    					<svg
    					class="icon icon--chevron admin-sidebar-chevron"
    					data-open={globalsOpen}
    					height="100%"
    					viewBox="0 0 20 20"
    					width="100%"
    					xmlns="http://www.w3.org/2000/svg"
    					>
    					    <path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path>
    					</svg>
    				</button>
    			</h2>
    			{#if globalsOpen}
    				<ul class="admin-sidebar-list">
    					{#each defaultGlobals as g (g.slug)}
    						<li>
    							<a
    								class="admin-sidebar-link"
    								class:active={isActive(`/admin/g/${g.slug}`)}
    								href={`/admin/g/${g.slug}`}
    							>
    								{g.label}
    							</a>
    						</li>
    					{/each}
    				</ul>
    			{/if}
    		</section>
    	{/if}

		{#if defaultCollections.length > 0}
			<section class="admin-sidebar-section">
				<h2 class="admin-sidebar-heading">
					<button
						class="admin-sidebar-title"
						type="button"
						onclick={() => toggleSection('collections')}
						aria-expanded={collectionsOpen}
					>
						<span>{t('navigation.collections')}</span>

						<svg
						class="icon icon--chevron admin-sidebar-chevron"
						data-open={collectionsOpen}
						height="100%"
						viewBox="0 0 20 20"
						width="100%"
						xmlns="http://www.w3.org/2000/svg"
						>
						    <path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path>
						</svg>
					</button>
				</h2>
				{#if collectionsOpen}
					<ul class="admin-sidebar-list">
						{#each defaultCollections as col (col.slug)}
							<li>
								<a
									class="admin-sidebar-link"
									class:active={isActive(`/admin/c/${col.slug}`)}
									href={`/admin/c/${col.slug}`}
									data-flexicms-admin-label={JSON.stringify({ label: col.labels?.plural, fallback: col.slug })}
								>
									{collectionLabels.find((item) => item.slug === col.slug)?.label ?? col.slug}
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		{#each groupedSections as section (section.label)}
			<section class="admin-sidebar-section admin-sidebar-group">
				<h2 class="admin-sidebar-heading">
					<button
						class="admin-sidebar-title"
						type="button"
						onclick={() => toggleGroup(section)}
						aria-expanded={isGroupOpen(section)}
					>
						<span>{section.label}</span>
						<svg
						class="icon icon--chevron admin-sidebar-chevron"
						data-open={isGroupOpen(section)}
						height="100%"
						viewBox="0 0 20 20"
						width="100%"
						xmlns="http://www.w3.org/2000/svg"
						>
						    <path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path>
						</svg>
					</button>
				</h2>
				{#if isGroupOpen(section)}
					<ul class="admin-sidebar-list">
						{#each section.entries as entry (`${entry.kind}:${entry.slug}`)}
							<li>
								<a class="admin-sidebar-link" class:active={isActive(entry.href)} href={entry.href}>
									{entry.label}
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/each}
	</div>

	<footer class="admin-sidebar-footer">
		<LanguageSelector i18n={i18n} />
		{#if showLogout}
			<LogoutButton i18n={i18n} />
		{/if}
	</footer>
</nav>

<style>
	.admin-sidebar {
    	box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: var(--admin-space-2);
        width: var(--admin-sidebar-width);
        height: 100%;
        padding: 56px 20px 40px 20px;
        border-right: 1px solid var(--admin-border);
        background: var(--admin-bg);
        transition: transform 0.2s ease, visibility 0s;
        overflow-y: auto;
	}

	.admin-sidebar-footer {
		display: grid;
		gap: var(--admin-space-2);
		margin-top: auto;
		padding-top: var(--admin-space-3);
	}

	.admin-sidebar-toggle {
    	position: fixed;
        z-index: 100;
        top: var(--admin-space-3);
        left: 18px;
        display: grid;
        place-items: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: none;
        border-radius: 3px;
        background: var(--admin-bg);
        color: var(--admin-fg-muted);
        cursor: pointer;
        box-shadow: 0 0 0 1px #ddd;
	}

	.admin-sidebar-toggle:hover {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.admin-sidebar-toggle svg {
		width: 16px;
		height: 16px;
	}

	.admin-sidebar.collapsed {
		transform: translateX(-105%);
		visibility: hidden;
		transition: transform 0.2s ease, visibility 0s 0.2s;
	}

	.admin-sidebar-section {
        margin-bottom: 10px;
        display: flex;
        flex-direction: column;
	}

	.admin-sidebar-heading {
		margin: 0;
		margin-bottom: 5px;
	}

	.admin-sidebar-title {
    	display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        padding: 0;
        border: none;
        background: transparent;
        color: #9a9a9a;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
        border-radius: var(--admin-radius-sm);
        line-height: 20px;
	}

	.admin-sidebar-title:hover, .admin-sidebar-title:focus-visible {
		color: #000;
		outline: none;

		.stroke {
		    stroke: #000;
		}
	}

	.admin-sidebar-chevron {
		width: 20px;
		height: 20px;

		.stroke {
		    stroke: #d0d0d0;
			fill: none;
            stroke-width: 1px;
            vector-effect: non-scaling-stroke;
		}
	}

	.admin-sidebar-chevron[data-open="true"] {
		transform: rotate(180deg);
	}

	.admin-sidebar-list {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.admin-sidebar-link {
        display: block;
        color: #2f2f2f;
        font-size: 13px;
        text-decoration: none;
        padding-block: 2.5px;
        padding-inline: 0 30px;
        line-height: 20px;

        &:hover, &:focus-visible {
            text-decoration: underline;
            outline: none;
        }
	}

	.admin-sidebar-link.active {
		color: #2f2f2f;
		font-weight: 600;
	}

	@media (max-width: 720px) {
		.admin-sidebar-toggle {
			position: static;
			margin: var(--admin-space-2);
		}

		.admin-sidebar {
			width: 100%;
			height: auto;
			border-right: 0;
			border-bottom: 1px solid var(--admin-border);
		}

		.admin-sidebar.collapsed {
			display: none;
			transform: none;
			visibility: visible;
			transition: none;
		}
	}
</style>
