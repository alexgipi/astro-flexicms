<script lang="ts">
    import { onMount } from "svelte";
    import {
        AI_DEFAULTS,
        adminSetFormFieldsTool,
        type AdminChatDescriptor,
        type AiChatContext,
        type AiFieldContext,
        type AiFieldReference,
    } from "@flexicms/ai";
    import {
        ChatPanel,
        createFlexiChat,
        type ChatLabels,
        type ChatMentionItem,
        type ChatReference,
    } from "@flexicms/ai-ui";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import {
        applyFormFieldChanges,
        bridgeChatContext,
        getDocFormBridge,
        hasDocFormBridge,
        subscribeDocFormBridge,
    } from "../../../lib/admin-docform-bridge";
    import { buildFieldReference } from "../../../lib/admin-form-context";

    let {
        i18n,
        descriptor,
    }: {
        i18n: AdminI18nClientConfig;
        descriptor: AdminChatDescriptor;
    } = $props();

    const { t } = provideTranslation(i18n);

    interface SelectedFieldRef {
        path: string;
        label: string;
        fieldType?: string;
    }

    interface TurnFieldContext {
        fields?: AiFieldContext[];
        activeField?: AiFieldReference;
        fieldRefs?: AiFieldReference[];
    }

    const ACTIVE_REF_ID_PREFIX = "active:";

    let bridgeFields = $state<AiFieldContext[]>([]);
    let selectedRefs = $state<SelectedFieldRef[]>([]);
    let activeFieldPath = $state<string | null>(null);
    let activeFieldDismissed = $state(false);
    let turnFieldContext: TurnFieldContext | null = null;

    const fieldByPath = $derived(new Map(bridgeFields.map((field) => [field.path, field])));
    const activeReference = $derived.by((): ChatReference | null => {
        if (!activeFieldPath || activeFieldDismissed) return null;
        if (selectedRefs.some((ref) => ref.path === activeFieldPath)) return null;
        const field = fieldByPath.get(activeFieldPath);
        const label = field?.label ?? activeFieldPath;
        return { id: `${ACTIVE_REF_ID_PREFIX}${activeFieldPath}`, label };
    });
    const references = $derived<ChatReference[]>([
        ...(activeReference ? [activeReference] : []),
        ...selectedRefs.map((ref) => ({ id: ref.path, label: ref.label })),
    ]);

    function readBridgeFields(): AiFieldContext[] {
        try {
            return getDocFormBridge()?.getFields?.() ?? [];
        } catch {
            return [];
        }
    }

    function refreshBridgeState() {
        if (!hasDocFormBridge()) {
            bridgeFields = [];
            activeFieldPath = null;
            activeFieldDismissed = false;
            selectedRefs = [];
            return;
        }
        const fields = readBridgeFields();
        bridgeFields = fields;
        const active = getDocFormBridge()?.getActiveField?.();
        if (active && active !== activeFieldPath) {
            activeFieldPath = active;
            activeFieldDismissed = false;
        }
        if (fields.length > 0) {
            const paths = new Set(fields.map((field) => field.path));
            if (selectedRefs.some((ref) => !paths.has(ref.path))) {
                selectedRefs = selectedRefs.filter((ref) => paths.has(ref.path));
            }
        }
    }

    function handleDocumentFocusIn(event: FocusEvent) {
        if (!hasDocFormBridge()) return;
        const target = event.target as Element | null;
        const holder =
            target && typeof target.closest === "function"
                ? target.closest("[data-field-path]")
                : null;
        const holderPath = holder?.getAttribute("data-field-path") ?? undefined;
        const path = holderPath ?? getDocFormBridge()?.getActiveField?.();
        if (!path) return;
        const changed = path !== activeFieldPath;
        activeFieldPath = path;
        if (holder || changed) activeFieldDismissed = false;
    }

    onMount(() => {
        refreshBridgeState();
        const unsubscribe = subscribeDocFormBridge(() => refreshBridgeState());
        document.addEventListener("focusin", handleDocumentFocusIn, true);
        return () => {
            unsubscribe();
            document.removeEventListener("focusin", handleDocumentFocusIn, true);
        };
    });

    function mentionItems(query: string): ChatMentionItem[] {
        const normalized = query.trim().toLowerCase();
        return bridgeFields
            .filter((field) => !selectedRefs.some((ref) => ref.path === field.path))
            .filter((field) => {
                if (!normalized) return true;
                const label = (field.label ?? "").toLowerCase();
                return label.includes(normalized) || field.path.toLowerCase().includes(normalized);
            })
            .slice(0, 20)
            .map((field) => ({
                id: field.path,
                label: field.label ?? field.path,
                hint: field.path,
            }));
    }

    function addFieldReference(item: ChatMentionItem) {
        const field = fieldByPath.get(item.id);
        if (!field) return;
        if (selectedRefs.some((ref) => ref.path === field.path)) return;
        if (selectedRefs.length >= AI_DEFAULTS.maxFieldRefs) return;
        selectedRefs = [
            ...selectedRefs,
            {
                path: field.path,
                label: field.label ?? field.path,
                fieldType: field.type,
            },
        ];
    }

    function removeReference(id: string) {
        if (id.startsWith(ACTIVE_REF_ID_PREFIX)) {
            activeFieldDismissed = true;
            return;
        }
        selectedRefs = selectedRefs.filter((ref) => ref.path !== id);
    }

    function buildTurnFieldContext(): TurnFieldContext {
        const bridge = getDocFormBridge();
        if (!bridge || !hasDocFormBridge()) return {};
        const fields = readBridgeFields();
        const fieldMap = new Map(fields.map((field) => [field.path, field]));
        const fieldRefs: AiFieldReference[] = [];
        for (const selected of selectedRefs) {
            const field = fieldMap.get(selected.path);
            const value = bridge.getFieldValue?.(selected.path);
            fieldRefs.push(
                buildFieldReference({
                    path: selected.path,
                    label: field?.label ?? selected.label,
                    fieldType: field?.type ?? selected.fieldType,
                    value,
                }),
            );
        }
        const currentActivePath = bridge.getActiveField?.() ?? activeFieldPath ?? undefined;
        let activeField: AiFieldReference | undefined;
        if (
            currentActivePath &&
            !activeFieldDismissed &&
            !selectedRefs.some((ref) => ref.path === currentActivePath)
        ) {
            const field = fieldMap.get(currentActivePath);
            const value = bridge.getFieldValue?.(currentActivePath);
            if (field || value !== undefined) {
                activeField = buildFieldReference({
                    path: currentActivePath,
                    label: field?.label ?? currentActivePath,
                    fieldType: field?.type,
                    value,
                });
            }
        }
        return {
            ...(fields.length > 0 ? { fields } : {}),
            ...(activeField ? { activeField } : {}),
            ...(fieldRefs.length > 0 ? { fieldRefs } : {}),
        };
    }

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
        if (turnFieldContext) {
            Object.assign(context, turnFieldContext);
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
        removeReference: t("general.chatRemoveReference"),
        mentions: t("general.chatMentions"),
        noMentions: t("general.chatNoMatchingFields"),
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
        {references}
        mentionItems={mentionItems}
        onremoveReference={removeReference}
        onmentionselect={addFieldReference}
        onsend={(text) => {
            void (async () => {
                const bridge = getDocFormBridge();
                try {
                    await bridge?.flushDraft?.();
                } catch {
                    // Si el autosave falla, el chat sigue con el último borrador persistido.
                }
                refreshBridgeState();
                turnFieldContext = buildTurnFieldContext();
                selectedRefs = [];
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
