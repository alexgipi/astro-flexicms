<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	let { collection, i18n }: { collection: string; i18n: AdminI18nClientConfig } = $props();
	const { t } = provideTranslation(i18n);
	let email = $state('');
	let sent = $state(false);
	let error = $state<string | null>(null);
	let busy = $state(false);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		busy = true;
		try {
			const res = await fetch(`/api/${collection}/forgot-password`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email }),
			});
			if (!res.ok) {
				error = t('auth.forgotRequestFailed');
				return;
			}
			sent = true;
		} catch {
			error = 'No se pudo conectar con el servidor.';
		} finally {
			busy = false;
		}
	}
</script>

{#if sent}
		<p class="admin-auth-success" role="status">
		{t('auth.forgotSuccess')}
	</p>
	<p class="admin-auth-link"><a href="/admin/login">{t('admin.backToLogin')}</a></p>
{:else}
	<form class="admin-auth-form" onsubmit={onSubmit}>
		<label class="admin-auth-field">
			<span>{t('auth.email')}</span>
			<input type="email" name="email" autocomplete="username" required bind:value={email} />
		</label>
		{#if error}
			<p class="admin-auth-error" role="alert">{error}</p>
		{/if}
		<button class="admin-auth-submit" type="submit" disabled={busy}>
			{busy ? t('auth.sending') : t('auth.sendLink')}
		</button>
	</form>
	<p class="admin-auth-link"><a href="/admin/login">{t('admin.backToLogin')}</a></p>
{/if}
