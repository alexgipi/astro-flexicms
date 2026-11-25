<script lang="ts">
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	let { label, i18n }: { label?: string; i18n: AdminI18nClientConfig } = $props();
	const { t } = provideTranslation(i18n);
</script>

<a
    class="nav__log-out"
    href="/admin/logout"
    data-astro-prefetch="false"
    aria-label={label ?? t('general.logOut')}
    title={label ?? t('general.logOut')}
    tabindex={0}
>
	<!-- {label ?? t('general.logOut')} -->
	<svg class="icon icon--logout" fill="none" height="20" viewBox="0 0 20 20" width="20" xmlns="http://www.w3.org/2000/svg">
	    <path class="stroke" d="M12 16H14.6667C15.0203 16 15.3594 15.8595 15.6095 15.6095C15.8595 15.3594 16 15.0203 16 14.6667V5.33333C16 4.97971 15.8595 4.64057 15.6095 4.39052C15.3594 4.14048 15.0203 4 14.6667 4H12M7.33333 13.3333L4 10M4 10L7.33333 6.66667M4 10H12" stroke-linecap="square"></path>
	</svg>
</a>

<style>

	.icon--logout {
        width: 1.53846rem;
        height: 1.53846rem;
	}

	.icon--logout .stroke {
        stroke: currentColor;
        stroke-width: 2px;
	}
</style>
