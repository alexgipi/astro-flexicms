<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import {
		ADMIN_THEME_KEY,
		DEFAULT_ADMIN_THEME_PREFERENCE,
		normalizeAdminThemePreference,
		type AdminThemePreference,
	} from '@flexicms/core/preferences';
	import LanguageSelector from './LanguageSelector.svelte';
	import RadioField from './RadioField.svelte';

	let {
		i18n,
		initialTheme = DEFAULT_ADMIN_THEME_PREFERENCE,
	}: { i18n: AdminI18nClientConfig; initialTheme?: string } = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;
	let theme = $state<AdminThemePreference>(
		normalizeAdminThemePreference(initialTheme),
	);

	function applyThemePreference(preference: AdminThemePreference) {
		const root = document.documentElement;
		root.setAttribute('data-theme-preference', preference);
		if (preference === 'automatic') {
			const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)')?.matches
				? 'dark'
				: 'light';
			root.setAttribute('data-theme', systemTheme);
		} else {
			root.setAttribute('data-theme', preference);
		}
	}

	function handleThemeChange(value: string) {
		const preference = normalizeAdminThemePreference(value);
		theme = preference;
		applyThemePreference(preference);
		void fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: ADMIN_THEME_KEY, value: preference }),
		}).catch(() => {
			// Se conserva el valor local aunque la persistencia falle.
		});
	}

	const themeOptions = $derived([
		{ label: t('account.themeAutomatic'), value: 'automatic' },
		{ label: t('account.themeLight'), value: 'light' },
		{ label: t('account.themeDark'), value: 'dark' },
	]);
</script>

<section class="account-settings gutter--left gutter--right" aria-labelledby="account-settings-heading">
	<h2 id="account-settings-heading">{t('account.settingsTitle')}</h2>
	<div class="account-settings-field">
		<label class="account-settings-label">{t('general.language')}</label>
		<LanguageSelector {i18n} />
	</div>
	<div class="account-settings-field">
		<span class="account-settings-label">{t('account.adminTheme')}</span>
		<RadioField
			options={themeOptions}
			bind:value={theme}
			oninput={handleThemeChange}
			name="flexicms-admin-theme"
		/>
	</div>
</section>

<style>
	.account-settings {
		padding-block: var(--admin-space-4);
		border-top: 1px solid var(--admin-border);
	}

	.account-settings h2 {
		margin: 0 0 var(--admin-space-3);
		font-size: 1.25rem;
	}

	.account-settings-field {
		display: grid;
		gap: var(--admin-space-2);
		margin-bottom: var(--admin-space-3);
	}

	.account-settings-label {
		font-size: 0.875rem;
	}
</style>
