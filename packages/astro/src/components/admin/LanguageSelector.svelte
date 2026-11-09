<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import { getLanguageName } from '@flexicms/translations';
	import type { AdminI18nClientConfig } from '../../i18n';
	import type { TranslationKey } from '@flexicms/translations';

	let { i18n }: { i18n: AdminI18nClientConfig } = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;
	const languageLabel: TranslationKey = 'general.language';

	function onChange(event: Event) {
		translation.i18n.setLanguage((event.currentTarget as HTMLSelectElement).value);
	}
</script>

<label class="admin-language-selector">
	<span class="visually-hidden">{t(languageLabel)}</span>
	<select aria-label={t(languageLabel)} value={translation.i18n.language} onchange={onChange}>
		{#if !translation.i18n.languages.some((language) => language.code === translation.i18n.language)}
			<option value={translation.i18n.language} disabled>{getLanguageName(translation.i18n.language)}</option>
		{/if}
		{#each translation.i18n.languages as language (language.code)}
			<option value={language.code}>{language.name}</option>
		{/each}
	</select>
</label>

<style>
	.admin-language-selector select {
		max-width: 10rem;
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font: inherit;
	}
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
