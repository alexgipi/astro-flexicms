<script lang="ts">
    /**
     * live-preview Fase 0: botón que abre/cierra el panel de Live Preview en la
     * barra de acciones del DocForm. El estado `open` es `$bindable` para que
     * la isla dueña (DocForm) pinte la clase de layout `collection-edit--is-live-previewing`.
     */
    let {
        open = $bindable(false),
        label,
        exitLabel,
        onToggle = undefined,
    }: {
        open?: boolean;
        /** Title/aria-label en reposo ("Live Preview"). */
        label: string;
        /** Title/aria-label con el panel abierto ("Exit Live Preview"). */
        exitLabel: string;
        /** Persistencia de la preferencia (DocForm → /api/admin/preferences). */
        onToggle?: (open: boolean) => void;
    } = $props();

    const activeLabel = $derived(open ? exitLabel : label);

    function toggle() {
        open = !open;
        onToggle?.(open);
    }
</script>

<button
    aria-label={activeLabel}
    aria-pressed={open}
    class="live-preview-toggler"
    class:live-preview-toggler--active={open}
    id="live-preview-toggler"
    title={activeLabel}
    type="button"
    onclick={toggle}
>
    {#if open}
        <svg class="icon icon--eye" viewBox="0 0 16 12" xmlns="http://www.w3.org/2000/svg"><path class="stroke" d="M2 11.5L4.35141 9.51035M15 0.5L12.6486 2.48965M10.915 6.64887C10.6493 7.64011 9.78959 8.38832 8.7408 8.48855M10.4085 4.38511C9.94992 3.84369 9.2651 3.5 8.5 3.5C7.11929 3.5 6 4.61929 6 6C6 6.61561 6.22251 7.17926 6.59149 7.61489M10.4085 4.38511L6.59149 7.61489M10.4085 4.38511L12.6486 2.48965M6.59149 7.61489L4.35141 9.51035M14.1292 3.92915C15.0431 5.02085 15.5 6 15.5 6C15.5 6 13.1667 11 8.5 11C7.67995 11 6.93195 10.8456 6.256 10.5911M4.35141 9.51035C2.45047 8.03672 1.5 6 1.5 6C1.5 6 3.83333 1 8.5 1C10.1882 1 11.5711 1.65437 12.6486 2.48965"></path></svg>
    {:else}
        <svg class="icon icon--eye" viewBox="0 0 16 12" xmlns="http://www.w3.org/2000/svg"><circle class="stroke" cx="8.5" cy="6" r="2.5"></circle><path class="stroke" d="M8.5 1C3.83333 1 1.5 6 1.5 6C1.5 6 3.83333 11 8.5 11C13.1667 11 15.5 6 15.5 6C15.5 6 13.1667 1 8.5 1Z"></path></svg>
    {/if}
</button>
