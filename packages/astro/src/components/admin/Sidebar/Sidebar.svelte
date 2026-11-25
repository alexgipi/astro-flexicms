<script lang="ts">
    import { SIDEBAR_KEY, NAV_OPEN_KEY } from "@flexicms/core/preferences";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import { resolveCollectionLabels } from "@flexicms/core/flexi/labels";
    import type {
        CollectionLabels,
        ConfiguredLabel,
    } from "@flexicms/core/flexi/types";
    import { buildGroupedAdminNavigation } from "../../../lib/admin-navigation-model";
    import LogoutButton from "../LogoutButton.svelte";
    import SettingsMenu from "./SettingsMenu.svelte";
    import { importMap } from "@flexicms/import-map";

    type CollectionItem = {
        slug: string;
        labels?: CollectionLabels;
        admin?: { group?: ConfiguredLabel | false };
    };
    type GlobalItem = {
        slug: string;
        label: string;
        admin?: { group?: ConfiguredLabel | false };
    };

    let {
        collections = [],
        globals = [],
        initialCollectionsOpen = true,
        initialGlobalsOpen = true,
        initialGroupOpen = {},
        initialNavOpen = true,
        showLogout = false,
        i18n,
        beforeNavLinks = undefined,
        afterNavLinks = undefined,
        logoutButton = undefined,
        nav = undefined,
        settingsMenu = undefined,
    }: {
        collections: CollectionItem[];
        globals: GlobalItem[];
        initialCollectionsOpen?: boolean;
        initialGlobalsOpen?: boolean;
        initialGroupOpen?: Record<string, boolean>;
        initialNavOpen?: boolean;
        showLogout?: boolean;
        i18n: AdminI18nClientConfig;
        beforeNavLinks?: string | string[];
        afterNavLinks?: string | string[];
        logoutButton?: string;
        nav?: string;
        settingsMenu?: string | string[];
    } = $props();
    const translation = provideTranslation(i18n);
    const { t } = translation;

    const collectionLabels = $derived(
        collections.map((col) => ({
            slug: col.slug,
            label: resolveCollectionLabels(
                col.slug,
                col.labels,
                translation.i18n.language,
                translation.i18n.fallbackLanguage,
            ).plural,
        })),
    );
    const groupedSections = $derived(
        buildGroupedAdminNavigation(
            collections,
            globals,
            translation.i18n.language,
            translation.i18n.fallbackLanguage,
        ),
    );
    const defaultCollections = $derived(
        collections.filter((col) => col.admin?.group === undefined),
    );
    const defaultGlobals = $derived(
        globals.filter((global) => global.admin?.group === undefined),
    );

    const beforeNavComponents = $derived(
        Array.isArray(beforeNavLinks)
            ? beforeNavLinks
            : beforeNavLinks
              ? [beforeNavLinks]
              : [],
    );
    const afterNavComponents = $derived(
        Array.isArray(afterNavLinks)
            ? afterNavLinks
            : afterNavLinks
              ? [afterNavLinks]
              : [],
    );

    const CustomLogoutComponent = $derived(
        logoutButton
            ? (importMap as Record<string, any>)[logoutButton]
            : undefined,
    );

    const CustomNavComponent = $derived(
        nav ? (importMap as Record<string, any>)[nav] : undefined,
    );

    type SectionKey = "collections" | "globals";

    function initialCollectionsValue(): boolean {
        return initialCollectionsOpen;
    }

    function initialGlobalsValue(): boolean {
        return initialGlobalsOpen;
    }

    let collectionsOpen = $state(initialCollectionsValue());
    let globalsOpen = $state(initialGlobalsValue());
    function initialGroupState(): Record<string, boolean> {
        const stableIDs = new Set(
            groupedSections.flatMap((section) => section.preferenceIDs),
        );
        const state = Object.fromEntries(
            Object.entries(initialGroupOpen).filter(
                ([key, value]) =>
                    stableIDs.has(key) && typeof value === "boolean",
            ),
        ) as Record<string, boolean>;
        for (const section of groupedSections) {
            if (section.preferenceIDs.some((id) => Object.hasOwn(state, id)))
                continue;
            const legacyLabel = section.legacyLabels.find((label) =>
                Object.hasOwn(initialGroupOpen, label),
            );
            if (legacyLabel === undefined) continue;
            for (const id of section.preferenceIDs)
                state[id] = initialGroupOpen[legacyLabel];
        }
        return state;
    }
    let groupOpen = $state(initialGroupState());
    let navOpen = $state(initialNavOpen);
    let pathname = $state("");

    $effect(() => {
        pathname = window.location.pathname;
    });

    $effect(() => {
        const handler = (event: Event) => {
            const open = (event as CustomEvent<{ open: boolean }>).detail?.open;
            if (typeof open !== "boolean") return;
            navOpen = open;
            const adminShell =
                document.querySelector<HTMLElement>(".admin-shell");
            adminShell?.style.setProperty(
                "--admin-sidebar-current-width",
                open ? "var(--admin-sidebar-width)" : "0px",
            );
            if (open) {
                adminShell?.classList.add("template-default--nav-open");
            } else {
                adminShell?.classList.remove("template-default--nav-open");
            }
        };
        document.addEventListener("flexicms:nav-open-change", handler);
        return () =>
            document.removeEventListener("flexicms:nav-open-change", handler);
    });

    function persist() {
        const collapsedGroups = Object.fromEntries(
            Object.entries(groupOpen).filter(([, isOpen]) => isOpen === false),
        );
        fetch("/api/admin/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                key: SIDEBAR_KEY,
                value: {
                    collections: collectionsOpen,
                    globals: globalsOpen,
                    groups: collapsedGroups,
                },
            }),
        }).catch(() => {
            // sin persistencia si la petición falla
        });
    }

    function toggleSection(key: SectionKey) {
        if (key === "collections") {
            collectionsOpen = !collectionsOpen;
        } else {
            globalsOpen = !globalsOpen;
        }
        persist();
    }

    function isGroupOpen(section: (typeof groupedSections)[number]): boolean {
        return section.preferenceIDs.every(
            (id) => !Object.hasOwn(groupOpen, id) || groupOpen[id] !== false,
        );
    }

    function toggleGroup(section: (typeof groupedSections)[number]) {
        const nextOpen = !isGroupOpen(section);
        groupOpen = {
            ...groupOpen,
            ...Object.fromEntries(
                section.preferenceIDs.map((id) => [id, nextOpen]),
            ),
        };
        persist();
    }

    function isActive(href: string): boolean {
        return pathname === href;
    }
