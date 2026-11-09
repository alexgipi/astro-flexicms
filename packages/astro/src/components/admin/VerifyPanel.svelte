<script lang="ts">
	import { onMount } from 'svelte';
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';

	let { collection, token, i18n }: { collection: string; token: string; i18n: AdminI18nClientConfig } = $props();
	const { t } = provideTranslation(i18n);
	let status = $state<'loading' | 'success' | 'error'>('loading');

	onMount(async () => {
		try {
			const res = await fetch(`/api/${collection}/verify/${encodeURIComponent(token)}`, {
				method: 'POST',
			});
			status = res.ok ? 'success' : 'error';
		} catch {
			status = 'error';
		}
	});
</script>

{#if status === 'loading'}
	<p class="admin-auth-note" role="status">{t('auth.verifyingEmail')}</p>
{:else if status === 'success'}
	<p class="admin-auth-success" role="status">{t('auth.emailVerified')}</p>
	<p class="admin-auth-link"><a href="/admin/login">{t('auth.logIn')}</a></p>
{:else}
	<p class="admin-auth-error" role="alert">
		{t('auth.verificationFailed')}
	</p>
	<p class="admin-auth-link"><a href="/admin/login">{t('admin.backToLogin')}</a></p>
{/if}
