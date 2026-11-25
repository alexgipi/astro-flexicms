<script>
    const { defaultCollections, defaultGlobals, groupedSections } = $props();
</script>

<div class="custom-nav">
    Nav component works

    <pre>
        {JSON.stringify(defaultCollections, null, 2)}
    </pre>

    <pre>
        {JSON.stringify(defaultGlobals, null, 2)}
    </pre>

    <pre>
        {JSON.stringify(groupedSections, null, 2)}
    </pre>
</div>

<style>
    .custom-nav {
        height: 100%;
        padding: 56px 16px 40px;
        border-right: 1px solid var(--theme-elevation-100);
        overflow-y: auto;
        white-space: nowrap;
    }
</style>
