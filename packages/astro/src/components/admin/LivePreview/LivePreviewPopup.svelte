<script lang="ts">
    import {
        autoUpdate,
        computePosition,
        flip,
        offset,
        shift,
    } from "@floating-ui/dom";
    import type { Snippet } from "svelte";

    let {
        label,
        children,
    }: {
        label: string;
        children: Snippet<[{ close: () => void }]>;
    } = $props();

    let open = $state(false);
    let positioned = $state(false);
    let triggerElement = $state<HTMLButtonElement>();
    let panelElement = $state<HTMLDivElement>();
    let wrapperElement = $state<HTMLDivElement>();

    function close(restoreFocus = false) {
        open = false;
        positioned = false;
        if (restoreFocus) triggerElement?.focus();
    }

    $effect(() => {
        if (!open) return;
        const reference = triggerElement;
        const floating = panelElement;
        if (!reference || !floating) return;
        // El panel se porta al body: la toolbar vive dentro de un panel sticky
        // con overflow: hidden, que recortaría un dropdown position: fixed.
        document.body.appendChild(floating);
        return autoUpdate(reference, floating, () => {
            void computePosition(reference, floating, {
                placement: "bottom-start",
                strategy: "fixed",
                middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
            }).then(({ x, y }) => {
                floating.style.left = `${x}px`;
                floating.style.top = `${y}px`;
                positioned = true;
            });
        });
    });

    $effect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (wrapperElement?.contains(target ?? null)) return;
            if (panelElement?.contains(target ?? null)) return;
            close();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.stopPropagation();
                close(true);
            }
        };
        document.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            window.removeEventListener("keydown", onKeyDown);
        };
    });
</script>

<div class="popup live-preview-popup" bind:this={wrapperElement}>
    <div class="popup__trigger-wrap">
        <button
            bind:this={triggerElement}
            aria-expanded={open}
            aria-haspopup="true"
            class="popup-button popup-button--default popup-button--background"
            tabindex="0"
            type="button"
            onclick={() => (open = !open)}
        >
            <span>{label}</span>
            <svg class="icon icon--chevron live-preview-toolbar-controls__chevron" height="100%" viewBox="0 0 20 20" width="100%" xmlns="http://www.w3.org/2000/svg"><path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path></svg>
        </button>
    </div>
    {#if open}
        <div
            bind:this={panelElement}
            class="live-preview-popup__panel"
            class:positioned
            role="menu"
        >
            {@render children({ close: () => close() })}
        </div>
    {/if}
</div>

<style>
    .live-preview-popup {
        height: var(--base);
        background: none;
        border: none;
    }

    .live-preview-popup__panel {
        position: fixed;
        z-index: var(--z-popup);
        visibility: hidden;
        min-width: 140px;
        padding: calc(var(--base) / 4);
        background: var(--theme-bg);
        color: var(--theme-text);
        border: 1px solid var(--theme-elevation-100);
        border-radius: 2px;
        box-shadow: 0 2px 8px rgb(0 0 0 / 20%);
    }

    .live-preview-popup__panel.positioned {
        visibility: visible;
    }

    /* Las opciones las renderiza el componente padre mediante un snippet. */
    :global(.live-preview-popup__option) {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: calc(var(--base) / 2);
        width: 100%;
        padding: calc(var(--base) / 4) calc(var(--base) / 2);
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-size: small;
        text-align: left;
        cursor: pointer;
    }

    :global(.live-preview-popup__option:hover),
    :global(.live-preview-popup__option[aria-checked="true"]) {
        background: var(--theme-elevation-100);
    }

    :global(.live-preview-popup__title) {
        padding: calc(var(--base) / 4) calc(var(--base) / 2);
        color: var(--theme-elevation-500);
        font-size: x-small;
        text-transform: uppercase;
    }
</style>
