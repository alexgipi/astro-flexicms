<script lang="ts">
    import {
        autoUpdate,
        computePosition,
        flip,
        offset,
        shift,
    } from "@floating-ui/dom";
    import { getTranslation } from "../../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import { importMap } from "@flexicms/import-map";

    let {
        settingsMenu = undefined,
        i18n,
    }: {
        settingsMenu?: string | string[];
        i18n: AdminI18nClientConfig;
    } = $props();

    const { t } = getTranslation();

    const menuComponents = $derived(
        Array.isArray(settingsMenu)
            ? settingsMenu
            : settingsMenu
              ? [settingsMenu]
              : [],
    );

    let open = $state(false);
    let positioned = $state(false);
    let triggerElement = $state<HTMLButtonElement>();
    let panelElement = $state<HTMLDivElement>();
    let wrapperElement = $state<HTMLDivElement>();

    function toggle() {
        open = !open;
        positioned = false;
    }

    function close(restoreFocus = true) {
        open = false;
        positioned = false;
        if (restoreFocus) triggerElement?.focus();
    }

    $effect(() => {
        if (!open) return;
        const reference = triggerElement;
        const floating = panelElement;
        if (!reference || !floating) return;
        // El sidebar es `position: sticky` y crea un stacking context que
        // atraparía el panel tras los campos del form; se portalea a <body>.
        document.body.appendChild(floating);
        return autoUpdate(reference, floating, () => {
            void computePosition(reference, floating, {
                placement: "top-start",
                strategy: "fixed",
                middleware: [
                    offset(6),
                    flip({ padding: 8 }),
                    shift({ padding: 8 }),
                ],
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
            if (!(event.target instanceof Node)) return;
            if (wrapperElement?.contains(event.target)) return;
            // El panel vive portaleado en <body>; también cuenta como "dentro".
            if (panelElement?.contains(event.target)) return;
            close(false);
        };
        const onWindowKeydown = (event: KeyboardEvent) => {
            if (event.key === "Escape") close(true);
        };
        document.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("keydown", onWindowKeydown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            window.removeEventListener("keydown", onWindowKeydown);
        };
    });
</script>

{#if menuComponents.length > 0}
    <div
        class="popup settings-menu-button"
        id="settings-menu"
        bind:this={wrapperElement}
    >
        <div class="popup__trigger-wrap">
            <button
                bind:this={triggerElement}
                aria-label={t("account.settingsTitle")}
                aria-haspopup="true"
                aria-expanded={open}
                class="popup-button popup-button--default popup-button--background"
                tabindex="0"
                type="button"
                onclick={toggle}
            >
                <div aria-label="Menu" class="gear">
                    <svg
                        class="icon icon--gear"
                        fill="none"
                        height="20"
                        viewBox="0 0 20 20"
                        width="20"
                        xmlns="http://www.w3.org/2000/svg"
                    >
                        <path
                            d="M9.33337 8.84671L6.66671 4.22671M9.33337 11.1534L6.66671 15.7734M10 16.6667V15.3334M10 15.3334C12.9456 15.3334 15.3334 12.9456 15.3334 10C15.3334 7.05452 12.9456 4.66671 10 4.66671M10 15.3334C7.05452 15.3334 4.66671 12.9456 4.66671 10M10 3.33337V4.66671M10 4.66671C7.05452 4.66671 4.66671 7.05452 4.66671 10M11.3334 10H16.6667M11.3334 10C11.3334 10.7364 10.7364 11.3334 10 11.3334C9.26366 11.3334 8.66671 10.7364 8.66671 10C8.66671 9.26366 9.26366 8.66671 10 8.66671C10.7364 8.66671 11.3334 9.26366 11.3334 10ZM13.3334 15.7734L12.6667 14.62M13.3334 4.22671L12.6667 5.38004M3.33337 10H4.66671M15.7734 13.3334L14.62 12.6667M15.7734 6.66671L14.62 7.33337M4.22671 13.3334L5.38004 12.6667M4.22671 6.66671L5.38004 7.33337"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        ></path>
                    </svg>
                </div>
            </button>
        </div>

        {#if open}
            <div
                bind:this={panelElement}
                class="settings-menu-panel"
                class:positioned
            >
                {#each menuComponents as ref (ref)}
                    <svelte:component
                        this={(importMap as Record<string, any>)[ref]}
                        {i18n}
                        {close}
                    />
                {/each}
            </div>
        {/if}
    </div>
{/if}

<style>
    .settings-menu-panel {
        position: fixed;
        top: 0;
        left: 0;
        /* Por encima del header sticky del DocForm (z-index 1000) y por
           debajo del FormDrawer (z-index 1200). Vive en <body> mientras
           está abierto, así que compite en el stacking context raíz. */
        z-index: 1001;
        display: flex;
        flex-direction: column;
        min-width: 12rem;
        padding: 4px;
        border: 1px solid var(--admin-border);
        border-radius: 6px;
        background: var(--admin-bg);
        box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
        visibility: hidden;
    }

    .settings-menu-panel.positioned {
        visibility: visible;
    }
</style>
