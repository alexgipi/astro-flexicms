<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	let { collection, redirect, i18n }: { collection: string; redirect: string; i18n: AdminI18nClientConfig } = $props();
	const { t } = provideTranslation(i18n);
	let email = $state('');
	let password = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		busy = true;
		try {
			const res = await fetch(`/api/${collection}/login`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email, password }),
			});
			if (res.ok) {
				window.location.assign(redirect);
				return;
			}
			error =
				res.status === 401
					? t('auth.invalidCredentials')
					: res.status === 403
						? t('auth.verifyEmail')
						: res.status === 423
							? t('auth.accountLocked')
							: t('auth.logInFailed');
		} catch {
			error = 'No se pudo conectar con el servidor.';
		} finally {
			busy = false;
		}
	}
</script>

<form class="admin-auth-form" onsubmit={onSubmit}>
	<label class="admin-auth-field">
			<span>{t('auth.email')}</span>
		<input type="email" name="email" autocomplete="username" required bind:value={email} />
	</label>
	<label class="admin-auth-field">
			<span>{t('auth.password')}</span>
		<input type="password" name="password" autocomplete="current-password" required bind:value={password} />
	</label>
	{#if error}
		<p class="admin-auth-error" role="alert">{error}</p>
	{/if}
	<button class="admin-auth-submit" type="submit" disabled={busy}>
		{busy ? t('auth.loggingIn') : t('auth.logIn')}
	</button>
</form>

<p class="admin-auth-link">
	<a href="/admin/forgot-password">{t('auth.forgotPassword')}</a>
</p>
