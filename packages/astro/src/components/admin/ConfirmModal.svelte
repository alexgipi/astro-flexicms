<script lang="ts">
    import { getTranslation } from '../../svelte-i18n.svelte';
    const { t } = getTranslation();
    let {
        open = false,
        title = '',
        message = '',
        checkboxLabel = null,
        checked = $bindable(false),
        onCancel = () => {},
        onConfirm = () => {},
    }: {
        open?: boolean;
        title?: string;
        message?: string;
        checkboxLabel?: string | null;
        checked?: boolean;
        onCancel?: () => void;
        onConfirm?: () => void;
    } = $props();
</script>

{#if open}
    <div class="delete-modal-overlay" role="dialog" aria-modal="true">
        <div class="delete-modal">
            <h2>{title}</h2>
            <p>{message}</p>
            {#if checkboxLabel}
                <label><input type="checkbox" bind:checked={checked} /> {checkboxLabel}</label>
            {/if}
            <div class="delete-modal-actions">
                <button type="button" onclick={onCancel}>{t('general.cancel')}</button>
                <button type="button" onclick={onConfirm}>{t('general.confirm')}</button>
            </div>
        </div>
    </div>
{/if}

<style>
    .delete-modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
    .delete-modal { background: var(--admin-bg, #fff); color: var(--admin-fg, #111); padding: 1.5rem; border-radius: 8px; min-width: 320px; box-shadow: 0 10px 30px rgba(0,0,0,0.2); }
    .delete-modal h2 { margin: 0 0 0.75rem; }
    .delete-modal p { margin: 0 0 1rem; }
    .delete-modal label { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 1rem; }
    .delete-modal-actions { display: flex; justify-content: flex-end; gap: 0.5rem; }
    .delete-modal-actions button { padding: 0.5rem 1rem; border-radius: 6px; border: 1px solid var(--admin-border, #ccc); background: var(--admin-bg-subtle, #f3f3f3); color: var(--admin-fg, #111); cursor: pointer; }
    .delete-modal-actions button:last-child { background: var(--admin-accent, #2563eb); color: #fff; border-color: var(--admin-accent, #2563eb); }
</style>
