<script lang="ts">
    import {
        adminSetFormFieldsTool,
        type AdminChatDescriptor,
        type AiChatContext,
    } from "@flexicms/ai";
    import {
        ChatPanel,
        createFlexiChat,
        type ChatLabels,
    } from "@flexicms/ai-ui";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import {
        applyFormFieldChanges,
        bridgeChatContext,
        getDocFormBridge,
        hasDocFormBridge,
    } from "../../../lib/admin-docform-bridge";

    let {
        i18n,
        descriptor,
    }: {
        i18n: AdminI18nClientConfig;
        descriptor: AdminChatDescriptor;
    } = $props();

    const { t } = provideTranslation(i18n);

    function currentContext(): AiChatContext {
        if (typeof window === "undefined") return {};
        const path = window.location.pathname;
        const context: AiChatContext = {
            url: window.location.pathname + window.location.search,
            formMounted: hasDocFormBridge(),
        };
        const collectionDoc = path.match(/^\/admin\/c\/([^/]+)\/([^/]+)\/?$/);
        if (collectionDoc && collectionDoc[2] !== "create") {
            context.collection = decodeURIComponent(collectionDoc[1]);
            context.docId = decodeURIComponent(collectionDoc[2]);
        } else {
            const collectionCreate = path.match(/^\/admin\/c\/([^/]+)\/create\/?$/);
            if (collectionCreate) {
                context.collection = decodeURIComponent(collectionCreate[1]);
            } else {
                const collectionList = path.match(/^\/admin\/c\/([^/]+)\/?$/);
                if (collectionList) {
                    context.collection = decodeURIComponent(collectionList[1]);
                } else {
                    const globalMatch = path.match(/^\/admin\/g\/([^/]+)\/?$/);
                    if (globalMatch) {
                        context.global = decodeURIComponent(globalMatch[1]);
                    }
                }
            }
        }
        const bridgeContext = bridgeChatContext();
        if (bridgeContext) {
            Object.assign(context, bridgeContext);
        }
        return context;
    }

    const chat = createFlexiChat({
        id: `admin-${crypto.randomUUID()}`,
        endpoint: descriptor.endpoint,
        credentials: "same-origin",
        context: () => ({ ...currentContext(), formMounted: hasDocFormBridge() }),
        tools: {
            [adminSetFormFieldsTool.name]: {
                definition: adminSetFormFieldsTool,
                handler: async (input) => {
                    if (!hasDocFormBridge()) {
                        throw new Error("No document form is currently open");
                    }
                    return applyFormFieldChanges(input.changes);
                },
            },
        },
        onError: () => {
            // El estado de error reactivo de Chat se muestra en ChatPanel.
        },
    });

    const labels = $derived<Partial<ChatLabels>>({
        toolCall: t("general.toolCall"),
        toolRunning: t("general.toolRunning"),
        toolDone: t("general.toolDone"),
        toolError: t("general.toolError"),
        approvalRequested: t("general.approvalRequested"),
        approve: t("general.approveTool"),
        deny: t("general.denyTool"),
        approved: t("general.toolApproved"),
        denied: t("general.toolDenied"),
        stop: t("general.stopGeneration"),
        loading: t("general.thinking"),
        reasoning: t("general.reasoning"),
        showErrorDetails: t("general.showErrorDetails"),
        hideErrorDetails: t("general.hideErrorDetails"),
    });
</script>

<div class="admin-chat-host">
    <ChatPanel
        title={t("general.aiAssistant")}
        placeholder={t("general.chatPlaceholder")}
        sendLabel={t("general.sendMessage")}
        messagesLabel={t("general.aiAssistant")}
        messages={chat.messages}
        status={chat.status}
        error={chat.error}
        suggestions={descriptor.suggestions}
        {labels}
        onsend={(text) => {
            void (async () => {
                const bridge = getDocFormBridge();
                try {
                    await bridge?.flushDraft?.();
                } catch {
                    // Si el autosave falla, el chat sigue con el último borrador persistido.
                }
                await chat.sendMessage({ text });
            })();
        }}
        onstop={() => {
            void chat.stop();
        }}
        onapprove={(approvalId, approved) => {
            void chat.addToolApprovalResponse({ id: approvalId, approved });
        }}
    />
</div>

<style>
    .admin-chat-host {
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        width: var(--admin-chat-width, 380px);
        height: 100%;
        border-inline-start: 1px solid var(--theme-elevation-100);
        --fc-chat-bg: var(--admin-bg);
        --fc-chat-fg: var(--admin-fg);
        --fc-chat-muted: var(--admin-fg-muted);
        --fc-chat-border: var(--theme-elevation-100);
        --fc-chat-accent: var(--theme-elevation-800);
        --fc-chat-accent-fg: var(--theme-elevation-0);
        --fc-chat-input-bg: var(--theme-elevation-50);
        --fc-chat-input-fg: var(--theme-text);
        --fc-chat-user-bubble-bg: var(--theme-elevation-800);
        --fc-chat-user-bubble-fg: var(--theme-elevation-0);
        --fc-chat-assistant-bubble-bg: var(--theme-elevation-50);
        --fc-chat-assistant-bubble-fg: var(--theme-text);
        --fc-chat-error: var(--theme-error-500, #d1242f);
        --fc-chat-reasoning-bg: var(--theme-elevation-50);
        --fc-chat-reasoning-fg: var(--admin-fg-muted);
        --fc-chat-reasoning-border: var(--theme-elevation-100);
        --fc-chat-code-bg: var(--theme-elevation-100);
    }

    @media (max-width: 720px) {
        .admin-chat-host {
            width: 100%;
        }
    }
</style>
