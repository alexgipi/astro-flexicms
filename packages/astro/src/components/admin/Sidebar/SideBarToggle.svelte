<script lang="ts">
    import { NAV_OPEN_KEY } from "@flexicms/core/preferences";
    import { onMount } from "svelte";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import {
        NAV_COMPACT_MEDIA_QUERY,
        NAV_OPEN_CHANGE_EVENT,
        syncAdminNavShell,
    } from "../../../lib/admin-nav-shell";

    let {
        navOpen = $bindable(true),
        i18n,
        variant = "wrapper",
    }: {
        navOpen?: boolean;
        i18n: AdminI18nClientConfig;
        variant?: "wrapper" | "header";
    } = $props();

    const translation = provideTranslation(i18n);
    const { t } = translation;

    // El drawer también puede cerrarse desde el backdrop; mantenemos el icono
    // del toggle sincronizado con el estado del shell.
    $effect(() => {
        const handler = (event: Event) => {
            const open = (event as CustomEvent<{ open: boolean }>).detail?.open;
            if (typeof open !== "boolean" || open === navOpen) return;
            navOpen = open;
        };
        document.addEventListener(NAV_OPEN_CHANGE_EVENT, handler);
        return () =>
            document.removeEventListener(NAV_OPEN_CHANGE_EVENT, handler);
    });

    function persist() {
        fetch("/api/admin/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                key: NAV_OPEN_KEY,
                value: navOpen,
            }),
        }).catch(() => {
            // sin persistencia si la petición falla
        });
    }

    function toggleNav() {
        navOpen = !navOpen;
        syncAdminNavShell(navOpen);
        document.dispatchEvent(
            new CustomEvent(NAV_OPEN_CHANGE_EVENT, {
                detail: { open: navOpen },
            }),
        );
        persist();
    }

    onMount(() => {
        if (
            typeof window === "undefined" ||
            typeof window.matchMedia !== "function"
        ) {
            return;
        }
        const compact = window.matchMedia(NAV_COMPACT_MEDIA_QUERY);
        const closeIfCompact = () => {
            if (!compact.matches || !navOpen) return;
            navOpen = false;
            syncAdminNavShell(false);
            document.dispatchEvent(
                new CustomEvent(NAV_OPEN_CHANGE_EVENT, {
                    detail: { open: false },
                }),
            );
            persist();
        };
        closeIfCompact();
        compact.addEventListener("change", closeIfCompact);
        return () => compact.removeEventListener("change", closeIfCompact);
    });
</script>

<div
    class:nav-toggler-wrapper={variant === "wrapper"}
    class:admin-header-nav-toggler={variant === "header"}
>
    <div class="nav-toggler-container">
        <button
            class="nav-toggler"
            class:nav-toggler--is-open={navOpen}
            type="button"
            onclick={toggleNav}
            aria-label={navOpen
                ? t("general.collapseNavigation")
                : t("general.expandNavigation")}
            aria-expanded={navOpen}
            aria-controls="admin-sidebar-nav"
        >
            {#if navOpen}
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="lucide lucide-chevron-left"
                    aria-hidden="true"
                >
                    <path d="m15 18-6-6 6-6" />
                </svg>
            {:else}
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="lucide lucide-menu"
                    aria-hidden="true"
                >
                    <path d="M4 5h16" />
                    <path d="M4 12h16" />
                    <path d="M4 19h16" />
                </svg>
            {/if}
        </button>
    </div>
</div>

{#if variant === "wrapper" && navOpen}
    <button
        class="admin-sidebar-backdrop"
        type="button"
        aria-label={t("general.collapseNavigation")}
        onclick={toggleNav}
    ></button>
{/if}

<style>
    .nav-toggler-wrapper {
        z-index: var(--z-modal);
        height: 0;
        width: var(--gutter-h);
        justify-content: center;
        display: flex;
        position: sticky;
        top: 0;
        left: 0;
    }

    /* En escritorio manda el wrapper; el del header solo aparece en móvil. */
    .admin-header-nav-toggler {
        display: none;
        flex: 0 0 auto;
        align-items: center;
    }

    .nav-toggler-container {
        height: var(--app-header-height);
        align-items: center;
        display: flex;
    }

    .nav-toggler {
        display: grid;
        place-items: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: none;
        border-radius: 3px;
        background: var(--admin-bg);
        color: var(--admin-fg-muted);
        cursor: pointer;
        box-shadow: 0 0 0 1px var(--theme-elevation-150);
    }

    .nav-toggler:hover {
        border-color: var(--admin-accent);
        color: var(--admin-accent);
    }

    .nav-toggler svg {
        width: 16px;
        height: 16px;
    }

    /* El backdrop solo existe en móvil: en desktop la columna se colapsa
       con el grid y no debe oscurecerse el contenido. */
    .admin-sidebar-backdrop {
        display: none;
    }

    @media (max-width: 768px) {
        .nav-toggler-wrapper {
            display: none;
        }

        .admin-header-nav-toggler {
            display: flex;
            margin-right: calc(var(--base) / 2);
        }
    }

    @media (max-width: 720px) {
        .nav-toggler-wrapper {
            position: fixed;
            top: 0;
            left: 0;
            width: 44px;
            height: var(--app-header-height);
            z-index: 320;
        }

        .nav-toggler {
            position: static;
        }

        .admin-sidebar-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            /* Detrás del drawer (310) pero oscureciendo el contenido (breadcrumb 200). */
            z-index: 300;
            width: 100%;
            height: 100%;
            padding: 0;
            border: 0;
            background: rgb(0 0 0 / 40%);
            cursor: default;
        }
    }
</style>
