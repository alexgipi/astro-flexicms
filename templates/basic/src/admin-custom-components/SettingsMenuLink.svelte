<script lang="ts">
    let {
        close,
    }: {
        close?: (restoreFocus?: boolean) => void;
    } = $props();
</script>

<a
    class="settings-menu-link"
    href="/admin/account"
    onclick={() => close?.()}
>
    Account
</a>

<style>
    .settings-menu-link {
        display: block;
        padding: 6px 10px;
        border-radius: var(--admin-radius-sm);
        color: var(--admin-fg);
        font-size: 13px;
        line-height: 1.4;
        text-decoration: none;
    }

    .settings-menu-link:hover,
    .settings-menu-link:focus-visible {
        background: #f3f4f6;
        text-decoration: underline;
    }
</style>
