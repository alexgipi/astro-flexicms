<script lang="ts">
    import type { LivePreviewBreakpoint } from "@flexicms/core/flexi/types";
    import { getTranslation } from "../../../svelte-i18n.svelte";
    import LivePreviewPopup from "./LivePreviewPopup.svelte";

    const { t } = getTranslation();

    let {
        open = $bindable(false),
        url = null,
        breakpoints = [],
        onPopupOpen = undefined,
        onFrameLoad = undefined,
    }: {
        open?: boolean;
        /** URL del iframe y del enlace "open in new window" (la misma). */
        url?: string | null;
        /** Breakpoints efectivos de la config root→entity. */
        breakpoints?: LivePreviewBreakpoint[];
        /** Notifica al DocForm la ventana abierta (null si el bloqueador la impidió). */
        onPopupOpen?: (popup: Window | null) => void;
        /** Entrega el contentWindow del iframe al emisor de postMessage del Admin. */
        onFrameLoad?: (frame: HTMLIFrameElement) => void;
    } = $props();

    let iframe: HTMLIFrameElement;
    let iframeWidth = $state(0);
    let iframeHeight = $state(0);

    /** 'responsive' | 'custom' | nombre del breakpoint configurado. */
    let selectedBreakpoint = $state("responsive");
    let customWidth = $state<number | null>(null);
    let customHeight = $state<number | null>(null);
    let zoom = $state(100);
    const zoomLevels = [25, 50, 75, 100, 125, 150, 200];

    const frameUrl = $derived(url ?? "");
    const activeLabel = $derived(
        selectedBreakpoint === "responsive"
            ? t("form.livePreviewResponsive")
            : selectedBreakpoint === "custom"
                ? t("form.livePreviewCustom")
                : breakpoints.find((bp) => bp.name === selectedBreakpoint)?.label ??
                  t("form.livePreviewCustom"),
    );

    function setResponsive() {
        selectedBreakpoint = "responsive";
        customWidth = null;
        customHeight = null;
    }

    function setBreakpoint(breakpoint: LivePreviewBreakpoint) {
        selectedBreakpoint = breakpoint.name;
        customWidth = breakpoint.width;
        customHeight = breakpoint.height;
    }

    function setCustom(width: number, height: number) {
        selectedBreakpoint = "custom";
        customWidth = width;
        customHeight = height;
    }

    function onWidthInput(event: Event) {
        const value = Number((event.currentTarget as HTMLInputElement).value);
        if (!Number.isFinite(value) || value <= 0) return;
        setCustom(value, customHeight ?? iframeHeight);
    }

    function onHeightInput(event: Event) {
        const value = Number((event.currentTarget as HTMLInputElement).value);
        if (!Number.isFinite(value) || value <= 0) return;
        setCustom(customWidth ?? iframeWidth, value);
    }

    function handleOpenExternal(event: MouseEvent) {
        if (!frameUrl) return;

        const left = window.screenX + (window.outerWidth - iframeWidth) / 2;
        const top = window.screenY + (window.outerHeight - iframeHeight) / 2;

        const popup = window.open(
            frameUrl,
            "flexicms-live-preview",
            `width=${iframeWidth},height=${iframeHeight},left=${left},top=${top}`,
        );

        // Si el bloqueador impide la ventana, se conserva el fallback del <a target="_blank">.
        if (!popup) return;
        event.preventDefault();
        onPopupOpen?.(popup);
    }

    // La URL es reactiva: si el emisor re-resuelve y cambia, el iframe navega
    // solo con el binding del `src`. El Admin nunca fuerza un reload: en el modo
    // server-side la página del iframe se refresca a sí misma con la receta
    // `isDocumentEvent` (parity con Payload: RefreshRouteOnSave vive en el
    // consumidor).
</script>

<div
    class="live-preview-window"
    class:live-preview-window--is-live-previewing={open}
