<script lang="ts">
	import type { DocumentLockState } from '@flexicms/core/locks';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { takeOverLock } from '../../locks-client';

	let {
		lockState = null,
		label = '',
		listURL = '/admin',
		endpoint = '',
		readOnly = false,
		lost = false,
		onReadOnly = () => {},
		onTakeOver = () => {},
	}: {
		lockState?: DocumentLockState | null;
		label?: string;
		listURL?: string;
		endpoint?: string;
		readOnly?: boolean;
		lost?: boolean;
		onReadOnly?: () => void;
		onTakeOver?: () => void;
	} = $props();

	const { t } = getTranslation();
	let visible = $state(true);
	let busy = $state(false);
	const foreign = $derived(Boolean(lockState?.enabled && lockState.lock && !lockState.ownedByMe));

	async function takeOver() {
		busy = true;
		const result = await takeOverLock(endpoint);
		busy = false;
		if (!result.ok) return;
		onTakeOver();
		// Recarga para que el SSR vuelva a resolver el lock con el nuevo dueño.
		window.location.reload();
	}
</script>

{#if lost}
	<div class="lock-banner lock-banner--lost" role="alert">
		<svg class="icon icon--lock" width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5.5 8.5V6.5a4.5 4.5 0 0 1 9 0v2M4.5 8.5h11v8h-11z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
		<p>{t('form.lockLost')}</p>
	</div>
{:else if foreign && visible}
	<div class="lock-banner" role="alert">
		<svg class="icon icon--lock" width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5.5 8.5V6.5a4.5 4.5 0 0 1 9 0v2M4.5 8.5h11v8h-11z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
		<p>{t('form.lockedBy', { label, user: lockState?.lock?.user ?? '' })}</p>
		<div class="lock-banner__actions">
			<button type="button" class="admin-docform-secondary" onclick={() => { onReadOnly(); visible = false; }}>
				{t('form.viewReadOnly')}
			</button>
			<button type="button" class="admin-docform-secondary" onclick={() => void takeOver()} disabled={busy}>
				{t('form.takeOver')}
			</button>
			<button type="button" class="admin-docform-secondary" onclick={() => window.location.assign(listURL)}>
				{t('form.returnToDashboard')}
			</button>
		</div>
	</div>
{:else if readOnly && lockState?.enabled}
	<div class="lock-banner lock-banner--readonly" role="status">
		<p>{t('form.lockedReadOnly', { label })}</p>
	</div>
{/if}

<style>
	.lock-banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin-bottom: 1rem;
		padding: 0.875rem 1rem;
		border: 1px solid var(--flexicms-border, #d4d4d8);
		border-left: 4px solid var(--admin-accent);
		border-radius: 0.375rem;
		background: var(--admin-bg-subtle);
	}
	.lock-banner p { margin: 0; flex: 1 1 16rem; }
	.lock-banner__actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
	.lock-banner--lost { border-left-color: var(--theme-error-600); }
	.lock-banner--readonly { border-left-color: var(--theme-elevation-450); }
</style>