</script>

<!-- <SideBarToggle
    bind:navOpen
    {i18n}
/> -->

{#if CustomNavComponent}
    <CustomNavComponent
        {defaultCollections}
        {defaultGlobals}
        {groupedSections}
    />
{:else}
    <nav
        class="admin-sidebar"
        class:collapsed={!navOpen}
        id="admin-sidebar-nav"
    >
        <div class="admin-sidebar-body">
            {#each beforeNavComponents as ref (ref)}
                <svelte:component
                    this={(importMap as Record<string, any>)[ref]}
                />
            {/each}

            {#if defaultGlobals.length > 0}
                <section class="admin-sidebar-section">
                    <button
                        class="admin-sidebar-title"
                        type="button"
                        onclick={() => toggleSection("globals")}
                        aria-expanded={globalsOpen}
                    >
                        <span>{t("navigation.globals")}</span>
                        <svg
                            class="icon icon--chevron admin-sidebar-chevron"
                            data-open={globalsOpen}
                            height="100%"
                            viewBox="0 0 20 20"
                            width="100%"
                            xmlns="http://www.w3.org/2000/svg"
                        >
                            <path
                                class="stroke"
                                d="M14 8L10 12L6 8"
                                stroke-linecap="square"
                            ></path>
                        </svg>
                    </button>

                    {#if globalsOpen}
                        <ul class="admin-sidebar-list">
                            {#each defaultGlobals as g (g.slug)}
                                <li>
                                    <a
                                        class="admin-sidebar-link"
                                        class:active={isActive(
                                            `/admin/g/${g.slug}`,
                                        )}
                                        href={`/admin/g/${g.slug}`}
                                    >
                                        {g.label}
                                    </a>
                                </li>
                            {/each}
                        </ul>
                    {/if}
                </section>
            {/if}

            {#if defaultCollections.length > 0}
                <section class="admin-sidebar-section">
                    <button
                        class="admin-sidebar-title"
                        type="button"
                        onclick={() => toggleSection("collections")}
                        aria-expanded={collectionsOpen}
                    >
                        <span>{t("navigation.collections")}</span>

                        <svg
                            class="icon icon--chevron admin-sidebar-chevron"
                            data-open={collectionsOpen}
                            height="100%"
                            viewBox="0 0 20 20"
                            width="100%"
                            xmlns="http://www.w3.org/2000/svg"
                        >
                            <path
                                class="stroke"
                                d="M14 8L10 12L6 8"
                                stroke-linecap="square"
                            ></path>
                        </svg>
                    </button>
                    {#if collectionsOpen}
                        <ul class="admin-sidebar-list">
                            {#each defaultCollections as col (col.slug)}
                                <li>
                                    <a
                                        class="admin-sidebar-link"
                                        class:active={isActive(
                                            `/admin/c/${col.slug}`,
                                        )}
                                        href={`/admin/c/${col.slug}`}
                                        data-flexicms-admin-label={JSON.stringify(
                                            {
                                                label: col.labels?.plural,
                                                fallback: col.slug,
                                            },
                                        )}
                                    >
                                        {collectionLabels.find(
                                            (item) => item.slug === col.slug,
                                        )?.label ?? col.slug}
                                    </a>
                                </li>
                            {/each}
                        </ul>
                    {/if}
                </section>
            {/if}

            {#each groupedSections as section (section.label)}
                <section class="admin-sidebar-section admin-sidebar-group">
                    <button
                        class="admin-sidebar-title"
                        type="button"
                        onclick={() => toggleGroup(section)}
                        aria-expanded={isGroupOpen(section)}
                    >
                        <span>{section.label}</span>
                        <svg
                            class="icon icon--chevron admin-sidebar-chevron"
                            data-open={isGroupOpen(section)}
                            height="100%"
                            viewBox="0 0 20 20"
                            width="100%"
                            xmlns="http://www.w3.org/2000/svg"
                        >
                            <path
                                class="stroke"
                                d="M14 8L10 12L6 8"
                                stroke-linecap="square"
                            ></path>
                        </svg>
                    </button>
                    {#if isGroupOpen(section)}
                        <ul class="admin-sidebar-list">
                            {#each section.entries as entry (`${entry.kind}:${entry.slug}`)}
                                <li>
                                    <a
                                        class="admin-sidebar-link"
                                        class:active={isActive(entry.href)}
                                        href={entry.href}
                                    >
                                        {entry.label}
                                    </a>
                                </li>
                            {/each}
                        </ul>
                    {/if}
                </section>
            {/each}

            {#each afterNavComponents as ref (ref)}
                <svelte:component
                    this={(importMap as Record<string, any>)[ref]}
                />
            {/each}
        </div>

        <footer class="admin-sidebar-footer nav__controls">
            <SettingsMenu {settingsMenu} {i18n} />

            {#if showLogout}
                {#if CustomLogoutComponent}
                    <CustomLogoutComponent />
                {:else}
                    <LogoutButton {i18n} />
                {/if}
            {/if}
        </footer>
    </nav>
{/if}

<style>
    .admin-sidebar {
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--admin-space-2);
        width: var(--admin-sidebar-width);
        height: 100%;
        padding: 56px 20px 40px 20px;
        border-right: 1px solid var(--theme-elevation-100);
        background: var(--admin-bg);
        transition:
            transform 0.2s ease,
            visibility 0s;
        overflow-y: auto;
    }

    .nav__controls {
        flex-direction: column;
        gap: 15px;
        margin-top: auto;
        margin-bottom: 0;
        display: flex;
    }

    :global {
        .nav__controls > :first-child {
            margin-top: 20px;
        }
    }

    .admin-sidebar.collapsed {
        transform: translateX(-105%);
        visibility: hidden;
        transition:
            transform 0.2s ease,
            visibility 0s 0.2s;
    }

    .admin-sidebar-section {
        margin-bottom: 10px;
        display: flex;
        flex-direction: column;
    }

    .admin-sidebar-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        padding: 0;
        border: none;
        background: transparent;
        color: #9a9a9a;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
        border-radius: var(--admin-radius-sm);
        line-height: 20px;
        margin-bottom: 5px;
    }

    .admin-sidebar-title:hover,
    .admin-sidebar-title:focus-visible {
        color: #000;
        outline: none;

        .stroke {
            stroke: #000;
        }
    }

    .admin-sidebar-chevron {
        width: 20px;
        height: 20px;

        .stroke {
            stroke: #d0d0d0;
            fill: none;
            stroke-width: 1px;
            vector-effect: non-scaling-stroke;
        }
    }

    .admin-sidebar-chevron[data-open="true"] {
        transform: rotate(180deg);
    }

    .admin-sidebar-list {
        display: grid;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .admin-sidebar-link {
        display: block;
        color: #2f2f2f;
        font-size: 13px;
        text-decoration: none;
        padding-block: 2.5px;
        padding-inline: 0 30px;
        line-height: 20px;

        &:hover,
        &:focus-visible {
            text-decoration: underline;
            outline: none;
        }
    }

    .admin-sidebar-link.active {
        color: #2f2f2f;
        font-weight: 600;
    }

    @media (max-width: 720px) {
        .admin-sidebar {
            width: 100%;
            height: auto;
            border-right: 0;
            border-bottom: 1px solid var(--admin-border);
        }

        .admin-sidebar.collapsed {
            display: none;
            transform: none;
            visibility: visible;
            transition: none;
        }
    }
</style>
