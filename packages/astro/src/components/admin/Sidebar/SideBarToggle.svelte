<script lang="ts">
    import { NAV_OPEN_KEY } from "@flexicms/core/preferences";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../../i18n";

    let {
        navOpen = $bindable(true),
        i18n,
    }: {
        navOpen?: boolean;
        i18n: AdminI18nClientConfig;
    } = $props();

    const translation = provideTranslation(i18n);
    const { t } = translation;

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

        const adminShell = document.querySelector<HTMLElement>(".admin-shell");
        const sidebarNav = document.querySelector<HTMLElement>(".sidebar-nav");
        adminShell?.style.setProperty(
            "--admin-sidebar-current-width",
            navOpen ? "var(--admin-sidebar-width)" : "0px",
        );

        if(navOpen){
          adminShell?.classList.add("template-default--nav-open")
          sidebarNav?.classList.add("sidebar-nav--open")
        } else {
          adminShell?.classList.remove("template-default--nav-open");
          sidebarNav?.classList.remove("sidebar-nav--open");
        }

        persist();
    }
</script>

<div class="nav-toggler-wrapper">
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
        box-shadow: 0 0 0 1px #ddd;
    }

    .nav-toggler:hover {
        border-color: var(--admin-accent);
        color: var(--admin-accent);
    }

    .nav-toggler svg {
        width: 16px;
        height: 16px;
    }

    @media (max-width: 720px) {
        .nav-toggler {
            position: static;
            margin: var(--admin-space-2);
        }
    }
</style>