>
    <div class="live-preview-window__wrapper">
        <div class="live-preview-toolbar live-preview-toolbar--static">
            <div class="live-preview-toolbar-controls">
                <LivePreviewPopup label={activeLabel}>
                    {#snippet children({ close })}
                        <div class="live-preview-popup__title">{t("form.livePreviewBreakpoints")}</div>
                        <button
                            aria-checked={selectedBreakpoint === "responsive"}
                            class="live-preview-popup__option"
                            role="menuitemradio"
                            type="button"
                            onclick={() => {
                                setResponsive();
                                close();
                            }}
                        >
                            <span>{t("form.livePreviewResponsive")}</span>
                            <span>100% × 100%</span>
                        </button>
                        {#each breakpoints as breakpoint (breakpoint.name)}
                            <button
                                aria-checked={selectedBreakpoint === breakpoint.name}
                                class="live-preview-popup__option"
                                role="menuitemradio"
                                type="button"
                                onclick={() => {
                                    setBreakpoint(breakpoint);
                                    close();
                                }}
                            >
                                <span>{breakpoint.label}</span>
                                <span>{breakpoint.width} × {breakpoint.height}</span>
                            </button>
                        {/each}
                        {#if selectedBreakpoint === "custom"}
                            <button
                                aria-checked="true"
                                class="live-preview-popup__option"
                                role="menuitemradio"
                                type="button"
                                onclick={close}
                            >
                                <span>{t("form.livePreviewCustom")}</span>
                                <span>{customWidth ?? iframeWidth} × {customHeight ?? iframeHeight}</span>
                            </button>
                        {/if}
                    {/snippet}
                </LivePreviewPopup>

                <div class="live-preview-toolbar-controls__device-size">
                    <input
                        aria-label="Width"
                        class="toolbar-input"
                        class:toolbar-input--loading={!iframeWidth}
                        min="1"
                        step="1"
                        type="number"
                        value={customWidth ?? (iframeWidth || "")}
                        name="live-preview-width"
                        oninput={onWidthInput}
                    />

                    <span class="live-preview-toolbar-controls__size-divider">
                        <svg class="icon icon--x" height="20" viewBox="0 0 20 20" width="20" xmlns="http://www.w3.org/2000/svg"><path class="stroke" d="M14 6L6 14M6 6L14 14" stroke-linecap="square"></path></svg>
                    </span>

                    <input
                        aria-label="Height"
                        class="toolbar-input"
                        class:toolbar-input--loading={!iframeHeight}
                        min="1"
                        step="1"
                        type="number"
                        value={customHeight ?? (iframeHeight || "")}
                        name="live-preview-height"
                        oninput={onHeightInput}
                    />
                </div>

                <LivePreviewPopup label={`${zoom}%`}>
                    {#snippet children({ close })}
                        <div class="live-preview-popup__title">{t("form.livePreviewZoom")}</div>
                        {#each zoomLevels as level (level)}
                            <button
                                aria-checked={zoom === level}
                                class="live-preview-popup__option"
                                role="menuitemradio"
                                type="button"
                                onclick={() => {
                                    zoom = level;
                                    close();
                                }}
                            >
                                <span>{level}%</span>
                            </button>
                        {/each}
                    {/snippet}
                </LivePreviewPopup>

                <a
                    aria-label={t("form.livePreviewOpenWindow")}
                    class="live-preview-toolbar-controls__external"
                    href={frameUrl || "#"}
                    rel="noopener noreferrer"
                    target="_blank"
                    title={t("form.livePreviewOpenWindow")}
                    onclick={handleOpenExternal}
                >
                    <svg class="icon icon--externalLink" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path class="stroke" d="M16 10.6667V14.6667C16 15.0203 15.8595 15.3594 15.6095 15.6095C15.3594 15.8595 15.0203 16 14.6667 16H5.33333C4.97971 16 4.64057 15.8595 4.39052 15.6095C4.14048 15.3594 4 15.0203 4 14.6667V5.33333C4 4.97971 4.64057 4.39052 4.39052 4.39052C4.64057 4.14048 4.97971 4 5.33333 4H9.33333M16 4L10 10M16 4H12M16 4V8" stroke-linecap="square"></path></svg>
                </a>
            </div>
        </div>
        <div class="live-preview-window__main">
            <div style="height: 100%; width: 100%;">
                <div
                    style="height: 100%; margin: 0px; transform: translate3d(0px, 0px, 0px); width: 100%;"
                >
                    <div
                        class="iframe-loader__container"
                        style:width={customWidth === null ? "100%" : `${customWidth}px`}
                        style:height={customHeight === null ? "100%" : `${customHeight}px`}
                    >
                        {#if frameUrl}
                            <iframe
                                bind:this={iframe}
                                bind:clientWidth={iframeWidth}
                                bind:clientHeight={iframeHeight}
                                onload={() => onFrameLoad?.(iframe)}
                                title="Live Preview"
                                class="iframe-loader__iframe"
                                id="live-preview-iframe"
                                sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-modals allow-downloads"
                                src={frameUrl}
                                style:transform={`scale(${zoom / 100})`}
                            >
                            </iframe>
                        {/if}
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>

<style>
    .live-preview-window {
        background-color: var(--theme-bg);
        width: 60%;
        top: var(--doc-controls-height);
        height: calc(100vh - var(--doc-controls-height));
        flex-grow: 0;
        flex-shrink: 0;
        display: none;
        position: sticky;
        overflow: hidden;
    }

    .live-preview-window--is-live-previewing {
        display: block;
    }

    .live-preview-window__wrapper {
        flex-direction: column;
        justify-content: flex-start;
        height: 100%;
        display: flex;
    }

    .live-preview-toolbar {
        background-color: var(--theme-bg);
        color: var(--theme-text);
        height: calc(var(--base) * 1.75);
        flex-shrink: 0;
        align-items: center;
        display: flex;
    }

    .live-preview-toolbar--static {
        border-bottom: 1px solid var(--theme-elevation-100);
        justify-content: center;
        width: 100%;
        position: relative;
    }

    .live-preview-toolbar-controls {
        align-items: center;
        gap: calc(var(--base) / 3);
        display: flex;
    }

    .live-preview-toolbar-controls .popup-button {
        align-items: center;
        display: flex;
    }

    .icon--chevron {
        height: var(--base);
        width: var(--base);
    }

    .icon--chevron .stroke {
        fill: none;
        stroke: currentColor;
        stroke-width: 1px;
        vector-effect: non-scaling-stroke;
    }

    .icon--x .stroke {
        stroke: currentColor;
        stroke-width: 1px;
    }

    .live-preview-toolbar-controls__device-size {
        align-items: center;
        display: flex;
    }

    .toolbar-input {
        width: 50px;
        height: var(--base);
        border: 1px solid var(--theme-elevation-200);
        background: var(--theme-elevation-100);
        border-radius: 2px;
        align-items: center;
        font-size: small;
        display: flex;
    }

    .live-preview-toolbar-controls__external {
        width: var(--base);
        height: var(--base);
        flex-shrink: 0;
        justify-content: center;
        align-items: center;
        padding: 6px 0;
        display: flex;
    }

    .live-preview-window__main {
        flex-grow: 1;
        width: 100%;
        height: 100%;
        overflow: auto;
    }

    .iframe-loader__container {
        flex: 1;
        min-height: 0;
        position: relative;
    }

    .iframe-loader__iframe {
        transform-origin: 0 0;
        background-color: #fff;
        border: 0;
        width: 100%;
        height: 100%;
    }

    .toolbar-input--loading {
        color: transparent;
        pointer-events: none;
        background: linear-gradient(
            90deg,
            var(--theme-elevation-100) 25%,
            var(--theme-elevation-200) 50%,
            var(--theme-elevation-100) 75%
        );
        background-size: 200% 100%;
        animation: toolbar-input-loading 1.5s ease-in-out infinite;
    }

    @keyframes toolbar-input-loading {
        from {
            background-position: 100% 0;
        }
        to {
            background-position: -100% 0;
        }
    }
</style>
