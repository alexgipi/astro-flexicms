<script lang="ts">
    import { CHAT_OPEN_KEY } from "@flexicms/core/preferences";
    import { onMount } from "svelte";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import {
        CHAT_COMPACT_MEDIA_QUERY,
        CHAT_OPEN_CHANGE_EVENT,
        syncAdminChatShell,
    } from "../../../lib/admin-chat-shell";

    let {
        chatOpen = $bindable(true),
        i18n,
    }: {
        chatOpen?: boolean;
        i18n: AdminI18nClientConfig;
    } = $props();

    const { t } = provideTranslation(i18n);

    $effect(() => {
        const handler = (event: Event) => {
            const open = (event as CustomEvent<{ open: boolean }>).detail?.open;
            if (typeof open !== "boolean" || open === chatOpen) return;
            chatOpen = open;
            syncAdminChatShell(open);
            persist();
        };
        document.addEventListener(CHAT_OPEN_CHANGE_EVENT, handler);
        return () =>
            document.removeEventListener(CHAT_OPEN_CHANGE_EVENT, handler);
    });

    function persist() {
        fetch("/api/admin/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                key: CHAT_OPEN_KEY,
                value: chatOpen,
            }),
        }).catch(() => {
            // sin persistencia si la petición falla
        });
    }

    onMount(() => {
        if (
            typeof window === "undefined" ||
            typeof window.matchMedia !== "function"
        ) {
            return;
        }
        const compact = window.matchMedia(CHAT_COMPACT_MEDIA_QUERY);
        const closeIfCompact = () => {
            if (!compact.matches || !chatOpen) return;
            chatOpen = false;
            syncAdminChatShell(false);
            persist();
        };
        closeIfCompact();
        compact.addEventListener("change", closeIfCompact);
        return () => compact.removeEventListener("change", closeIfCompact);
    });

    function toggleChat() {
        chatOpen = !chatOpen;
        syncAdminChatShell(chatOpen);
        document.dispatchEvent(
            new CustomEvent(CHAT_OPEN_CHANGE_EVENT, {
                detail: { open: chatOpen },
            }),
        );
        persist();
    }
</script>

<button
    class="admin-chat-toggle"
    class:admin-chat-toggle--is-open={chatOpen}
    type="button"
    aria-label={chatOpen
        ? t("general.closeChat")
        : t("general.openChat")}
    title={chatOpen ? t("general.closeChat") : t("general.openChat")}
    aria-expanded={chatOpen}
    aria-controls="admin-chat-panel"
    onclick={toggleChat}
>
    <svg
        xmlns="http://www.w3.org/2000/svg"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
    >
        <path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />
        <path d="M8 9h8" />
        <path d="M8 13h5" />
    </svg>
</button>

<style>
    .admin-chat-toggle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        margin-right: var(--admin-space-2);
        padding: 0;
        border: 1px solid var(--admin-border);
        border-radius: var(--admin-radius-sm);
        background: transparent;
        color: var(--admin-fg-muted);
        cursor: pointer;
    }

    .admin-chat-toggle:hover,
    .admin-chat-toggle:focus-visible {
        background: var(--theme-elevation-100);
        color: var(--admin-fg);
        outline: none;
    }

    .admin-chat-toggle--is-open {
        color: var(--admin-fg);
    }
</style>
