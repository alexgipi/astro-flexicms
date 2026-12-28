<script lang="ts">
    import {
        ADMIN_NAVIGATE_TOOL_NAME,
        ADMIN_OPEN_PREVIEW_TOOL_NAME,
        ADMIN_READ_FORM_FIELDS_TOOL_NAME,
        ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
        ADMIN_REFRESH_FORM_TOOL_NAME,
        ADMIN_RICHTEXT_PROPOSE_TOOL_NAME,
        ADMIN_SET_FORM_FIELDS_TOOL_NAME,
        CHANGED_DATA_PART_TYPE,
        adminNavigateTool,
        adminOpenPreviewTool,
        adminReadFormFieldsTool,
        adminRefreshFormTool,
        adminReadViewContextTool,
        adminRichTextProposeTool,
        adminSetFormFieldsTool,
        type AdminChatDescriptor,
    } from "@flexicms/ai";
    import { onDestroy } from "svelte";
    import { toast } from "svelte-sonner";
    import { planChangedRefresh } from "../../../lib/admin-changed-refresh";
    import { getCollectionListBridge } from "../../../lib/admin-list-bridge";
    import {
        ChatPanel,
        createFlexiChat,
        type ChatLabels,
        type ChatToolWidget,
        type ChatToolWidgets,
    } from "@flexicms/ai-ui";
    import { importMap } from "@flexicms/import-map";
    import type { AdminI18nClientConfig } from "../../../i18n";
    import { provideTranslation } from "../../../svelte-i18n.svelte";
    import {
        applyFormFieldChanges,
        getDocFormBridge,
        hasDocFormBridge,
    } from "../../../lib/admin-docform-bridge";
    import { readFormFieldContexts } from "../../../lib/admin-form-context";
    import { getRichTextChatContext } from "../../../lib/admin-richtext-bridge";
    import { runRichTextProposeTool } from "../../../lib/admin-richtext-tool";
    import {
        CHAT_OPEN_CHANGE_EVENT,
        syncAdminChatShell,
    } from "../../../lib/admin-chat-shell";

    let {
        i18n,
        descriptor,
        collections = [],
        globals = [],
        locales = [],
        defaultLocale = undefined,
    }: {
        i18n: AdminI18nClientConfig;
        descriptor: AdminChatDescriptor;
        /** Slugs de colecciones accesibles para validar `admin_navigate`. */
        collections?: string[];
        /** Slugs de globals visibles para validar `admin_navigate`. */
        globals?: string[];
        /** Locales de contenido disponibles en el Admin (localization/spec R8). */
        locales?: string[];
        /** Locale por defecto de contenido (localization/spec R8). */
        defaultLocale?: string;
    } = $props();

    const { t } = provideTranslation(i18n);

    function safeToolError(message: string): Error {
        const error = new Error(message);
        (error as Error & { safe?: boolean }).safe = true;
        return error;
    }

    function currentContext(): Record<string, unknown> {
        if (typeof window === "undefined") return {};
        const context = readViewContext();
        const bridge = getDocFormBridge();
        const fields = hasDocFormBridge() ? (bridge?.getFields?.() ?? []) : [];
        const richTextSelection = getRichTextChatContext();
        return {
            ...context,
            formMounted: hasDocFormBridge(),
            viewContext: true,
            navigation: true,
            previewAvailable: Boolean(bridge?.getPreviewUrl?.()) || context.previewAvailable === true,
            ...(fields.length > 0 ? { fields } : {}),
            ...(richTextSelection ? { richTextSelection } : {}),
        };
    }

    function readViewContext(): Record<string, unknown> {
        if (typeof window === "undefined") return {};
        const path = window.location.pathname;
        const search = window.location.search;
        const bridge = getDocFormBridge();
        const context: Record<string, unknown> = {
            url: path + search,
            formMounted: hasDocFormBridge(),
            mode: "list",
        };
        const collectionDoc = path.match(/^\/admin\/c\/([^/]+)\/([^/]+)\/?$/);
        if (collectionDoc && collectionDoc[2] !== "create") {
            context.collection = decodeURIComponent(collectionDoc[1]);
            context.docId = decodeURIComponent(collectionDoc[2]);
            context.mode = "edit";
        } else if (path.match(/^\/admin\/c\/([^/]+)\/create\/?$/)) {
            const match = path.match(/^\/admin\/c\/([^/]+)\/create\/?$/);
            context.collection = decodeURIComponent(match?.[1] ?? "");
            context.mode = "create";
        } else if (path.match(/^\/admin\/c\/([^/]+)\/?$/)) {
            const match = path.match(/^\/admin\/c\/([^/]+)\/?$/);
            context.collection = decodeURIComponent(match?.[1] ?? "");
            context.mode = "list";
        } else if (path.match(/^\/admin\/g\/([^/]+)\/?$/)) {
            const match = path.match(/^\/admin\/g\/([^/]+)\/?$/);
            context.global = decodeURIComponent(match?.[1] ?? "");
            context.mode = "edit";
        }
        const params = new URLSearchParams(search);
        for (const key of ["filters", "sort", "search", "page"]) {
            const value = params.get(key);
            if (value) context[key === "search" ? "filters" : key] = value;
        }
        const locale = bridge?.getLocale?.();
        if (locale) context.locale = locale;
        const bridgeLocales = bridge?.getAvailableLocales?.();
        const availableLocales =
            bridgeLocales && bridgeLocales.length > 0 ? bridgeLocales : locales;
        if (availableLocales.length > 0) context.locales = availableLocales;
        const resolvedDefaultLocale = bridge?.getDefaultLocale?.() ?? defaultLocale;
        if (resolvedDefaultLocale) context.defaultLocale = resolvedDefaultLocale;
        if (bridge?.isDirty?.()) context.dirty = true;
        if (bridge?.getPreviewUrl?.()) context.previewAvailable = true;
        return context;
    }

    const chat = createFlexiChat({
        id: `admin-${crypto.randomUUID()}`,
        endpoint: descriptor.endpoint,
        credentials: "same-origin",
        context: () => currentContext(),
        tools: {
            [ADMIN_READ_FORM_FIELDS_TOOL_NAME]: {
                definition: adminReadFormFieldsTool,
                handler: (input: {
                    paths: string[];
                    locale?: string;
                    allLocales?: boolean;
                    richTextFormat?: "outline" | "markdown" | "both";
                    nodeRefs?: string[];
                }) => {
                    const bridge = getDocFormBridge();
                    if (!bridge) {
                        throw safeToolError("No document form is currently open.");
                    }
                    try {
                        return readFormFieldContexts(bridge, input.paths, {
                            ...(input.locale !== undefined ? { locale: input.locale } : {}),
                            ...(input.allLocales === true ? { allLocales: true } : {}),
                            ...(input.richTextFormat !== undefined
                                ? { richTextFormat: input.richTextFormat }
                                : {}),
                            ...(input.nodeRefs !== undefined
                                ? { nodeRefs: input.nodeRefs }
                                : {}),
                        });
                    } catch (error) {
                        throw safeToolError(
                            error instanceof Error ? error.message : "Invalid form field read.",
                        );
                    }
                },
            },
            [ADMIN_SET_FORM_FIELDS_TOOL_NAME]: {
                definition: adminSetFormFieldsTool,
                handler: (input: {
                    changes: Array<{ path: string; value: unknown; locale?: string }>;
                    locale?: string;
                }) => {
                    if (!hasDocFormBridge()) {
                        throw safeToolError("No document form is currently open.");
                    }
                    try {
                        const changes = input.changes.map((change) => ({
                            ...change,
                            ...(change.locale === undefined && input.locale !== undefined
                                ? { locale: input.locale }
                                : {}),
                        }));
                        return applyFormFieldChanges(changes);
                    } catch (error) {
                        throw safeToolError(
                            error instanceof Error ? error.message : "Invalid form field change.",
                        );
                    }
                },
            },
            [ADMIN_READ_VIEW_CONTEXT_TOOL_NAME]: {
                definition: adminReadViewContextTool,
                handler: () => readViewContext(),
            },
            [ADMIN_NAVIGATE_TOOL_NAME]: {
                definition: adminNavigateTool,
                handler: (input: {
                    collection?: string;
                    id?: string | number;
                    global?: string;
                }) => {
                    let target: string;
                    if (input.global !== undefined) {
                        if (globals.length > 0 && !globals.includes(input.global)) {
                            throw safeToolError(`Unknown global '${input.global}'.`);
                        }
                        target = `/admin/g/${encodeURIComponent(input.global)}`;
                    } else if (input.collection !== undefined) {
                        if (collections.length > 0 && !collections.includes(input.collection)) {
                            throw safeToolError(`Unknown collection '${input.collection}'.`);
                        }
                        target =
                            input.id !== undefined
                                ? `/admin/c/${encodeURIComponent(input.collection)}/${encodeURIComponent(String(input.id))}`
                                : `/admin/c/${encodeURIComponent(input.collection)}`;
                    } else {
                        throw safeToolError("Navigation target is required.");
                    }
                    const bridge = getDocFormBridge();
                    if (
                        bridge?.isDirty?.() &&
                        typeof window !== "undefined" &&
                        typeof window.confirm === "function" &&
                        !window.confirm(
                            t("general.chatFieldConflict") ||
                                "There are unsaved changes. Navigate anyway?",
                        )
                    ) {
                        throw safeToolError(
                            "Navigation cancelled: the current form has unsaved changes.",
                        );
                    }
                    if (typeof window !== "undefined") {
                        window.location.assign(target);
                    }
                    return { navigated: true, path: target };
                },
            },
            [ADMIN_OPEN_PREVIEW_TOOL_NAME]: {
                definition: adminOpenPreviewTool,
                handler: () => {
                    const url = getDocFormBridge()?.getPreviewUrl?.();
                    if (!url) {
                        throw safeToolError(
                            "No preview is available for the current document.",
                        );
                    }
                    if (typeof window !== "undefined") {
                        window.open(url, "_blank", "noopener,noreferrer");
                    }
                    return { opened: true, url };
                },
            },
            [ADMIN_REFRESH_FORM_TOOL_NAME]: {
                definition: adminRefreshFormTool,
                handler: async () => {
                    const bridge = getDocFormBridge();
                    if (!bridge?.refreshForm) return { refreshed: false };
                    await bridge.refreshForm();
                    return { refreshed: true };
                },
            },
            [ADMIN_RICHTEXT_PROPOSE_TOOL_NAME]: {
                definition: adminRichTextProposeTool,
                handler: (
                    input: {
                        path: string;
                        locale?: string;
                        summary: string;
                        baseRevision?: string;
                        operations: unknown[];
                    },
                    context?: { signal?: AbortSignal },
                ) =>
                    runRichTextProposeTool(input as any, {
                        ...(context?.signal ? { signal: context.signal } : {}),
                    }),
            },
        },
        onData: (part) => {
            if (part.type !== CHANGED_DATA_PART_TYPE) return;
            const view = readViewContext();
            const bridge = getDocFormBridge();
            const dirty = bridge?.isDirty?.() === true;
            const action = planChangedRefresh({
                payload: part.data,
                view: {
                    ...(typeof view.collection === "string"
                        ? { collection: view.collection }
                        : {}),
                    ...(typeof view.global === "string"
                        ? { global: view.global }
                        : {}),
                    ...(typeof view.mode === "string" ? { mode: view.mode } : {}),
                },
                referencedCollections: bridge?.getReferencedCollections?.() ?? [],
                dirty,
            });
            if (action === "ignore") return;
            if (action === "toast-reload") {
                if (typeof window === "undefined") return;
                toast.error(t("general.contentChanged"), {
                    description: t("general.contentChangedDescription"),
                    action: {
                        label: t("general.reload"),
                        onClick: () => window.location.reload(),
                    },
                });
                return;
            }
            if (action === "refresh-list") {
                const slug = typeof view.collection === "string" ? view.collection : undefined;
                const listBridge = getCollectionListBridge(slug);
                if (listBridge) {
                    void Promise.resolve(listBridge.refresh()).catch(() => {
                        // Si el refresco en sitio falla no se rompe el chat; la
                        // lista conserva sus datos y el usuario puede recargar.
                    });
                    return;
                }
                if (typeof window !== "undefined") window.location.reload();
                return;
            }
            if (action === "refresh-document") {
                const refreshDocument = bridge?.refreshDocument;
                if (refreshDocument) {
                    void Promise.resolve(refreshDocument()).catch(() => {
                        // Igual que la lista: el refresco en sitio no corta el chat.
                    });
                    return;
                }
                if (typeof window !== "undefined") window.location.reload();
                return;
            }
            if (action === "refresh-form") {
                void bridge?.refreshForm?.();
                return;
            }
            if (action === "reload" && typeof window !== "undefined") {
                window.location.reload();
            }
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
        showErrorDetails: t("general.showErrorDetails"),
        hideErrorDetails: t("general.hideErrorDetails"),
    });

    // Solo los overrides custom viajan en el descriptor (los widgets por
    // defecto de built-ins los resuelve `@flexicms/ai-ui`).
    const toolWidgets = $derived.by(() => {
        const resolved: ChatToolWidgets = {};
        for (const [toolName, ref] of Object.entries(descriptor.toolWidgets ?? {})) {
            const widget = (importMap as Record<string, ChatToolWidget | undefined>)[ref];
            if (widget) {
                resolved[toolName] = widget;
            } else {
                console.warn(
                    `[flexicms:ai] Widget no encontrado en importMap para la tool "${toolName}": ${ref}`,
                );
            }
        }
        return resolved;
    });

    function closeChat() {
        syncAdminChatShell(false);
        if (typeof document === "undefined") return;
        document.dispatchEvent(
            new CustomEvent(CHAT_OPEN_CHANGE_EVENT, { detail: { open: false } }),
        );
    }

    onDestroy(() => {
        void chat.dispose();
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
        {labels}
        {toolWidgets}
        disabledToolWidgets={descriptor.disabledToolWidgets ?? []}
        onclose={closeChat}
        closeLabel={t("general.closeChat")}
        onsend={(text) => {
            void chat.sendMessage({ text });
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
        --fc-chat-code-bg: var(--theme-elevation-100);
    }

    @media (max-width: 1024px) {
        .admin-chat-host {
            width: 100%;
            border-inline-start: 0;
        }
    }
</style>
