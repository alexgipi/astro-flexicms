<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import GraphicsLogo from '../graphics/GraphicsLogo.svelte';
	import { importMap } from '@flexicms/import-map';
	let { collection, redirect, i18n, graphicsLogo = undefined, beforeLogin = undefined, afterLogin = undefined, prefill = undefined }: { collection: string; redirect: string; i18n: AdminI18nClientConfig; graphicsLogo?: string; beforeLogin?: string | string[]; afterLogin?: string | string[]; prefill?: { email?: string; username?: string; password?: string } } = $props();
	const { t } = provideTranslation(i18n);
	const usernameMode = prefill !== undefined && !prefill.email && Boolean(prefill.username);
	let email = $state(prefill?.email ?? '');
	let username = $state(prefill?.username ?? '');
	let password = $state(prefill?.password ?? '');
	let error = $state<string | null>(null);
	let busy = $state(false);

	const beforeComponents = $derived(
		Array.isArray(beforeLogin) ? beforeLogin : beforeLogin ? [beforeLogin] : [],
	);
	const afterComponents = $derived(
		Array.isArray(afterLogin) ? afterLogin : afterLogin ? [afterLogin] : [],
	);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		busy = true;
		try {
			const credentials = usernameMode ? { username, password } : { email, password };
			const res = await fetch(`/api/${collection}/login`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(credentials),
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

<div class="login__brand">
	<GraphicsLogo {graphicsLogo} />
</div>

{#each beforeComponents as ref (ref)}
	{@const BeforeComponent = (importMap as Record<string, any>)[ref]}
	{#if BeforeComponent}
		<BeforeComponent />
	{/if}
{/each}

<form class="admin-auth-form form login-form" onsubmit={onSubmit}>
	<div class="form__fields">
		{#if usernameMode}
			<label class="admin-auth-field">
				<span>{t('auth.username')}<span class="required">*</span></span>
				<input type="text" name="username" autocomplete="username" required bind:value={username} />
			</label>
		{:else}
			<label class="admin-auth-field">
				<span>{t('auth.email')}<span class="required">*</span></span>
				<input type="email" name="email" autocomplete="username" required bind:value={email} />
			</label>
		{/if}

		<label class="admin-auth-field">
			<span>{t('auth.password')}<span class="required">*</span></span>
			<input type="password" name="password" autocomplete="current-password" required bind:value={password} />
		</label>
	</div>

	<p class="admin-auth-link">
		<a href="/admin/forgot-password">{t('auth.forgotPassword')}</a>
	</p>

	{#if error}
		<p class="admin-auth-error" role="alert">{error}</p>
	{/if}

	<div class="form__submit">
		<button class="btn btn--icon-style-without-border btn--size-large btn--withoutPopup btn--primary" type="submit" disabled={busy}>
			{busy ? t('auth.loggingIn') : t('auth.logIn')}
		</button>
	</div>
</form>

{#each afterComponents as ref (ref)}
	{@const AfterComponent = (importMap as Record<string, any>)[ref]}
	{#if AfterComponent}
		<AfterComponent />
	{/if}
{/each}
