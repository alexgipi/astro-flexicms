<script lang="ts">
    let {
        i18n,
    }: {
        i18n?: {
            language: string;
            fallbackLanguage: string;
        };
    } = $props();
</script>

<p class="settings-menu-info">
        Custom settings item (admin language: {i18n?.language ?? "?"}, fallback:
        {i18n?.fallbackLanguage ?? "?"})
</p>

<style>
    .settings-menu-info {
        margin: 0;
        padding: 6px 10px;
        border-bottom: 1px solid var(--admin-border);
        color: var(--admin-fg-muted);
        font-size: 12px;
        line-height: 1.4;
    }
</style>
