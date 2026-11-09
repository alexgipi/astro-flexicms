<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	let { collection, token, i18n }: { collection: string; token: string; i18n: AdminI18nClientConfig } = $props();
	const { t } = provideTranslation(i18n);
	let password = $state('');
	let confirm = $state('');
	let error = $state<string | null>(null);
	let invalid = $state(false);
	let busy = $state(false);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		if (password === '') {
			error = t('auth.enterPassword');
			return;
		}
		if (password !== confirm) {
			error = t('auth.passwordMismatch');
			return;
		}
		busy = true;
		try {
			const res = await fetch(`/api/${collection}/reset-password`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ token, password }),
			});
			if (res.ok) {
				window.location.assign('/admin');
				return;
			}
			if (res.status === 400) {
				invalid = true;
				error = t('auth.invalidResetExpired');
			} else {
				error = t('auth.resetFailed');
			}
		} catch {
			error = 'No se pudo conectar con el servidor.';
		} finally {
			busy = false;
		}
	}
</script>

{#if invalid}
	<p class="admin-auth-error" role="alert">{error}</p>
	<p class="admin-auth-link"><a href="/admin/forgot-password">{t('admin.requestNewLink')}</a></p>
{:else}
	<form class="admin-auth-form" onsubmit={onSubmit}>
		<label class="admin-auth-field">
			<span>{t('auth.newPassword')}</span>
			<input type="password" name="password" autocomplete="new-password" required bind:value={password} />
		</label>
		<label class="admin-auth-field">
			<span>{t('auth.confirmPassword')}</span>
			<input type="password" name="confirm" autocomplete="new-password" required bind:value={confirm} />
		</label>
		{#if error}
			<p class="admin-auth-error" role="alert">{error}</p>
		{/if}
		<button class="admin-auth-submit" type="submit" disabled={busy}>
		{busy ? t('auth.resetting') : t('auth.resetPassword')}
		</button>
	</form>
	<p class="admin-auth-link"><a href="/admin/login">{t('admin.backToLogin')}</a></p>
{/if}
