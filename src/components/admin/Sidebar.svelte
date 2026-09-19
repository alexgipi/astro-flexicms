<script lang="ts">
	import { SIDEBAR_KEY } from '../../lib/preferences';

	type Item = {
		slug: string;
		label: string;
	};

	let {
		collections = [],
		globals = [],
		initialCollectionsOpen = true,
		initialGlobalsOpen = true,
	}: {
		collections: Item[];
		globals: Item[];
		initialCollectionsOpen?: boolean;
		initialGlobalsOpen?: boolean;
	} = $props();

	type SectionKey = 'collections' | 'globals';

	function initialCollectionsValue(): boolean {
		return initialCollectionsOpen;
	}

	function initialGlobalsValue(): boolean {
		return initialGlobalsOpen;
	}

	let collectionsOpen = $state(initialCollectionsValue());
	let globalsOpen = $state(initialGlobalsValue());
	let navOpen = $state(false);
	let pathname = $state('');

	$effect(() => {
		pathname = window.location.pathname;
	});

	function persist() {
		fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: SIDEBAR_KEY, value: { collections: collectionsOpen, globals: globalsOpen } }),
		}).catch(() => {
			// sin persistencia si la petición falla
		});
	}

	function toggleSection(key: SectionKey) {
		if (key === 'collections') {
			collectionsOpen = !collectionsOpen;
		} else {
			globalsOpen = !globalsOpen;
		}
		persist();
	}

	function isActive(href: string): boolean {
		return pathname === href;
	}
</script>

<nav class="admin-sidebar" class:open={navOpen}>
	<button
		class="admin-sidebar-toggle"
		type="button"
		onclick={() => (navOpen = !navOpen)}
		aria-expanded={navOpen}
	>
		{navOpen ? 'Cerrar' : 'Menú'}
	</button>

	<div class="admin-sidebar-body">
		{#if collections.length > 0}
			<section class="admin-sidebar-section">
				<h2 class="admin-sidebar-heading">
					<button
						class="admin-sidebar-title"
						type="button"
						onclick={() => toggleSection('collections')}
						aria-expanded={collectionsOpen}
					>
						<span>Collections</span>
						<span class="admin-sidebar-chevron" data-open={collectionsOpen}>▾</span>
					</button>
				</h2>
				{#if collectionsOpen}
					<ul class="admin-sidebar-list">
						{#each collections as col (col.slug)}
							<li>
								<a
									class="admin-sidebar-link"
									class:active={isActive(`/admin/c/${col.slug}`)}
									href={`/admin/c/${col.slug}`}
								>
									{col.label}
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		{#if globals.length > 0}
			<section class="admin-sidebar-section">
				<h2 class="admin-sidebar-heading">
					<button
						class="admin-sidebar-title"
						type="button"
						onclick={() => toggleSection('globals')}
						aria-expanded={globalsOpen}
					>
						<span>Globals</span>
						<span class="admin-sidebar-chevron" data-open={globalsOpen}>▾</span>
					</button>
				</h2>
				{#if globalsOpen}
					<ul class="admin-sidebar-list">
						{#each globals as g (g.slug)}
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
	</div>
</nav>

<style>
	.admin-sidebar {
		display: flex;
		flex-direction: column;
		gap: var(--admin-space-2);
		height: 100%;
		padding: var(--admin-space-3);
	}

	.admin-sidebar-toggle {
		display: none;
	}

	.admin-sidebar-section + .admin-sidebar-section {
		margin-top: var(--admin-space-3);
	}

	.admin-sidebar-heading {
		margin: 0;
	}

	.admin-sidebar-title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		padding: var(--admin-space-2);
		border: none;
		background: transparent;
		color: var(--admin-fg-muted);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-align: left;
		cursor: pointer;
		border-radius: var(--admin-radius-sm);
	}

	.admin-sidebar-title:hover {
		color: var(--admin-fg);
	}

	.admin-sidebar-chevron {
		font-size: 0.7rem;
		transition: transform 0.15s ease;
	}

	.admin-sidebar-chevron[data-open='false'] {
		transform: rotate(-90deg);
	}

	.admin-sidebar-list {
		display: grid;
		gap: 2px;
		margin: var(--admin-space-1) 0 0;
		padding: 0;
		list-style: none;
	}

	.admin-sidebar-link {
		display: block;
		padding: var(--admin-space-2);
		border-radius: var(--admin-radius-sm);
		color: var(--admin-fg);
		font-size: 0.9rem;
		text-decoration: none;
	}

	.admin-sidebar-link:hover {
		background: var(--admin-bg);
	}

	.admin-sidebar-link.active {
		background: var(--admin-accent-subtle);
		color: var(--admin-accent);
		font-weight: 600;
	}

	@media (max-width: 720px) {
		.admin-sidebar {
			padding: var(--admin-space-2) var(--admin-space-3);
		}

		.admin-sidebar-toggle {
			display: inline-flex;
			align-self: flex-start;
			padding: var(--admin-space-1) var(--admin-space-3);
			border: 1px solid var(--admin-border);
			border-radius: var(--admin-radius-sm);
			background: var(--admin-bg);
			color: var(--admin-fg);
			font-size: 0.85rem;
			cursor: pointer;
		}

		.admin-sidebar-toggle:hover {
			border-color: var(--admin-accent);
			color: var(--admin-accent);
		}

		.admin-sidebar-body {
			display: none;
		}

		.admin-sidebar.open .admin-sidebar-body {
			display: block;
		}
	}
</style>