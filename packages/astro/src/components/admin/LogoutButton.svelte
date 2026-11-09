<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	let { label, i18n }: { label?: string; i18n: AdminI18nClientConfig } = $props();
	const { t } = provideTranslation(i18n);
</script>

<a class="admin-logout" href="/admin/logout" data-astro-prefetch="false">
	{label ?? t('general.logOut')}
</a>

<style>
	.admin-logout {
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-size: 0.85rem;
		text-decoration: none;
	}

	.admin-logout:hover {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}
</style>
