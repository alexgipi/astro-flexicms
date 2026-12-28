<script lang="ts">
    import { onDestroy, onMount, setContext, tick, untrack, type Snippet } from "svelte";
    import { provideTranslation } from "../../svelte-i18n.svelte";
    import { provideLocale } from "../../svelte-locale.svelte";
    import type { AdminI18nClientConfig } from "../../i18n";
    import type { AdminLocaleClientConfig } from "../../localization";
    import { Toaster, toast } from "svelte-sonner";
    import { defaultSlugify } from "@flexicms/core/slugify";
    import {
        collectErrors,
        effectiveFields,
        evalFieldCondition,
        formatDraftValue,
        partitionFormFieldsByPosition,
        preserveDraftKeys,
        serializeDraftValue,
        validateFieldMeta,
        validationFieldErrorsFromResponse,
        type DraftFmt,
    } from "@flexicms/core/admin/field-form";
    import { describeFieldErrors } from "@flexicms/core/admin/field-errors";
    import { overlaySharedDraftFields } from "@flexicms/core/admin/localized-draft";
    import {
        isSerializedFieldFunction,
        rehydrateFieldFunction,
    } from "@flexicms/core/flexi/field-functions";
    import type {
        FormFieldMeta,
        FormTabsMeta,
        FormUploadMeta,
    } from "@flexicms/core/admin/form-meta";
    import type { VariantOptionGroupsBootstrap } from "@flexicms/core/commerce/variant-option-groups";
    import type { RelationshipTargetsBootstrap } from "../../lib/relationship-targets-server";
    import {
        isFieldDisabled,
        isFieldRenderable,
    } from "@flexicms/core/admin/field-access";
    import FieldRenderer from "./FieldRenderer.svelte";
    import FieldErrorList from "./FieldErrorList.svelte";
    import ConfirmModal from "./ConfirmModal.svelte";
    import MoreActionsMenu from "./MoreActionsMenu.svelte";
    import FormDrawer from "./FormDrawer.svelte";
    import UploadFieldWidget from "./UploadFieldWidget.svelte";
    import UploadCropDrawer from "./UploadCropDrawer.svelte";
    import { isFullUploadCrop, type UploadCrop, type UploadEdits } from '@flexicms/core/uploads/edits';
    import type { FormDrawerOpenRequest, OpenFormDrawer } from "@flexicms/core/admin/form-drawer";
    import { AUTOSAVE_REVISION_HEADER } from "@flexicms/core/versions/rest";
    import { livePreviewKey } from "@flexicms/core/preferences";
    import { adminDocumentStatus, autosaveFingerprint, isUnchangedPublished, shouldScheduleAutosave } from "@flexicms/core/versions/admin-state";
    import { resolveConfiguredLabel } from "@flexicms/core/flexi/labels";
    import type { ConfiguredLabel, LivePreviewBreakpoint } from "@flexicms/core/flexi/types";
    import type { DocumentLockState } from "@flexicms/core/locks";
    import { formatRelativeTime } from "@flexicms/core/admin/relative-time";
    import DocumentLockBanner from "./DocumentLockBanner.svelte";
    import { isLockConflict, startLockSession } from "../../locks-client";
    import { fetchPreviewUrl } from "../../lib/preview-client";
    import {
        documentApiViewUrl,
        documentCreateUrl,
        documentItemUrl,
        documentPreviewPayload,
        documentVersionCountUrl,
        documentVersionUrl,
        extractSavedDocument,
        saveMethod,
        schedulePublishPayload,
        type DocumentEntity,
    } from "../../lib/admin/document-endpoints";
    import { createLivePreviewEmitter, type LivePreviewEmitter } from "../../lib/live-preview-emitter";
    import { registerDocFormBridge } from "../../lib/admin-docform-bridge";
    import { resolveFormFieldMeta, validateFormFieldPath } from "../../lib/admin-form-path";
    import {
        collectFormFieldContexts,
        formatAiFieldDraftValue,
        normalizeRichTextFieldValue,
        readDraftPathValue,
    } from "../../lib/admin-form-context";
    import { flattenFieldPaths } from "@flexicms/core/layout";
    import LivePreview from "./LivePreview/LivePreview.svelte";
    import LivePreviewToggler from "./LivePreview/LivePreviewToggler.svelte";

    let {
        i18n,
        localeConfig = null,
        children,
        slug,
        label,
        description = undefined,
        entity = "collection",
        mode,
        fields = [],
        useAsTitle,
        upload = null,
        initial = null,
        previewEnabled = false,
        previewURL = null,
        livePreviewEnabled = false,
        livePreviewInitiallyOpen = false,
        livePreviewURL = null,
        livePreviewBreakpoints = [],
        isAuth = false,
        verifyEnabled = false,
        canSave = true,
        canDelete = false,
        canTrash = false,
        canDuplicate = false,
        announce = "",
        generate = {},
        variantOptionsInitial = null,
        relationshipTargetsInitial = {},
        versionsHref = null,
        versionsCount = 0,
        draftsEnabled = false,
        draftsValidate = false,
        schedulePublishEnabled = false,
        autosaveOptions = { enabled: false, interval: 800, showSaveDraftButton: false },
        revertVersionId = null,
        trashed = false,
        trashEnabled = false,
        deletedAt = null,
        lockState = null,
        lockEndpoint = "",
        lockListURL = "/admin",
        lockDuration = 300,
        embedded = false,
        initialFile = null,
        onClose = undefined,
        onCreated = undefined,
        onSaved = undefined,
        onDeleted = undefined,
        onDuplicated = undefined,
    }: {
        slug: string;
        label: ConfiguredLabel;
        description?: ConfiguredLabel;
        /** Documento de colección o global: cambia endpoints, payloads y cromo. */
        entity?: DocumentEntity;
        mode: "create" | "edit";
        fields: FormFieldMeta[];
        useAsTitle?: string;
        upload?: FormUploadMeta | null;
        initial?: Record<string, unknown> | null;
        /** admin/preview: config declara `admin.preview` para esta colección. */
        previewEnabled?: boolean;
        /** URL inicial resuelta en SSR con el doc guardado (null la oculta). */
        previewURL?: string | null;
        /** live-preview Fase 0: config declara `admin.livePreview` (raíz u override). */
        livePreviewEnabled?: boolean;
        /** Preferencia persistida por colección (cookie), resuelta en SSR. */
        livePreviewInitiallyOpen?: boolean;
        /** URL inicial del iframe resuelta en SSR (null oculta el panel). */
        livePreviewURL?: string | null;
        /** Breakpoints efectivos (merge root→entity) para la toolbar. */
        livePreviewBreakpoints?: LivePreviewBreakpoint[];
        isAuth?: boolean;
        verifyEnabled?: boolean;
        canSave?: boolean;
        canDelete?: boolean;
        /** Puede mover a la papelera aunque no pueda borrar definitivamente (S19). */
        canTrash?: boolean;
        canDuplicate?: boolean;
        announce?: string;
        generate?: Record<string, boolean>;
        variantOptionsInitial?: VariantOptionGroupsBootstrap | null;
        /** Targets/permiso de crear de relationship resueltos en SSR. */
        relationshipTargetsInitial?: RelationshipTargetsBootstrap;
        versionsHref?: string | null;
        versionsCount?: number;
        draftsEnabled?: boolean;
        draftsValidate?: boolean;
        /** V4.11: mostrar los controles de publicación programada. */
        schedulePublishEnabled?: boolean;
        autosaveOptions?: { enabled: boolean; interval: number; showSaveDraftButton: boolean };
        revertVersionId?: string | null;
        trashed?: boolean;
        trashEnabled?: boolean;
        deletedAt?: string | null;
        /** admin/locked-documents: estado resuelto en SSR; null si la feature está off. */
        lockState?: DocumentLockState | null;
        lockEndpoint?: string;
        lockListURL?: string;
        lockDuration?: number;
        embedded?: boolean;
        /** Archivo preselected (drag & drop desde el campo upload) en create. */
        initialFile?: File | null;
        onClose?: () => void;
        onCreated?: (doc: Record<string, unknown>, action: string) => void;
        onSaved?: (doc: Record<string, unknown>, action: string) => void;
        onDeleted?: (id: string) => void;
        onDuplicated?: (doc: Record<string, unknown>) => void;
        i18n?: AdminI18nClientConfig;
        /** Config de localización de contenido (localization/spec R8); null sin `localization`. */
        localeConfig?: AdminLocaleClientConfig | null;
        children?: Snippet;
    } = $props();

    const translation = provideTranslation(i18n);
    const { t } = translation;
    const localeContext = localeConfig ? provideLocale(localeConfig) : undefined;
    const collectionLabel = $derived(resolveConfiguredLabel(label, translation.i18n.language, translation.i18n.fallbackLanguage, slug));
    const resolvedDescription = $derived(
        resolveConfiguredLabel(description, translation.i18n.language, translation.i18n.fallbackLanguage, ''),
    );
    const isGlobal = $derived(entity === "global");

    setContext("flexicms:ownerCollection", () => (isGlobal ? "" : slug));
    setContext("flexicms:ownerGlobal", () => (isGlobal ? slug : ""));
    let relatedDrawer = $state<FormDrawerOpenRequest | null>(null);
    const openFormDrawer: OpenFormDrawer = (next) => {
        relatedDrawer = {
            ...next,
            returnFocus: next.returnFocus ?? (typeof document !== "undefined" ? document.activeElement as HTMLElement : undefined),
        };
    };
    setContext("flexicms:openFormDrawer", openFormDrawer);

    let current = $state<Record<string, unknown> | null>(
        untrack(() => initial),
    );
    const documentTarget = $derived({
        entity,
        slug,
        id: (initial?.id ?? current?.id) as string | number | undefined,
    });
    const apiTabHref = $derived.by(() => {
        const docId = initial?.id ?? current?.id;
        if (mode === "edit" && docId !== undefined && docId !== null && docId !== "") {
            return documentApiViewUrl(documentTarget);
        }
        return documentItemUrl(documentTarget);
    });
    let currentVersionsCount = $state(versionsCount);
    let selectedFiles = $state<File[]>([]);
    let uploadEdits = $state<UploadEdits | null>(null);
    let initialFileApplied = false;
    let cropDrawer = $state<{
        target: 'selected' | 'current';
        fileName: string;
        fileSrc: string;
        mimeType?: string;
    } | null>(null);
    let cropReturnFocus: HTMLElement | null = null;
    let deleteModalOpen = $state(false);
    let skipTrash = $state(false);
    /** En la vista trash, sin permiso de trash o con el checkbox, el borrado es definitivo. */
    const permanentDelete = $derived(trashed || skipTrash || !canTrash);

    // admin/locked-documents R3: lock ajeno → read-only; take over → aviso al
    // lockeador original cuando su guardado/heartbeat recibe un 423.
    let lockReadOnly = $state(false);
    let lockLost = $state(false);
    let lockSession: ReturnType<typeof startLockSession> | null = null;
    const lockDisabled = $derived(lockReadOnly || lockLost);

    // Localización de contenido (localization/spec R8.2–R8.4)
    /** Locale de contenido activo; '' sin `localization` (R1.3). */
    const activeLocale = $derived(localeContext ? localeContext.locale.activeLocale : "");
    /** R8.3: alineación RTL del locale activo en los inputs del formulario. */
    const activeRtl = $derived(localeContext?.locale.rtl === true);
    /** R6.2: `_status` persistido como objeto por locale (colección con drafts + campos localized). */
    const localizedStatus = $derived.by(() => {
        if (!localeContext || !draftsEnabled) return false;
        const status = current?._status;
        return Boolean(status && typeof status === "object" && !Array.isArray(status));
    });
    /** R8.4: estado del locale seleccionado; string único cuando no se localiza. */
    const effectiveStatus = $derived.by(() => {
        const status = current?._status;
        if (localizedStatus && status && typeof status === "object" && !Array.isArray(status)) {
            const byLocale = status as Record<string, unknown>;
            const value = byLocale[activeLocale];
            return typeof value === "string" ? value : "draft";
        }
        return status;
    });

    const statusText = $derived.by(() => {
        const status = adminDocumentStatus(effectiveStatus, Boolean(revertVersionId), mode === "create");
        const translated = status === "Draft" ? t('form.statusDraft') : status === "Changed" ? t('form.statusChanged') : t('form.statusPublished');
        return trashed ? t('form.previously', { status: effectiveStatus === 'draft' ? t('form.statusDraft') : t('form.statusPublished') }) : translated;
    });
    let restoreModalOpen = $state(false);
    let restoreAsPublished = $state(false);
    let selectedPreviewUrl = $state<string | null>(null);
    let previewObjectUrl: string | null = null;
    let filenameEdited = $state(false);
    const hasPendingCrop = $derived(
        Boolean(uploadEdits?.crop && !isFullUploadCrop(uploadEdits.crop)),
    );
    const currentFileUrl = $derived.by(() => {
        if (typeof current?.url === "string" && current.url) return current.url;
        const filename = typeof current?.filename === "string" ? current.filename : "";
        const currentId = current?.id ?? initial?.id;
        if (!filename || currentId === undefined || currentId === null || currentId === "")
            return null;
        return `/api/${encodeURIComponent(slug)}/${encodeURIComponent(String(currentId))}/file/${encodeURIComponent(filename)}`;
    });
    const hasCurrentUpload = $derived(
        typeof current?.filename === "string" && current.filename.length > 0,
    );
    const canSelectUpload = $derived(
        !(mode === "edit" && upload?.hideRemoveFile && hasCurrentUpload),
    );
    const currentPreviewUrl = $derived.by(() => {
        if (typeof current?.thumbnailURL === "string")
            return current.thumbnailURL;
        const sizeName = upload?.adminThumbnail;
        const sizes = current?.sizes;
        if (
            sizeName &&
            sizes &&
            typeof sizes === "object" &&
            !Array.isArray(sizes)
        ) {
            const variant = (sizes as Record<string, unknown>)[sizeName];
            if (
                variant &&
                typeof variant === "object" &&
                typeof (variant as Record<string, unknown>).url === "string"
            ) {
                return (variant as Record<string, unknown>).url as string;
            }
        }
        return currentFileUrl;
    });

    function revokePreviewUrl() {
        if (previewObjectUrl) {
            URL.revokeObjectURL(previewObjectUrl);
            previewObjectUrl = null;
        }
        selectedPreviewUrl = null;
    }

    function createPreviewFor(file: File | undefined) {
        revokePreviewUrl();
        if (file && file.type.startsWith("image/")) {
            previewObjectUrl = URL.createObjectURL(file);
            selectedPreviewUrl = previewObjectUrl;
        }
    }

    function setSelectedFiles(files: File[]) {
        selectedFiles = files;
        uploadEdits = null;
        filenameEdited = false;
        createPreviewFor(files[0]);
    }

    function renameSelectedFile(name: string) {
        const first = selectedFiles[0];
        if (!first) return;
        const renamed = new File([first], name, {
            type: first.type,
            lastModified: first.lastModified,
        });
        selectedFiles = [renamed, ...selectedFiles.slice(1)];
    }

    function clearSelectedFiles() {
        selectedFiles = [];
        uploadEdits = null;
        filenameEdited = false;
        revokePreviewUrl();
    }

    $effect(() => {
        const file = initialFile;
        if (initialFileApplied || !file || !upload) return;
        initialFileApplied = true;
        untrack(() => setSelectedFiles([file]));
    });

    function openUploadCrop(request: {
        target: 'selected' | 'current';
        fileName: string;
        fileSrc: string;
        mimeType?: string;
    }) {
        cropReturnFocus =
            typeof document !== "undefined"
                ? (document.activeElement as HTMLElement | null)
                : null;
        cropDrawer = request;
    }

    function closeUploadCrop() {
        cropDrawer = null;
        const target = cropReturnFocus;
        cropReturnFocus = null;
        if (target) void tick().then(() => target.focus());
    }

    function applyUploadCrop(crop: UploadCrop) {
        uploadEdits = isFullUploadCrop(crop) ? null : { crop };
        closeUploadCrop();
    }

    onDestroy(revokePreviewUrl);

    // Nota: `fmt` debe declararse antes de `draft`/`initDraft()` (TDZ).
    const fmt: DraftFmt = {
        stringify: stringifyDefault,
        resolveDefault: resolveDefaultValue,
    };

    let draft = $state<Record<string, unknown>>(initDraft());
    let autogen = $state<Record<string, boolean>>(initAutogen());
    let fieldErrors = $state<Record<string, string>>({});
    /**
     * Subconjunto de `fieldErrors` originado por una validación de submit (toast
     * general) o por errores de campo del servidor. Los índices de bloque del
     * richText solo se muestran cuando el error pertenece a este mapa; los
     * errores en vivo no muestran número porque no hay toast al que asociarlos.
     */
    let submittedErrors = $state<Record<string, string>>({});
    let changePassword = $state(mode === "create");
    let authPassword = $state("");
    let authConfirmPassword = $state("");
    let unlocking = $state(false);
    let autosaveReady = $state(false);
    let lastSavedAt = $state<string | null>(
        typeof current?.updatedAt === "string" ? current.updatedAt : null,
    );
    // R8.2: huellas de autosave por locale — el borrador de cada locale se
    // compara contra su propia última huella guardada. Una variable compartida
    // hacía que el cambio de locale pareciera una edición y programara un
    // autosave (`_status: 'draft'`) que despublicaba el locale activo.
    let lastAutosaveFingerprints = $state<Record<string, string>>({});
    let lastFailedAutosaveFingerprints = $state<Record<string, string>>({});
    const lastAutosaveFingerprint = $derived(lastAutosaveFingerprints[activeLocale] ?? "");
    const lastFailedAutosaveFingerprint = $derived(lastFailedAutosaveFingerprints[activeLocale] ?? "");
    let lastAutosaveRevision = 0;
    let activeSave = $state(false);
    let scheduleDate = $state("");
    let scheduleBusy = $state(false);
    let activeSavePromise: Promise<void> | null = null;
    let resolveActiveSave: (() => void) | null = null;
    let creatingInitialDraft = $state(false);
    const documentTitle = $derived.by(() => {
        if (isGlobal) return collectionLabel;
        const value = useAsTitle ? draft[useAsTitle] : undefined;
        if (typeof value === "string" && value.trim() !== "") return value;
        if (typeof value === "number" && Number.isFinite(value))
            return String(value);
        if (typeof value === "boolean") return String(value);
        return mode === "edit" ? String(initial?.id ?? "") : "[Untitled]";
    });
    const lastSavedAtValue = $derived(
        lastSavedAt ?? (typeof current?.updatedAt === "string" ? current.updatedAt : null),
    );
    const lastSavedText = $derived(
        lastSavedAtValue
            ? formatRelativeTime(lastSavedAtValue, translation.i18n.language) || "-"
            : "-",
    );

    function nextAutosaveRevision(): number {
        lastAutosaveRevision = Math.max(Date.now() * 1000, lastAutosaveRevision + 1);
        return lastAutosaveRevision;
    }

    async function refreshVersionsCount() {
        if (!versionsHref || mode !== "edit") return;
        if (!isGlobal && (initial?.id === undefined || initial?.id === null)) return;
        try {
            const response = await fetch(documentVersionCountUrl(documentTarget));
            if (!response.ok) return;
            const result: unknown = await response.json();
            if (result && typeof result === "object" && "totalDocs" in result &&
                typeof result.totalDocs === "number") {
                currentVersionsCount = result.totalDocs;
            }
        } catch {
            // A failed count refresh must not turn a successful document save into an error.
        }
    }

    async function refreshEmbeddedDoc(): Promise<Record<string, unknown> | null> {
        if (!embedded || initial?.id === undefined || initial?.id === null) return null;
        try {
            const query = `${draftsEnabled ? "?draft=true" : ""}${localeContext ? `${draftsEnabled ? "&" : "?"}locale=all` : ""}`;
            const response = await fetch(`${documentItemUrl(documentTarget)}${query}`);
            if (!response.ok) return null;
            const refreshed = await response.json() as Record<string, unknown> | null;
            if (!refreshed || typeof refreshed !== "object") return null;
            current = refreshed;
            draft = initDraft(activeLocale);
            return refreshed;
        } catch {
            return null;
        }
    }

    onMount(() => {
        if (announce) toast.success(announce);
        lastAutosaveFingerprints[activeLocale] = autosaveFingerprint(toBody());
        lastPersistedFingerprints[activeLocale] = autosaveFingerprint(toBody());
        if (lastLocale) markDraftSaved(lastLocale);
        if (typeof current?.updatedAt === "string") lastSavedAt = current.updatedAt;
        autosaveReady = true;
        // admin/locked-documents R3.1–R3.3: adquisición al abrir, heartbeat y
        // liberación al salir de la vista de edición.
        if (mode === "edit" && !trashed && lockState?.enabled && lockEndpoint) {
            lockSession = startLockSession({
                endpoint: lockEndpoint,
                initial: lockState,
                durationSeconds: lockDuration,
                onAcquired: () => { lockLost = false; },
                onLost: () => {
                    lockLost = true;
                    lockReadOnly = true;
                    toast.error(t('form.lockLost'));
                },
            });
            window.addEventListener("pagehide", releaseLock);
        }
        // R8.2: el formulario bootstrapea con los mapas por locale completos
        // (`locale=all`, R7.3) para poder alternar entre locales sin recargar.
        // Las páginas normales ya entregan el mapa completo por locale desde SSR.
        // Los formularios embebidos pueden recibir un doc parcial y conservan este
        // bootstrap como fallback.
        if (localeContext && mode === "edit" && embedded && !trashed) {
            void (async () => {
                if (await refreshLocalizedDoc()) {
                    draft = initDraft(activeLocale);
                    markDraftSaved(activeLocale);
                    // El contenido refrescado es el estado persistido del locale:
                    // evita un autosave espurio al hidratar formularios embebidos.
                    const fingerprint = autosaveFingerprint(toBody());
                    lastAutosaveFingerprints[activeLocale] = fingerprint;
                    lastPersistedFingerprints[activeLocale] = fingerprint;
                }
            })();
        }
        if (mode === "create" && draftsEnabled && !upload) {
            creatingInitialDraft = true;
            void (async () => {
                try {
                    await save("draft");
                } catch (error) {
                    toast.error(error instanceof Error ? error.message : String(error));
                } finally {
                    creatingInitialDraft = false;
                }
            })();
        }
        return () => {
            autosaveReady = false;
            if (lockSession) {
                window.removeEventListener("pagehide", releaseLock);
                lockSession.release();
                lockSession = null;
            }
        };
    });

    function releaseLock() {
        lockSession?.release();
    }

    $effect(() => {
        const enabled = mode === "edit" && !trashed && !lockDisabled && draftsEnabled && autosaveOptions.enabled && !upload;
        const fingerprint = autosaveFingerprint(toBody());
        if (!shouldScheduleAutosave({
            enabled,
            ready: autosaveReady,
            saving: activeSave,
            fingerprint,
            lastSavedFingerprint: lastAutosaveFingerprint,
            lastFailedFingerprint: lastFailedAutosaveFingerprint,
        })) return;
        const timer = window.setTimeout(() => {
            void save("autosave");
        }, autosaveOptions.interval);
        return () => window.clearTimeout(timer);
    });

    // admin/preview R3.2–R3.4: la URL inicial viene de SSR; los cambios sin
    // guardar se re-evaluan en el endpoint interno con el mismo ritmo que el
    // autosave. Se conserva la última URL válida hasta que llega la respuesta
    // (sin flicker) y se ignoran respuestas obsoletas.
    let previewUrl = $state<string | null>(previewURL);
    // live-preview Fase 0: estado del panel; el toggler de la barra de acciones
    // lo alterna y la clase `collection-edit--is-live-previewing` reajusta el
    // layout de campos (una sola columna + sidebar sin gutter propio).
    let livePreviewOpen = $state(livePreviewInitiallyOpen);
    /**
     * live-preview: el popup cuenta como preview activo para el toggle, pero
     * sustituye al panel inline. La referencia a la ventana no es reactiva: se
     * vigila con `.closed` porque el popup navega a otro origin.
     */
    let livePreviewPopupWindow: Window | null = null;
    let livePreviewPopupOpen = $state(false);
    let livePreviewFrame: HTMLIFrameElement | null = null;
    let livePreviewUrl = $state<string | null>(livePreviewURL);
    const livePreviewPanelOpen = $derived(
        livePreviewOpen && !livePreviewPopupOpen && Boolean(livePreviewUrl),
    );

    /**
     * R4/R5/R7: emisor compartido con GlobalView. El handshake del frontend
     * habilita el postMessage; el origin se deriva de la URL del iframe/popup.
     */
    const livePreviewEmitter: LivePreviewEmitter = createLivePreviewEmitter({
        getDocument: () => current ?? toBody(),
        getFormState: () => toBody(),
        getTarget: () =>
            livePreviewPopupOpen
                ? livePreviewPopupWindow
                : livePreviewFrame?.contentWindow ?? null,
        getURL: () => livePreviewUrl,
        isActive: () => livePreviewOpen && Boolean(livePreviewUrl),
        payload: () => documentPreviewPayload(
            documentTarget,
            current ?? toBody(),
            activeLocale || undefined,
        ),
        setURL: (url) => { livePreviewUrl = url; },
    });

    $effect(() => {
        const onMessage = (event: MessageEvent) => livePreviewEmitter.handleMessage(event);
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    });

    function closeLivePreviewPopup(): void {
        const popup = livePreviewPopupWindow;
        livePreviewPopupWindow = null;
        livePreviewPopupOpen = false;
        if (popup && !popup.closed) popup.close();
    }

    function handleLivePreviewPopup(popup: Window | null): void {
        if (!popup) return;
        livePreviewPopupWindow = popup;
        livePreviewPopupOpen = true;
    }

    $effect(() => {
        if (!livePreviewPopupOpen) return;
        const timer = window.setInterval(() => {
            if (!livePreviewPopupWindow || livePreviewPopupWindow.closed) {
                window.clearInterval(timer);
                livePreviewPopupWindow = null;
                // El usuario cerró el popup: vuelven el panel inline y su clase.
                livePreviewPopupOpen = false;
            }
        }, 500);
        return () => window.clearInterval(timer);
    });

    $effect(() => {
        // Apagar el toggle desde la barra de acciones cierra también el popup.
        if (!livePreviewOpen && livePreviewPopupOpen) closeLivePreviewPopup();
    });

    $effect(() => {
        // Mejora sobre Payload: ningún popup huérfano al navegar o cerrar el Admin.
        const onUnload = () => closeLivePreviewPopup();
        window.addEventListener("beforeunload", onUnload);
        return () => window.removeEventListener("beforeunload", onUnload);
    });

    /** live-preview: persiste el toggle por colección igual que NAV_OPEN_KEY. */
    function persistLivePreview(open: boolean): void {
        fetch("/api/admin/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key: livePreviewKey(slug), value: open }),
        }).catch(() => {
            // sin persistencia si la petición falla
        });
    }
    let previewRequestID = 0;
    let previewInitialized = false;
    $effect(() => {
        if (!previewEnabled || mode !== "edit" || trashed || embedded) return;
        const doc = toBody();
        const locale = activeLocale || undefined;
        if (!previewInitialized) {
            previewInitialized = true;
            return;
        }
        const timer = window.setTimeout(() => {
            const requestID = ++previewRequestID;
            void fetchPreviewUrl(
                documentPreviewPayload(documentTarget, doc, locale),
            ).then((url) => {
                // La petición más reciente gana: un debounce lento no sobrescribe.
                if (requestID === previewRequestID) previewUrl = url;
            });
        }, autosaveOptions.interval);
        return () => window.clearTimeout(timer);
    });

    // live-preview R5.1: form state sin guardar, inmediato (coalescido a un
    // envío por frame). Solo aplica en modo client-side: el emisor ignora los
    // envíos en modo server (allí el refresco lo dispara save/autosave).
    // `toBody()` se lee aquí para que el efecto se re-ejecute con cada cambio.
    let livePreviewClientInitialized = false;
    $effect(() => {
        if (!livePreviewEnabled || mode !== "edit" || trashed || embedded) return;
        toBody();
        if (!livePreviewClientInitialized) {
            livePreviewClientInitialized = true;
            return;
        }
        if (typeof window.requestAnimationFrame !== "function") {
            void livePreviewEmitter.sendFormState();
            return;
        }
        const frame = window.requestAnimationFrame(() => {
            void livePreviewEmitter.sendFormState();
        });
        return () => window.cancelAnimationFrame(frame);
    });

    /** Contenedores transparentes (layout y groups sin `name`) expandidos a nivel de raíz respetando `condition`
     *  (row/collapsible transparentes; tab con `name` → `group` sintético), con
     *  los hijos de `hidden`/contenedores ocultos ya excluidos a nivel de meta.
     *  Es la vista de DATOS (initDraft, toBody, validate); la UI conserva los contenedores. */
    const operationRoot = $derived(mode === "create" ? "create" : "update");

    const effectiveRoot = $derived.by(() => {
        const out: FormFieldMeta[] = [];
        const walk = (list: readonly FormFieldMeta[]): void => {
            for (const f of list) {
                if (!evalFieldCondition(f, draft, draft, operationRoot, f.name))
                    continue;
                if (f.type === "row" || f.type === "collapsible" || (f.type === "group" && !f.name)) {
                    walk(f.fields ?? []);
                    continue;
                }
                if (f.type === "tabs") {
                    for (const tab of f.tabs ?? []) {
                        if (
                            tab.condition &&
                            !evalFieldCondition(
                                { condition: tab.condition },
                                draft,
                                draft,
                                operationRoot,
                                f.name,
                            )
                        ) {
                            continue;
                        }
                        if (tab.name) out.push(groupFromTab(tab));
                        else walk(tab.fields ?? []);
                    }
                    continue;
                }
                // `ui` es solo-presentación: no aporta valor ni entra en el body.
                if (f.type === "ui") continue;
                out.push(f);
            }
        };
        walk(fields);
        return out;
    });

    function groupFromTab(tab: FormTabsMeta): FormFieldMeta {
        return {
            name: tab.name as string,
            type: "group",
            label: tab.label,
            fields: tab.fields ?? [],
            required: false,
            allowedCreate: true,
            allowedUpdate: true,
            allowedRead: true,
        };
    }

    function stringifyDefault(def: unknown): string {
        if (def === null || def === undefined) return "";
        if (typeof def === "string") return def;
        try {
            return JSON.stringify(def, null, 2);
        } catch {
            return String(def);
        }
    }

    /** R6.3: prefill del defaultValue (estático o función serializada) en create. */
    function resolveDefaultValue(def: unknown): string {
        const value = isSerializedFieldFunction(def)
            ? (rehydrateFieldFunction<() => unknown>(def)?.() ?? null)
            : def;
        return stringifyDefault(value);
    }

    function initAutogen(): Record<string, boolean> {
        const g: Record<string, boolean> = {};
        for (const f of effectiveFields(fields)) {
            if (f.autogenName) g[f.name] = !(generate[f.name] ?? false);
        }
        return g;
    }

    /** `slugify` del campo (serializada); si no, `defaultSlugify`. */
    function slugifyValue(f: FormFieldMeta, source: string): string {
        const custom = rehydrateFieldFunction<
            (args: {
                valueToSlugify: string;
                data: Record<string, unknown>;
            }) => string
        >(f.slugify);
        if (custom) {
            try {
                return custom({ valueToSlugify: source, data: draft });
            } catch {
                // un slugify custom que falla en el cliente no debe romper la edición
            }
        }
        return defaultSlugify(source);
    }

    /** Regenera el slug del campo desde su `useAsSlug` (botón "Regenerar"). */
    function regenerateSlug(f: FormFieldMeta) {
        if (f.useAsSlug)
            draft[f.name] = slugifyValue(f, String(draft[f.useAsSlug] ?? ""));
    }

    function initDraft(locale: string = activeLocale): Record<string, unknown> {
        const d: Record<string, unknown> = {};
        const seed = effectiveFields(fields);
        for (const f of seed) {
            let value = current?.[f.name];
            // R8.2: con `locale: 'all'` el servidor entrega mapas por locale; el
            // formulario edita el valor del locale activo (R7.5 escribe solo ese).
            if (
                locale &&
                f.localized === true &&
                value &&
                typeof value === "object" &&
                !Array.isArray(value)
            ) {
                const byLocale = value as Record<string, unknown>;
                value = Object.hasOwn(byLocale, locale) ? byLocale[locale] : undefined;
            }
            d[f.name] = formatDraftValue(
                f,
                value,
                mode,
                fmt,
                mode === "create",
            );
        }
        return d;
    }

    /**
     * Borradores por locale en memoria (R8.2): al cambiar de locale se
     * conserva en el cliente lo no guardado del locale anterior, con aviso.
     */
    let draftsByLocale: Record<string, Record<string, unknown>> = {};
    let savedDraftFingerprints: Record<string, string> = {};
    let lastLocale = localeContext ? localeContext.locale.activeLocale : "";

    function markDraftSaved(locale: string): void {
        if (!locale) return;
        // Huella de contenido (sin `_status`): el status lo gestionan las
        // acciones publish/unpublish, no las ediciones del borrador.
        savedDraftFingerprints[locale] = autosaveFingerprint(draft);
        delete draftsByLocale[locale];
    }

    /**
     * R8.2: recalcula las líneas base de los demás locales desde el estado
     * persistido (`current` con mapas `locale=all`). Los campos no localizados
     * son compartidos, así que un guardado en un locale los promociona como
     * persistidos para todos y deja de marcar el formulario como sucio o de
     * programar autosaves espurios al cambiar de idioma. Los borradores en
     * memoria de otros locales se conservan: si tienen ediciones propias
     * siguen difiriendo de su nueva línea base.
     */
    function refreshOtherLocaleBaselines(skipLocale = ""): void {
        if (!localeContext) return;
        for (const option of localeContext.locale.locales) {
            const code = option.code;
            if (code === skipLocale) continue;
            const persisted = initDraft(code);
            savedDraftFingerprints[code] = autosaveFingerprint(persisted);
            const fingerprint = autosaveFingerprint(toBody(persisted));
            lastAutosaveFingerprints[code] = fingerprint;
            lastPersistedFingerprints[code] = fingerprint;
        }
    }

    $effect(() => {
        if (!localeContext) return;
        const next = localeContext.locale.activeLocale;
        if (next === lastLocale) return;
        untrack(() => {
            const previousDraft = draft;
            const dirty =
                lastLocale !== "" &&
                autosaveFingerprint(previousDraft) !== (savedDraftFingerprints[lastLocale] ?? "");
            // Con autosave operativo el contenido se persiste solo: no se
            // interrumpe el cambio de locale con el aviso (R8.2). El borrador
            // pendiente queda en memoria y se autosava al volver al locale.
            const autosaveCoversLocale =
                mode === "edit" && !trashed && draftsEnabled && autosaveOptions.enabled && !upload;
            if (dirty) {
                if (!autosaveCoversLocale && !confirm(t('form.unsavedLocaleChanges', { locale: lastLocale }))) {
                    // Vuelve al locale anterior conservando los cambios sin guardar.
                    localeContext.locale.setLocale(lastLocale);
                    return;
                }
                draftsByLocale[lastLocale] = { ...previousDraft };
            }
            lastLocale = next;
            const cachedDraft = draftsByLocale[next];
            const freshDraft = initDraft(next);
            // El `_status` del select es estado derivado del servidor:
            // publish/unpublish (y sus variantes all-locales) lo cambian sin
            // pasar por el borrador. Al restaurar un borrador en memoria se
            // re-sincroniza el status con el persistido del locale; el
            // contenido no guardado se conserva intacto.
            const nextDraft = cachedDraft ? { ...cachedDraft, _status: freshDraft._status } : freshDraft;
            // R8.2: los campos no localizados son compartidos por todos los
            // locales. El borrador destino hereda su valor vivo del locale
            // saliente (aunque aún no esté persistido) en lugar de la copia
            // obsoleta de `current` o del borrador en caché.
            draft = overlaySharedDraftFields(nextDraft, previousDraft, fields);
            // La primera visita a cada locale establece su propia base persistida;
            // no debe compararse contra la cadena vacía como si estuviera sucio.
            // `_status` queda fuera: publish/unpublish cambian el status sin ser
            // ediciones de contenido (el guardado siempre lo sobrescribe).
            savedDraftFingerprints[next] ??= autosaveFingerprint(draft);
            // Sin línea base de autosave/persist, el propio cambio de locale
            // parecería una edición y programaría un autosave espurio (R8.2).
            if (!Object.hasOwn(lastAutosaveFingerprints, next)) {
                lastAutosaveFingerprints[next] = autosaveFingerprint(toBody());
            }
            if (!Object.hasOwn(lastPersistedFingerprints, next)) {
                lastPersistedFingerprints[next] = autosaveFingerprint(toBody());
            }
        });
    });

    /**
     * Fusiona en `current` el documento entregado con `locale=all`: mapas por
     * locale completos y campos no localizados frescos (compartidos entre
     * locales). Conserva claves de `current` que la lectura no devuelva (p. ej.
     * joins populados).
     */
    function mergeLocalizedDoc(fetched: Record<string, unknown>): void {
        current = { ...(current ?? {}), ...fetched };
    }

    /** Recarga los mapas por locale completos tras escribir (R8.2, sin recargar la página). */
    async function refreshLocalizedDoc(): Promise<boolean> {
        if (!localeContext || mode !== "edit") return false;
        if (!isGlobal && (initial?.id === undefined || initial?.id === null)) return false;
        try {
            const res = await fetch(
                `${documentItemUrl(documentTarget)}${draftsEnabled ? "?draft=true&" : "?"}locale=all`,
            );
            if (!res.ok) return false;
            const data: unknown = await res.json();
            if (!data || typeof data !== "object" || Array.isArray(data)) return false;
            mergeLocalizedDoc(data as Record<string, unknown>);
            return true;
        } catch {
            return false;
        }
    }

    /**
     * agent-flows R4.3 (aclarado 2026-12-26): recarga el documento abierto desde
     * el servidor sin recargar la página (no corta el stream del chat). Solo en
     * edición y con el formulario limpio: nunca pisa cambios sin guardar.
     */
    async function refreshDocumentFromServer(): Promise<boolean> {
        if (mode !== "edit" || trashed) return false;
        if (formDirty) return false;
        if (
            !isGlobal &&
            (initial?.id === undefined || initial?.id === null || initial?.id === "")
        ) {
            return false;
        }
        try {
            const res = await fetch(
                `${documentItemUrl(documentTarget)}${draftsEnabled ? "?draft=true" : ""}`,
            );
            if (!res.ok) {
                if (res.status === 404 && typeof window !== "undefined") {
                    // El documento abierto ya no existe (p. ej. borrado desde el chat).
                    window.location.reload();
                }
                return false;
            }
            const data: unknown = await res.json();
            if (!data || typeof data !== "object" || Array.isArray(data)) return false;
            if (formDirty) return false;
            const previousCurrent = current;
            current = data as Record<string, unknown>;
            const localizedRefreshed = localeContext ? await refreshLocalizedDoc() : true;
            if (formDirty) {
                current = previousCurrent;
                return false;
            }
            draft = initDraft(activeLocale);
            fieldErrors = {};
            submittedErrors = {};
            const fingerprint = autosaveFingerprint(toBody());
            savedDraftFingerprints[activeLocale] = autosaveFingerprint(draft);
            lastAutosaveFingerprints[activeLocale] = fingerprint;
            lastPersistedFingerprints[activeLocale] = fingerprint;
            delete lastFailedAutosaveFingerprints[activeLocale];
            delete draftsByLocale[activeLocale];
            if (localizedRefreshed) refreshOtherLocaleBaselines(activeLocale);
            if (typeof data.updatedAt === "string") lastSavedAt = data.updatedAt;
            await refreshVersionsCount();
            refreshReferenceOptions();
            return true;
        } catch {
            return false;
        }
    }

    function syncDraftFromServer() {
        const serverDraft = initDraft();
        for (const f of effectiveFields(fields)) {
            draft[f.name] = preserveDraftKeys(f, draft[f.name], serverDraft[f.name]);
        }
    }

    function containsJoinField(fieldList: readonly FormFieldMeta[]): boolean {
        return fieldList.some(
            (field) =>
                field.type === "join" ||
                containsJoinField(field.fields ?? []) ||
                (field.tabs ?? []).some((tab) =>
                    containsJoinField(tab.fields),
                ) ||
                (field.blocks ?? []).some((block) =>
                    containsJoinField(block.fields),
                ),
        );
    }

    function preserveJoinValues(
        fieldList: readonly FormFieldMeta[],
        previous: Record<string, unknown>,
        updated: Record<string, unknown>,
    ): Record<string, unknown> {
        const out = { ...updated };
        for (const field of effectiveFields(fieldList)) {
            if (field.type === "join") {
                if (
                    out[field.name] === undefined &&
                    previous[field.name] !== undefined
                ) {
                    out[field.name] = previous[field.name];
                }
                continue;
            }
            if (field.type !== "group") continue;
            const previousGroup = previous[field.name];
            const updatedGroup = out[field.name];
            if (
                previousGroup &&
                typeof previousGroup === "object" &&
                !Array.isArray(previousGroup) &&
                updatedGroup &&
                typeof updatedGroup === "object" &&
                !Array.isArray(updatedGroup)
            ) {
                out[field.name] = preserveJoinValues(
                    field.fields ?? [],
                    previousGroup as Record<string, unknown>,
                    updatedGroup as Record<string, unknown>,
                );
            }
        }
        return out;
    }

    function renderable(f: FormFieldMeta): boolean {
        return isFieldRenderable(f, mode);
    }

    function visibleInForm(f: FormFieldMeta): boolean {
        return (
            renderable(f) &&
            evalFieldCondition(f, draft, draft, operationRoot, f.name)
        );
    }

    function setDraftObjectPath(
        source: Record<string, unknown>,
        path: string,
        value: unknown,
    ): Record<string, unknown> | null {
        const parts = path.split(".").filter(Boolean);
        if (parts.length === 0) return null;
        const next: Record<string, unknown> = { ...source };
        let current: Record<string, unknown> | unknown[] = next;
        let cursor: Record<string, unknown> | unknown[] = source;
        for (const part of parts.slice(0, -1)) {
            const index = /^\d+$/.test(part) ? Number(part) : -1;
            const sourceValue =
                index >= 0
                    ? Array.isArray(cursor)
                        ? cursor[index]
                        : undefined
                    : !Array.isArray(cursor)
                      ? cursor[part]
                      : undefined;
            const child = Array.isArray(sourceValue)
                ? [...sourceValue]
                : sourceValue && typeof sourceValue === "object"
                  ? { ...(sourceValue as Record<string, unknown>) }
                  : {};
            if (index >= 0) {
                if (!Array.isArray(current)) return null;
                current[index] = child;
            } else {
                if (Array.isArray(current)) return null;
                current[part] = child;
            }
            current = child as Record<string, unknown> | unknown[];
            cursor = (sourceValue && typeof sourceValue === "object"
                ? sourceValue
                : {}) as Record<string, unknown> | unknown[];
        }
        const last = parts[parts.length - 1];
        const lastIndex = /^\d+$/.test(last) ? Number(last) : -1;
        if (lastIndex >= 0) {
            if (!Array.isArray(current)) return null;
            current[lastIndex] = value;
        } else {
            if (Array.isArray(current)) return null;
            current[last] = value;
        }
        return next;
    }

    function updateDraftPath(path: string, value: unknown) {
        const next = setDraftObjectPath(draft, path, value);
        if (!next) return;
        draft = next;
        fieldErrors[path] = "";
        delete submittedErrors[path];
    }

    function isLocalizedFormPath(path: string): boolean {
        const top = path.split(".")[0];
        if (!top) return false;
        return effectiveFields(fields).some(
            (field) => field.name === top && field.localized === true,
        );
    }

    function cloneDraftForSnapshot(source: Record<string, unknown>): Record<string, unknown> {
        try {
            return structuredClone(source);
        } catch {
            return { ...source };
        }
    }

    /**
     * Escritura del draft para un locale concreto (admin_set_form_fields con
     * `locale`): el locale activo se edita en `draft`; los demás se guardan en
     * `draftsByLocale` con su propia línea base para que al cambiar de locale se
     * vean como cambios pendientes y se puedan guardar.
     */
    function updateDraftPathForLocale(path: string, value: unknown, locale: string) {
        if (!localeContext) {
            throw new Error("Localization is not enabled for this form.");
        }
        const codes = localeContext.locale.locales.map((option) => option.code);
        if (!codes.includes(locale)) {
            throw new Error(`Unknown locale "${locale}". Available locales: ${codes.join(", ")}.`);
        }
        if (!isLocalizedFormPath(path)) {
            throw new Error(
                `Field "${path}" is not localized; omit locale for non-localized fields.`,
            );
        }
        if (locale === activeLocale) {
            updateDraftPath(path, value);
            const normalized = formatAiFieldDraftValue(fields, draft, path, mode, fmt);
            if (normalized) draft[normalized.field] = normalized.value;
            return;
        }
        const fresh = initDraft(locale);
        // Los campos no localizados son compartidos: se parte de su valor vivo
        // del locale activo para no persistir una copia obsoleta al guardar el
        // borrador de otro locale.
        const base = overlaySharedDraftFields(draftsByLocale[locale] ?? fresh, draft, fields);
        const next = setDraftObjectPath(base, path, value);
        if (!next) throw new Error(`Invalid form field path "${path}".`);
        const normalized = formatAiFieldDraftValue(fields, next, path, mode, fmt);
        const result = normalized ? { ...next, [normalized.field]: normalized.value } : next;
        if (!Object.prototype.hasOwnProperty.call(savedDraftFingerprints, locale)) {
            savedDraftFingerprints[locale] = autosaveFingerprint(fresh);
        }
        if (!Object.prototype.hasOwnProperty.call(lastAutosaveFingerprints, locale)) {
            lastAutosaveFingerprints[locale] = autosaveFingerprint(toBody(fresh));
        }
        if (!Object.prototype.hasOwnProperty.call(lastPersistedFingerprints, locale)) {
            lastPersistedFingerprints[locale] = autosaveFingerprint(toBody(fresh));
        }
        draftsByLocale[locale] = result;
    }

    function getDraftValueForLocale(path: string, locale?: string): unknown {
        const target =
            locale && locale !== activeLocale
                ? overlaySharedDraftFields(draftsByLocale[locale] ?? initDraft(locale), draft, fields)
                : draft;
        return readDraftPathValue(target, path);
    }

    function getDraftValuesByLocale(path: string): Record<string, unknown> | undefined {
        if (!localeContext) return undefined;
        const values: Record<string, unknown> = {};
        for (const option of localeContext.locale.locales) {
            const target =
                option.code === activeLocale
                    ? draft
                    : overlaySharedDraftFields(
                        draftsByLocale[option.code] ?? initDraft(option.code),
                        draft,
                        fields,
                    );
            const value = readDraftPathValue(target, path);
            if (value !== undefined) values[option.code] = value;
        }
        return values;
    }

    // Context makes the general custom-field update API available even when a
    // custom component is rendered inside a nested field editor.
    setContext("flexicms:updateDraftPath", updateDraftPath);
    setContext("flexicms:submittedErrors", () => submittedErrors);
    // Keep the populated server document available to custom fields separately
    // from the editable draft, which stores relationship values as IDs.
    setContext("flexicms:initialData", () => current);
    setContext("flexicms:flushDraft", flushDraft);
    // agent-flows R4.3/R4.4: versión reactiva que invalida caches de opciones
    // de relationship/join y fuerza a JoinField a reconsultar el documento.
    let referencesRevision = $state(0);
    setContext("flexicms:referencesRevision", () => referencesRevision);

    function refreshReferenceOptions(): void {
        referencesRevision += 1;
    }

    function referencedCollections(): string[] {
        const out = new Set<string>();
        for (const { field } of flattenFieldPaths(fields as any)) {
            const raw = (field as { relationTo?: unknown }).relationTo;
            if (typeof raw === "string") out.add(raw);
            else if (Array.isArray(raw)) {
                for (const target of raw) {
                    if (typeof target === "string") out.add(target);
                }
            }
            const joinTarget = (field as { collection?: unknown }).collection;
            if (field.type === "join" && typeof joinTarget === "string") out.add(joinTarget);
        }
        return [...out];
    }

    setContext("flexicms:relationshipTargets", relationshipTargetsInitial);

    function refreshJoinDraft(path: string, value: unknown) {
        updateDraftPath(path, value);
    }

    const fieldColumns = $derived(partitionFormFieldsByPosition(fields));
    const mainFields = $derived(fieldColumns.mainFields);
    const sidebarFields = $derived(fieldColumns.sidebarFields);
    const authEmailField = $derived(isAuth ? fields.find((f) => f.name === "email") : undefined);
    const authPasswordField = $derived(isAuth ? fields.find((f) => f.kind === "password") : undefined);
    const renderedAuthEmailField = $derived(
        authEmailField ? { ...authEmailField, label: t("auth.email") } : undefined,
    );
    const renderedAuthPasswordField = $derived(
        authPasswordField
            ? {
                ...authPasswordField,
                label: t("auth.newPassword"),
                required: mode === "create" || changePassword,
            }
            : undefined,
    );
    const authConfirmPasswordField: FormFieldMeta = {
        name: "__authConfirmPassword",
        type: "text",
        label: "",
        required: true,
        kind: "password",
        allowedCreate: true,
        allowedUpdate: true,
        allowedRead: false,
    };
    const visibleMainFields = $derived(
        isAuth ? mainFields.filter((f) => f.name !== "email" && f.kind !== "password") : mainFields,
    );
    const visibleSidebarFields = $derived(
        isAuth ? sidebarFields.filter((f) => f.name !== "email" && f.kind !== "password") : sidebarFields,
    );
    const hasRenderableSidebarFields = $derived(
        visibleSidebarFields.some(visibleInForm),
    );

    function disabledField(f: FormFieldMeta): boolean {
        return isFieldDisabled(f, mode);
    }

    /** Validación en vivo por path (custom serializada + default). */
    function liveValidate(
        path: string,
        f: FormFieldMeta,
        newValue: unknown,
    ): string | undefined {
        return validateFieldMeta(
            f,
            newValue,
            path,
            { mode, id: initial?.id, root: draft, event: "onChange" },
            draft,
        );
    }

    /** Toast de errores de validación con el listado jerárquico de campos. */
    function showValidationErrors(nextErrors: Record<string, string>) {
        const entries = describeFieldErrors(fields, nextErrors, {
            language: translation.i18n.language,
            fallbackLanguage: translation.i18n.fallbackLanguage,
            data: draft,
        });
        if (entries.length === 0) {
            toast.error(t("validation.correctFormErrors"));
            return;
        }
        const items = entries.map((entry) => entry.chain.join(" → "));
        toast.error(t("validation.invalidFields", { count: items.length }), {
            description: FieldErrorList,
            componentProps: { items },
        });
    }

    function errorFrom(data: unknown, status: number): string {
        if (data && typeof data === "object") {
            const record = data as Record<string, unknown>;
            const first = Array.isArray(record.errors)
                ? (record.errors[0] as Record<string, unknown> | undefined)
                : undefined;
            if (first && typeof first.message === "string")
                return first.message;
            if (typeof record.error === "string") return record.error;
        }
        return `HTTP ${status}`;
    }

    async function forceUnlock() {
        const email = String(draft.email ?? current?.email ?? "").trim();
        if (!email) {
            toast.error(t("auth.enterEmail"));
            return;
        }
        if (unlocking) return;

        unlocking = true;
        try {
            const response = await fetch(`/api/${encodeURIComponent(slug)}/unlock`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(errorFrom(data, response.status));
            toast.success(t("notifications.unlocked"));
        } catch (error) {
            toast.error(error instanceof Error ? error.message : String(error));
        } finally {
            unlocking = false;
        }
    }

    function cancelPasswordChange() {
        authPassword = "";
        authConfirmPassword = "";
        changePassword = false;
        if (authPasswordField) delete fieldErrors[authPasswordField.name];
        delete fieldErrors.__authConfirmPassword;
    }

    function authPasswordValidationErrors(): Record<string, string> {
        if (!authPasswordField || (mode !== "create" && !changePassword)) return {};
        if (authPassword === "") return { [authPasswordField.name]: t("auth.enterPassword") };
        if (authConfirmPassword === "") {
            return { __authConfirmPassword: t("auth.enterPassword") };
        }
        if (authPassword !== authConfirmPassword) {
            return { __authConfirmPassword: t("auth.passwordMismatch") };
        }
        return {};
    }

    function toBody(
        source: Record<string, unknown> = draft,
        includeAuthPassword = false,
    ): Record<string, unknown> {
        const body: Record<string, unknown> = {};
        for (const f of effectiveRoot) {
            if (!renderable(f)) continue;
            const raw = source[f.name];
            if (f.autogenName) {
                body[f.autogenName] = !(autogen[f.name] ?? true);
            }
            if (f.kind === "password") {
                if (!includeAuthPassword) continue;
                if (authPassword !== "") body[f.name] = authPassword;
                continue;
            }
            body[f.name] = serializeDraftValue(f, raw);
        }
        return body;
    }

    // Baseline por locale, inicializado durante SSR a partir del borrador que
    // renderizamos: Publish ya aparece desactivado si el locale activo está
    // publicado y sin cambios, y cada locale compara contra su propia huella.
    let lastPersistedFingerprints = $state<Record<string, string>>({
        [activeLocale]: autosaveFingerprint(toBody()),
    });
    const lastPersistedFingerprint = $derived(lastPersistedFingerprints[activeLocale] ?? "");
    const publishUnchanged = $derived(
        draftsEnabled && authPassword === "" && isUnchangedPublished(effectiveStatus, toBody(), lastPersistedFingerprint),
    );
    /**
     * Dirty detection para colecciones sin drafts (p.ej. `versions` sin
     * `drafts`): el botón "Save" solo se activa cuando el body difiere de la
     * última huella persistida. `toBody()` excluye passwords y ficheros, por
     * lo que se comprueban aparte.
     */
    const formDirty = $derived(
        autosaveFingerprint(toBody()) !== lastPersistedFingerprint ||
        authPassword !== "" ||
        selectedFiles.length > 0 ||
        hasPendingCrop,
    );

    // Puente cliente para las adminTools de AdminChat (spec predefined-tools
    // R4.5/R4.6): las islas Svelte no comparten contexto. Solo lectura/edición
    // del draft local; nunca persiste por sí mismo.
    onMount(() => {
        const unregister = registerDocFormBridge({
            updateDraftPath: (path, value) => {
                updateDraftPath(path, value);
                const normalized = formatAiFieldDraftValue(fields, draft, path, mode, fmt);
                if (normalized) draft[normalized.field] = normalized.value;
            },
            updateDraftPathForLocale: (path, value, locale) => {
                updateDraftPathForLocale(path, value, locale);
            },
            validatePath: (path) => validateFormFieldPath(fields, draft, path),
            getFieldMeta: (path) => resolveFormFieldMeta(fields, draft, path),
            normalizeRichTextFieldValue: (path, value) => {
                const meta = resolveFormFieldMeta(fields, draft, path);
                if (!meta || meta.type !== "richText") return value;
                return normalizeRichTextFieldValue(meta, value, mode, fmt);
            },
            snapshot: () => ({
                draft: cloneDraftForSnapshot(draft),
                draftsByLocale: Object.fromEntries(
                    Object.entries(draftsByLocale).map(([code, localeDraft]) => [
                        code,
                        cloneDraftForSnapshot(localeDraft),
                    ]),
                ),
                savedDraftFingerprints: { ...savedDraftFingerprints },
                lastAutosaveFingerprints: { ...lastAutosaveFingerprints },
                lastPersistedFingerprints: { ...lastPersistedFingerprints },
            }),
            restore: (snapshot) => {
                if (!snapshot || typeof snapshot !== "object") return;
                if ("draft" in snapshot && "draftsByLocale" in snapshot) {
                    const state = snapshot as {
                        draft: Record<string, unknown>;
                        draftsByLocale: Record<string, Record<string, unknown>>;
                        savedDraftFingerprints?: Record<string, string>;
                        lastAutosaveFingerprints?: Record<string, string>;
                        lastPersistedFingerprints?: Record<string, string>;
                    };
                    draft = state.draft;
                    draftsByLocale = state.draftsByLocale ?? {};
                    if (state.savedDraftFingerprints) {
                        savedDraftFingerprints = state.savedDraftFingerprints;
                    }
                    if (state.lastAutosaveFingerprints) {
                        lastAutosaveFingerprints = state.lastAutosaveFingerprints;
                    }
                    if (state.lastPersistedFingerprints) {
                        lastPersistedFingerprints = state.lastPersistedFingerprints;
                    }
                    return;
                }
                draft = snapshot as Record<string, unknown>;
            },
            document: {
                ...(isGlobal ? { global: slug } : { collection: slug }),
                ...(initial?.id !== undefined && initial?.id !== null
                    ? { id: String(initial.id) }
                    : {}),
            },
            mode,
            isDirty: () => formDirty || Object.keys(draftsByLocale).length > 0,
            getPreviewUrl: () => previewUrl ?? livePreviewUrl ?? undefined,
            getLocale: () => activeLocale || undefined,
            getAvailableLocales: () =>
                localeContext ? localeContext.locale.locales.map((option) => option.code) : [],
            getDefaultLocale: () => localeContext?.locale.defaultLocale,
            flushDraft,
            getFields: () =>
                collectFormFieldContexts(
                    fields,
                    translation.i18n.language,
                    translation.i18n.fallbackLanguage,
                ),
            getFieldValue: (path, locale) => getDraftValueForLocale(path, locale),
            getFieldValuesByLocale: (path) => getDraftValuesByLocale(path),
            getDraftView: (locale) =>
                locale && locale !== activeLocale
                    ? overlaySharedDraftFields(
                        draftsByLocale[locale] ?? initDraft(locale),
                        draft,
                        fields,
                    )
                    : draft,
            refreshForm: () => refreshReferenceOptions(),
            refreshDocument: () => refreshDocumentFromServer(),
            getReferencedCollections: () => referencedCollections(),
        });
        return () => {
            unregister();
        };
    });

    async function save(action: "default" | "draft" | "publish" | "unpublish" | "autosave" = "default") {
        const saveAction = action === "default" && draftsEnabled ? "publish" : action;
        // R8.2: locale capturado al iniciar el guardado; una respuesta tardía no
        // debe actualizar las huellas del locale que quedó activo.
        const saveLocale = activeLocale;
        if (activeSave) return;
        // Lock ajeno/perdido: el form es de solo lectura, no se guarda nada
        // aunque queden cambios en pantalla (spec R3.5).
        if (lockDisabled) return;
        if (saveAction === "publish" && publishUnchanged) return;
        // Sin drafts, un save sin cambios sobre un doc existente es un no-op:
        // el botón ya está desactivado, esto cubre submits programáticos.
        if (saveAction === "default" && !draftsEnabled && mode === "edit" && !formDirty) return;
        const validationDraft = authPasswordField
            ? { ...draft, [authPasswordField.name]: authPassword }
            : draft;
        const toValidate = effectiveRoot
            .filter(renderable)
            .map((field) =>
                field.kind === "password"
                    ? { ...field, required: mode === "create" || changePassword }
                    : field,
            );
        // El autosave nunca valida ni muestra errores (es una escritura de fondo):
        // la validación se aplica en publicar/guardar explícito y al editar.
        const skipClientValidation =
            saveAction === "autosave" ||
            (draftsEnabled && !draftsValidate && saveAction === "draft");
        if (!skipClientValidation) {
            const nextErrors = collectErrors(toValidate, validationDraft, {
                mode,
                id: initial?.id,
                root: validationDraft,
                event: "submit",
            });
            fieldErrors = nextErrors;
            submittedErrors = nextErrors;
            if (Object.keys(nextErrors).length > 0) {
                showValidationErrors(nextErrors);
                return;
            }
        }
        // Con drafts.validate=false, draft/autosave no validan: se conservan los
        // errores en vivo del campo (hint + borde rojo) hasta corregir o publicar.
        const shouldValidateAuthPassword =
            saveAction !== "autosave" && !creatingInitialDraft &&
            authPasswordField && (mode === "create" || changePassword);
        if (shouldValidateAuthPassword) {
            const passwordErrors = authPasswordValidationErrors();
            if (Object.keys(passwordErrors).length > 0) {
                const nextErrors = { ...fieldErrors, ...passwordErrors };
                fieldErrors = nextErrors;
                submittedErrors = nextErrors;
                showValidationErrors(nextErrors);
                return;
            }
        }
        const body = toBody(draft, saveAction !== "autosave");
        const inputFingerprint = JSON.stringify(body);
        const autosaveInputFingerprint = saveAction === "autosave" ? autosaveFingerprint(body) : "";
        if (draftsEnabled) {
            if (saveAction === "publish") body._status = "published";
            else if (saveAction === "draft" || saveAction === "autosave" || saveAction === "unpublish") body._status = "draft";
        }
        if (upload && mode === "edit" && selectedFiles.length > 0) {
            const currentFilename = String(current?.filename ?? "");
            const draftFilename = String(body.filename ?? "");
            if (filenameEdited && draftFilename !== currentFilename) {
                toast.error(
                    t('form.cannotRenameAndReplace'),
                );
                return;
            }
            delete body.filename;
        }
        let completedUploads = 0;
        const autosaveRevision = saveAction === "autosave" ? nextAutosaveRevision() : undefined;
        activeSavePromise = new Promise<void>((resolve) => {
            resolveActiveSave = resolve;
        });
        activeSave = true;
        let notifiedServerFieldErrors = false;
        try {
            const files =
                mode === "create" && upload?.bulkUpload
                    ? selectedFiles.length > 0
                        ? selectedFiles
                        : [null]
                    : [selectedFiles[0] ?? null];
            let createdId: unknown;
            let createdDoc: Record<string, unknown> | undefined;
            let updatedDoc: Record<string, unknown> | undefined;
            for (const selectedFile of files) {
                const baseURL =
                    mode === "create" && !isGlobal
                        ? documentCreateUrl(slug)
                        : documentItemUrl(documentTarget);
                const query = saveAction === "autosave"
                    ? "?draft=true&autosave=true"
                    : draftsEnabled && (saveAction === "draft" || saveAction === "publish")
                        ? "?draft=true"
                        : "";
                // R7.2/R8.2: la escritura persiste los campos `localized` solo en
                // el locale activo; los demás locales quedan intactos (R7.5).
                const localeQuery = activeLocale
                    ? `${query ? "&" : "?"}locale=${encodeURIComponent(activeLocale)}`
                    : "";
                const editsQuery =
                    upload && hasPendingCrop
                        ? `${query || localeQuery ? "&" : "?"}uploadEdits=${encodeURIComponent(JSON.stringify(uploadEdits))}`
                        : "";
                const url = `${baseURL}${query}${localeQuery}${editsQuery}`;
                let requestBody: BodyInit = JSON.stringify(body);
                const headers: Record<string, string> = {
                    "Content-Type": "application/json",
                };
                if (autosaveRevision !== undefined) headers[AUTOSAVE_REVISION_HEADER] = String(autosaveRevision);
                if (upload) {
                    const form = new FormData();
                    form.set("_payload", JSON.stringify(body));
                    if (selectedFile) form.set("file", selectedFile);
                    requestBody = form;
                    delete (headers as Record<string, string>)["Content-Type"];
                }
                const res = await fetch(url, {
                    method: saveMethod(entity, mode),
                    headers,
                    body: requestBody,
                });
                if (!res.ok) {
                    const data = await res.json().catch(() => null);
                    if (isLockConflict(res.status)) {
                        lockLost = true;
                        lockReadOnly = true;
                        lockSession?.stop();
                        toast.error(t('form.lockLost'));
                    }
                    if (saveAction !== "autosave") {
                        const serverFieldErrors = validationFieldErrorsFromResponse(data);
                        if (Object.keys(serverFieldErrors).length > 0) {
                            fieldErrors = serverFieldErrors;
                            submittedErrors = serverFieldErrors;
                            notifiedServerFieldErrors = true;
                            showValidationErrors(serverFieldErrors);
                        }
                    }
                    throw new Error(errorFrom(data, res.status));
                }
                if (mode === "create") {
                    const data = (await res.json()) as {
                        doc?: Record<string, unknown>;
                    };
                    createdId = data.doc?.id;
                    createdDoc = data.doc;
                    completedUploads += selectedFile ? 1 : 0;
                } else {
                    const data: unknown = await res.json();
                    updatedDoc = extractSavedDocument(entity, data);
                }
            }
            if (mode === "create") {
                if (embedded && createdDoc) {
                    onCreated?.(createdDoc, saveAction);
                    return;
                }
                window.location.replace(
                    `/admin/c/${slug}/${String(createdId ?? "")}?created=1`,
                );
                return;
            }
            let formUnchanged = false;
            if (updatedDoc && typeof updatedDoc === "object") {
                let refreshedDoc = updatedDoc;
                if (containsJoinField(fields)) {
                    let refreshedSuccessfully = false;
                    try {
                        const documentURL = `${documentItemUrl(documentTarget)}${draftsEnabled ? "?draft=true" : ""}`;
                        const refreshed = await fetch(documentURL);
                        if (refreshed.ok) {
                            const data: unknown = await refreshed.json();
                            if (
                                data &&
                                typeof data === "object" &&
                                !Array.isArray(data)
                            ) {
                                refreshedDoc = data as Record<string, unknown>;
                                refreshedSuccessfully = true;
                            }
                        }
                    } catch {
                        // El PATCH ya se guardó; se conserva el join cargado previamente como fallback.
                    }
                    if (!refreshedSuccessfully) {
                        refreshedDoc = preserveJoinValues(
                            fields,
                            current ?? {},
                            refreshedDoc,
                        );
                    }
                }
                // R8.2: si el usuario cambió de locale mientras el guardado
                // estaba en vuelo, la respuesta no debe resetear el borrador
                // ni aplicar huellas al locale activo (que ya es otro).
                formUnchanged =
                    activeLocale === saveLocale &&
                    JSON.stringify(toBody(draft, saveAction !== "autosave")) === inputFingerprint;
                current = refreshedDoc;
                // Tras escribir un locale se recargan los mapas completos (R8.2)
                // y los campos no localizados frescos.
                const localizedRefreshed = await refreshLocalizedDoc();
                if (formUnchanged) {
                    if (saveAction === "autosave") {
                        syncDraftFromServer();
                        // El contenido autosavado está persistido: la línea base
                        // del locale debe reconocerlo para que el aviso de cambios
                        // sin guardar no dispare en falso al cambiar de locale.
                        markDraftSaved(saveLocale);
                    } else {
                        draft = initDraft(activeLocale);
                        markDraftSaved(activeLocale);
                    }
                }
                // Los campos no localizados son compartidos: un guardado en un
                // locale refresca también las líneas base de los demás locales.
                if (!localeContext || localizedRefreshed) {
                    refreshOtherLocaleBaselines(formUnchanged ? saveLocale : "");
                }
            }
            if (embedded && current && updatedDoc) onSaved?.(current, saveAction);
            lastSavedAt = typeof updatedDoc?.updatedAt === "string"
                ? updatedDoc.updatedAt
                : new Date().toISOString();
            if (formUnchanged) {
                const fingerprint = autosaveFingerprint(toBody());
                lastAutosaveFingerprints[saveLocale] = fingerprint;
                lastPersistedFingerprints[saveLocale] = fingerprint;
            }
            await refreshVersionsCount();
            // live-preview R4.1: evento document-level tras save/autosave/publish.
            if (
                livePreviewEnabled && !embedded &&
                (saveAction === "draft" || saveAction === "autosave" || saveAction === "publish" || saveAction === "unpublish")
            ) {
                void livePreviewEmitter.sendDocumentEvent(saveAction);
            }
            if (saveAction === "autosave") {
                delete lastFailedAutosaveFingerprints[saveLocale];
            }
            if (upload?.adminThumbnailFunction && !embedded) {
                window.location.reload();
                return;
            }
            clearSelectedFiles();
            filenameEdited = false;
            if (saveAction !== "autosave" && authPassword !== "") {
                authPassword = "";
                authConfirmPassword = "";
                changePassword = mode === "create";
                if (authPasswordField) delete fieldErrors[authPasswordField.name];
                delete fieldErrors.__authConfirmPassword;
            }
            if (saveAction !== "autosave") {
                if (saveAction === "draft") toast.success(t('notifications.draftSaved'));
                else toast.success(t('notifications.saved'));
            }
        } catch (e) {
            const reason = e instanceof Error ? e.message : String(e);
            if (saveAction === "autosave") {
                lastFailedAutosaveFingerprints[saveLocale] = autosaveInputFingerprint;
            } else if (!notifiedServerFieldErrors) {
                toast.error(
                    completedUploads > 0
                        ? t('notifications.fileUploadPartial', { reason, count: completedUploads })
                        : reason,
                );
            }
        } finally {
            activeSave = false;
            resolveActiveSave?.();
            resolveActiveSave = null;
            activeSavePromise = null;
        }
    }

    /**
     * R8.4/R6.5: body para publicar/despublicar todos los locales. Los campos
     * `localized` viajan como mapas completos por locale (`locale: 'all'`,
     * R7.3): estado persistido + borrador del locale activo + borradores en
     * memoria de los demás locales (R8.2). Sin esto, la acción solo cambiaba
     * el `_status` y la fila principal conservaba el contenido anterior.
     */
    function allLocalesBody(): Record<string, unknown> {
        const body = toBody(draft, true);
        if (!localeContext) return body;
        // El borrador activo manda sobre un stash previo del mismo locale.
        const localeDrafts: Record<string, Record<string, unknown>> = {
            ...draftsByLocale,
            [activeLocale]: draft,
        };
        for (const f of effectiveRoot) {
            if (!renderable(f) || f.localized !== true || f.name === "_status") continue;
            const serverValue = current?.[f.name];
            const map: Record<string, unknown> = {};
            if (serverValue && typeof serverValue === "object" && !Array.isArray(serverValue)) {
                Object.assign(map, serverValue as Record<string, unknown>);
            } else if (serverValue !== undefined && serverValue !== null) {
                // Valor legado sin mapa: se envuelve bajo el defaultLocale, igual
                // que `wrapLocalizedDefaults` en el servidor.
                map[localeContext.locale.defaultLocale] = serverValue;
            }
            for (const [code, localeDraft] of Object.entries(localeDrafts)) {
                map[code] = serializeDraftValue(f, localeDraft[f.name]);
            }
            body[f.name] = map;
        }
        return body;
    }

    /**
     * Tras publicar/despublicar todos los locales, las líneas base de todos
     * los locales reconocen el contenido promocionado: al volver a un locale no
     * reaparecen valores antiguos ni se dispara un autosave espurio.
     */
    function markAllLocalesSaved(): void {
        if (!localeContext) return;
        for (const option of localeContext.locale.locales) {
            const code = option.code;
            const localeDraft = code === activeLocale ? draft : initDraft(code);
            savedDraftFingerprints[code] = autosaveFingerprint(localeDraft);
            const fingerprint = autosaveFingerprint(toBody(localeDraft));
            lastAutosaveFingerprints[code] = fingerprint;
            lastPersistedFingerprints[code] = fingerprint;
            delete draftsByLocale[code];
        }
    }

    /**
     * R8.4: acción equivalente a `publishAllLocales`/`unpublishAllLocales` —
     * fija el `_status` de todos los locales con acceso y promociona también
     * el contenido del formulario de cada locale (R6.5).
     */
    async function saveStatusAllLocales(publish: boolean) {
        if (activeSave || mode !== "edit" || !localizedStatus) return;
        const passwordErrors = authPasswordValidationErrors();
        if (Object.keys(passwordErrors).length > 0) {
            const nextErrors = { ...fieldErrors, ...passwordErrors };
            fieldErrors = nextErrors;
            submittedErrors = nextErrors;
            showValidationErrors(nextErrors);
            return;
        }
        const id = String(initial?.id ?? "");
        if (!isGlobal && !id) return;
        activeSave = true;
        try {
            const body = allLocalesBody();
            body._status = publish ? "published" : "draft";
            const res = await fetch(
                `${documentItemUrl(documentTarget)}?draft=true&${publish ? "publish-all-locales" : "unpublish-all-locales"}=true&locale=all`,
                {
                    method: saveMethod(entity, mode),
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(body),
                },
            );
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw new Error(errorFrom(data, res.status));
            }
            const savedDoc = extractSavedDocument(entity, await res.json());
            if (savedDoc) current = savedDoc;
            await refreshLocalizedDoc();
            // Refresca el borrador del locale activo y las líneas base de todos
            // los locales: el contenido promocionado es el estado persistido.
            draft = initDraft(activeLocale);
            markAllLocalesSaved();
            if (authPassword !== "") cancelPasswordChange();
            const savedAt = savedDoc?.updatedAt;
            lastSavedAt = typeof savedAt === "string" ? savedAt : new Date().toISOString();
            await refreshVersionsCount();
            toast.success(t('notifications.saved'));
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e));
        } finally {
            activeSave = false;
        }
    }

    /**
     * V4.11: programa publish/unpublish en el futuro sin alterar el documento
     * actual. El worker ejecutará el job cuando venza `waitUntil`.
     */
    async function scheduleStatus(status: "published" | "draft") {
        const id = String(initial?.id ?? "");
        if ((!isGlobal && !id) || !scheduleDate) {
            toast.error(t('form.scheduleDateRequired'));
            return;
        }
        scheduleBusy = true;
        try {
            const res = await fetch("/api/flexicms-jobs/schedule-publish", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(
                    schedulePublishPayload(documentTarget, {
                        status,
                        waitUntil: new Date(scheduleDate).toISOString(),
                        allLocales: localizedStatus,
                    }),
                ),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw new Error(errorFrom(data, res.status));
            }
            toast.success(t('form.scheduled'));
            scheduleDate = "";
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e));
        } finally {
            scheduleBusy = false;
        }
    }

    /** Ensure custom actions operate on the latest persisted draft snapshot. */
    async function flushDraft(): Promise<void> {
        if (!draftsEnabled) return;
        if (activeSave && activeSavePromise) await activeSavePromise;

        const fingerprint = autosaveFingerprint(toBody());
        if (fingerprint === lastAutosaveFingerprint) return;

        await save(autosaveOptions.enabled ? "autosave" : "draft");
        if (fingerprint !== lastAutosaveFingerprint) {
            throw new Error("No se pudo guardar el borrador del producto. Espera a que termine el guardado e inténtalo de nuevo.");
        }
    }

    function remove() {
        if (isGlobal) return;
        skipTrash = false;
        deleteModalOpen = true;
    }

    async function confirmRemove() {
        const id = String(initial?.id ?? "");
        if (!id) return;
        try {
            const res = await fetch(`/api/${slug}/${encodeURIComponent(id)}`, {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(permanentDelete ? { trash: false } : {}),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw new Error(errorFrom(data, res.status));
            }
            deleteModalOpen = false;
            if (embedded) {
                onDeleted?.(id);
                return;
            }
            window.location.assign(`/admin/c/${slug}`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e));
        }
    }

    async function confirmRestore() {
        try {
            const res = await fetch(`/api/${slug}/${initial?.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ restore: true, restoreAsPublished }),
            });
            const result = await res.json().catch(() => null);
            if (!res.ok) {
                toast.error(result?.errors?.[0]?.message ?? result?.error ?? t('form.restoreFailed', { status: res.status }));
                return;
            }
            if (result?.doc?.deletedAt != null) {
                toast.error(t('form.restoreDidNotClear'));
                return;
            }
            restoreModalOpen = false;
            window.location.href = `/admin/c/${slug}/${initial?.id}`;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : String(error));
        }
    }

    async function revertToPublished() {
        if (!revertVersionId || !confirm(t('form.revertConfirm'))) return;
        try {
            const res = await fetch(documentVersionUrl(documentTarget, revertVersionId), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
            });
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw new Error(errorFrom(data, res.status));
            }
            toast.success(t('notifications.revertedToPublished'));
            if (embedded) {
                const refreshed = await refreshEmbeddedDoc();
                if (refreshed) onSaved?.(refreshed, "revert");
            } else {
                window.location.reload();
            }
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e));
        }
    }

    async function removeUploadFile() {
        if (
            !confirm(
                t('form.removeFileConfirm'),
            )
        )
            return;
        try {
            const res = await fetch(
                `/api/${slug}/${String(initial?.id)}/file`,
                {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                },
            );
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw new Error(errorFrom(data, res.status));
            }
            const data = (await res.json()) as {
                doc?: Record<string, unknown>;
            };
            if (data.doc) {
                current = data.doc;
                draft = initDraft();
            }
            clearSelectedFiles();
            filenameEdited = false;
            if (upload?.adminThumbnailFunction && !embedded) {
                window.location.reload();
                return;
            }
            if (embedded && current) onSaved?.(current, "removeUpload");
            toast.success(t('notifications.fileRemoved'));
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e));
        }
    }

    async function duplicate() {
        if (isGlobal) return;
        try {
            const res = await fetch(
                `/api/${slug}/${String(initial?.id)}/duplicate`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                },
            );
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw new Error(errorFrom(data, res.status));
            }
            const data = (await res.json()) as { doc?: Record<string, unknown> & { id?: unknown } };
            if (embedded && data.doc) {
                onDuplicated?.(data.doc);
                return;
            }
            window.location.assign(
                `/admin/c/${slug}/${String(data.doc?.id ?? "")}`,
            );
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e));
        }
    }

    /**
     * Acciones secundarias del menú "más" junto a Save/Publish. Se construyen
     * con las mismas condiciones que antes tenían los botones inline (drafts,
     * localización, permisos y lock); en trash no se muestra el menú.
     */
    const moreActions = $derived.by(() => {
        if (trashed || mode !== "edit") return [];
        const items: { label: string; onSelect: () => void; disabled?: boolean }[] = [];
        if (draftsEnabled && effectiveStatus === "published") {
            items.push({
                label: t('form.unpublish'),
                onSelect: () => save("unpublish"),
                disabled: !canSave || lockDisabled,
            });
        }
        if (draftsEnabled && localizedStatus && canSave) {
            items.push({
                label: t('form.publishAllLocales'),
                onSelect: () => saveStatusAllLocales(true),
                disabled: activeSave || lockDisabled,
            });
            if (effectiveStatus === "published") {
                items.push({
                    label: t('form.unpublishAllLocales'),
                    onSelect: () => saveStatusAllLocales(false),
                    disabled: activeSave || lockDisabled,
                });
            }
        }
        if (canDuplicate) {
            items.push({ label: t('general.duplicate'), onSelect: duplicate });
        }
        if (canDelete || canTrash) {
            items.push({ label: t('general.delete'), onSelect: remove });
        }
        return items;
    });
</script>

<section class="admin-docform" class:embedded={embedded} class:collection-edit--is-live-previewing={livePreviewPanelOpen}>
    {#if !embedded}<Toaster position="bottom-right" richColors />{/if}

    <div class="doc-header" class:gutter--left={!embedded} class:gutter--right={!embedded}>
        <div class="doc-header__header">
            <h1 class="doc-header__title render-title" data-doc-id={initial?.id} title={documentTitle}>
                {documentTitle}
            </h1>
            {#if embedded}
                {#if mode === "edit" && initial?.id !== undefined && initial?.id !== null}
                    <span class="admin-docform-id">ID: {String(initial.id)}</span>
                {:else if mode === "create"}
                    <span class="admin-docform-create-context">{t('form.creatingNew', { label: collectionLabel })}</span>
                {/if}
            {:else}
                <!-- <a class="admin-docform-back" href={`/admin/c/${slug}`}>{t('form.backTo', { label: collectionLabel })}</a> -->
                <div class="doc-tabs">
                    <div class="doc-tabs__tabs-container">
                        <ul class="doc-tabs__tabs">
                            <div aria-disabled="true" aria-label={t('version.edit')} class="btn doc-tab doc-tab--active btn--icon-style-without-border btn--size-medium btn--withoutPopup btn--no-margin btn--style-tab btn--disabled btn--withoutPopup" title={t('version.edit')}>
                                <span class="btn__content">
                                    <span class="btn__label">
                                        <span class="doc-tab__label">{t('version.edit')}</span>
                                    </span>
                                </span>
                            </div>

                            {#if versionsHref}
                                <a
                                type="button"
                                aria-disabled="false"
                                aria-label={t('version.versions')}
                                class="btn doc-tab btn--icon-style-without-border btn--size-medium btn--withoutPopup btn--no-margin btn--style-tab btn--withoutPopup"
                                title={t('version.versions')}
                                href={versionsHref}
                                target={embedded ? "_blank" : undefined}
                                rel={embedded ? "noopener noreferrer" : undefined}
                                >
                                    <span class="btn__content">
                                        <span class="btn__label">
                                            <span class="doc-tab__label">
                                                {t('version.versions')}&nbsp;<span class="pill-version-count">{currentVersionsCount}</span>
                                            </span>
                                        </span>
                                    </span>
                                </a>
                            {/if}

                            <a
                                type="button"
                                aria-disabled="false"
                                aria-label="API"
                                class="btn doc-tab btn--icon-style-without-border btn--size-medium btn--withoutPopup btn--no-margin btn--style-tab btn--withoutPopup"
                                title="API"
                                href={apiTabHref}
                                target={mode === "edit" ? undefined : "_blank"}
                                rel={mode === "edit" ? undefined : "noopener noreferrer"}
                            >
                                <span class="btn__content">
                                    <span class="btn__label">
                                        <span class="doc-tab__label">API</span>
                                    </span>
                                </span>
                            </a>
                        </ul>
                    </div>
                </div>
            {/if}
        </div>
        {#if resolvedDescription}
            <div class="doc-header__after-header">
                <div class="custom-view-description">{resolvedDescription}</div>
            </div>
        {/if}
    </div>

    {#if lockState?.enabled}
        <DocumentLockBanner
            {lockState}
            label={collectionLabel}
            listURL={lockListURL}
            endpoint={lockEndpoint}
            readOnly={lockReadOnly}
            lost={lockLost}
            onReadOnly={() => { lockReadOnly = true; }}
            onTakeOver={() => { lockLost = false; }}
        />
    {/if}

    <form
        novalidate
        class="admin-docform-form"
        class:creatingInitialDraft={creatingInitialDraft}
        dir={activeRtl ? "rtl" : undefined}
        onsubmit={(e) => {
            e.preventDefault();
            // Un documento en papelera es read-only (S12): Enter en un campo no
            // debe guardar nada.
            if (trashed || lockDisabled) return;
            save();
        }}
    >
        <div class="admin-docform-actions" class:gutter--left={!embedded} class:gutter--right={!embedded}>
            <div class="admin-docform-actions__left">
                {#snippet statusRevertAction()}
                    {#if mode === "edit" && !trashed && effectiveStatus === "draft" && revertVersionId}
                        <span class="status-separator" aria-hidden="true">—</span>
                        <button type="button" class="admin-docform-revert" onclick={revertToPublished} disabled={!canSave || lockDisabled}>
                            {t('form.revertToPublished')}
                        </button>
                    {/if}
                {/snippet}
                {#if isGlobal}
                    {#if draftsEnabled}
                        <div>
                            <span class="status-label">{t('form.status')}</span>
                            <span class="status-value">{statusText}</span>
                            {@render statusRevertAction()}
                        </div>
                        <div aria-live="polite">
                            <span class="status-label">{t('form.lastSaved')}</span>
                            <span class="status-value">{lastSavedText}</span>
                        </div>
                    {/if}
                {:else}
                    {#if draftsEnabled}
                        <div>
                            <span class="status-label">{t('form.status')}</span>
                            <span class="status-value">{statusText}</span>
                            {@render statusRevertAction()}
                        </div>
                    {/if}
                    {#if creatingInitialDraft}
                        <div role="status" aria-live="polite">{t('form.creatingDraft')}</div>
                    {/if}

                    {#if !trashed}
                        <div>
                            <span class="status-label">{t('form.lastSaved')}</span>
                            <span class="status-value">{lastSavedText}</span>
                        </div>
                    {/if}

                    {#if trashed}
                        <div>
                            <span class="status-label">{t('form.deleted')}</span> <span class="status-value">{deletedAt ? new Date(String(deletedAt)).toLocaleString(translation.i18n.language) : "-"}</span>
                        </div>
                    {/if}
                    <div>
                        <span class="status-label">{t('form.created')}</span> <span class="status-value">{current?.createdAt ? new Date(String(current.createdAt)).toLocaleString(translation.i18n.language) : "-"}</span>
                    </div>
                {/if}
            </div>

            <div class="admin-docform-actions__right">
                {#if trashed}
                    {#if canDelete}
                        <button type="button" class="admin-docform-secondary" onclick={() => (deleteModalOpen = true)}>{t('form.permanentlyDelete')}</button>
                    {/if}
                    {#if canTrash}
                        <button type="button" class="admin-docform-save" onclick={() => (restoreModalOpen = true)}>{t('general.restore')}</button>
                    {/if}
                {:else if draftsEnabled}
                    {#if mode === "create" || !autosaveOptions.enabled || autosaveOptions.showSaveDraftButton}
                        <button type="button" class="admin-docform-secondary" onclick={() => save("draft")} disabled={activeSave || lockDisabled || (!canSave && mode === "edit")}>
                            {t('form.saveAsDraft')}
                        </button>
                    {/if}
                    {#if livePreviewEnabled && livePreviewUrl}
                        <LivePreviewToggler bind:open={livePreviewOpen} onToggle={persistLivePreview} label={t('form.livePreview')} exitLabel={t('form.exitLivePreview')} />
                    {/if}
                    {#if previewEnabled && previewUrl}
                        <a
                            aria-label={t('form.preview')}
                            class="preview-btn"
                            href={previewUrl}
                            id="preview-button"
                            target="_blank"
                            title={t('form.preview')}
                            rel="noopener noreferrer"
                        >
                            <svg class="icon icon--externalLink" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path class="stroke" d="M16 10.6667V14.6667C16 15.0203 15.8595 15.3594 15.6095 15.6095C15.3594 15.8595 15.0203 16 14.6667 16H5.33333C4.97971 16 4.64057 15.8595 4.39052 15.6095C4.14048 15.3594 4 15.0203 4 14.6667V5.33333C4 4.97971 4.14048 4.64057 4.39052 4.39052C4.64057 4.14048 4.97971 4 5.33333 4H9.33333M16 4L10 10M16 4H12M16 4V8" stroke-linecap="square"></path></svg>
                        </a>
                    {/if}
                    <button type="submit" class="admin-docform-save" disabled={(!canSave && mode === "edit") || activeSave || lockDisabled || publishUnchanged}>
                        {mode === "edit" ? t('form.publishChanges') : t('form.publish')}
                    </button>
                    {#if schedulePublishEnabled && mode === "edit" && canSave}
                        <div class="admin-docform-schedule">
                            <label class="admin-docform-schedule__label" for="schedule-publish-date">
                                {t('form.scheduleDate')}
                                <input id="schedule-publish-date" type="datetime-local" bind:value={scheduleDate} disabled={scheduleBusy || lockDisabled} />
                            </label>
                            <button type="button" class="admin-docform-secondary" onclick={() => scheduleStatus("published")} disabled={scheduleBusy || lockDisabled || !scheduleDate}>
                                {t('form.schedulePublish')}
                            </button>
                            <button type="button" class="admin-docform-secondary" onclick={() => scheduleStatus("draft")} disabled={scheduleBusy || lockDisabled || !scheduleDate}>
                                {t('form.scheduleUnpublish')}
                            </button>
                        </div>
                    {/if}
                {:else}
                    {#if livePreviewEnabled && livePreviewUrl}
                        <LivePreviewToggler bind:open={livePreviewOpen} onToggle={persistLivePreview} label={t('form.livePreview')} exitLabel={t('form.exitLivePreview')} />
                    {/if}
                    {#if previewEnabled && previewUrl}
                        <a
                            aria-label={t('form.preview')}
                            class="preview-btn"
                            href={previewUrl}
                            id="preview-button"
                            target="_blank"
                            title={t('form.preview')}
                            rel="noopener noreferrer"
                        >
                            <svg class="icon icon--externalLink" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path class="stroke" d="M16 10.6667V14.6667C16 15.0203 15.8595 15.3594 15.6095 15.6095C15.3594 15.8595 15.0203 16 14.6667 16H5.33333C4.97971 16 4.64057 15.8595 4.39052 15.6095C4.14048 15.3594 4 15.0203 4 14.6667V5.33333C4 4.97971 4.14048 4.64057 4.39052 4.39052C4.64057 4.14048 4.97971 4 5.33333 4H9.33333M16 4L10 10M16 4H12M16 4V8" stroke-linecap="square"></path></svg>
                        </a>
                    {/if}
                    <button type="submit" class="admin-docform-save" disabled={activeSave || lockDisabled || (!canSave && mode === "edit") || (mode === "edit" && !formDirty)}>
                        {t('general.save')}
                    </button>
                {/if}

                {#if !trashed}
                    <MoreActionsMenu label={t('general.actions')} actions={moreActions} />
                {/if}
            </div>

            <div class="admin-docform-divider"></div>
        </div>

        {#snippet renderField(f: FormFieldMeta)}
            {#if renderable(f)}
                <FieldRenderer
                    field={f}
                    path={f.name}
                    value={draft[f.name]}
                    initialValue={current?.[f.name]}
                    {variantOptionsInitial}
                    onJoinRefresh={refreshJoinDraft}
                    {draftsEnabled}
                    data={draft}
                    sibling={draft}
                    errors={fieldErrors}
                    {mode}
                    id={initial?.id}
                    disabled={disabledField(f) || creatingInitialDraft}
                    autogenActive={f.autogenName
                        ? (autogen[f.name] ?? true)
                        : false}
                    onAutogenToggle={(checked) => {
                        autogen[f.name] = checked;
                    }}
                    onRegenerate={f.autogenName && f.useAsSlug
                        ? () => regenerateSlug(f)
                        : undefined}
                    oninput={(path, value) => {
                        draft[path] = value;
                        if (upload && path === "filename")
                            filenameEdited = true;
                    }}
                    {liveValidate}
                />
            {/if}
        {/snippet}

        <fieldset
            class="admin-docform-readonly"
            disabled={trashed || lockDisabled}
        >
            <div
                class="admin-docform-fields-layout"
                class:has-sidebar={hasRenderableSidebarFields}
            >
                <div class="admin-docform-main-fields" class:gutter--left={!embedded} class:gutter--right={!embedded}>
                    {#if trashed}
                        <div class="trash-banner"><svg class="icon icon--trash" fill="none" height="20" viewBox="0 0 20 20" width="20" xmlns="http://www.w3.org/2000/svg"><path d="M4.1499 6.1H15.8499M14.5499 6.1V15.2C14.5499 15.85 13.8999 16.5 13.2499 16.5H6.7499C6.0999 16.5 5.4499 15.85 5.4499 15.2V6.1M7.3999 6.1V4.8C7.3999 4.15 8.0499 3.5 8.6999 3.5H11.2999C11.9499 3.5 12.5999 4.15 12.5999 4.8V6.1M8.6999 9.35V13.25M11.2999 9.35V13.25" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path></svg><p>This {collectionLabel} is trashed and is read-only. Restore it to edit it again.</p></div>
                    {/if}

                    {#if isAuth}
                        <div class="auth-fields collection-edit__auth">
                            {#if authEmailField && renderedAuthEmailField && renderable(authEmailField)}
                                <FieldRenderer
                                    field={renderedAuthEmailField}
                                    path={authEmailField.name}
                                    value={draft[authEmailField.name]}
                                    initialValue={current?.[authEmailField.name]}
                                    data={draft}
                                    sibling={draft}
                                    errors={fieldErrors}
                                    {mode}
                                    id={initial?.id}
                                    disabled={disabledField(authEmailField) || creatingInitialDraft}
                                    hideUniqueHint={true}
                                    oninput={(path, value) => {
                                        draft[path] = value;
                                    }}
                                    {liveValidate}
                                />
                            {/if}

                            {#if mode === "create" || changePassword}
                                {#if renderedAuthPasswordField}
                                    <FieldRenderer
                                        field={renderedAuthPasswordField}
                                        path={renderedAuthPasswordField.name}
                                        value={authPassword}
                                        data={draft}
                                        sibling={draft}
                                        errors={fieldErrors}
                                        {mode}
                                        id={initial?.id}
                                        disabled={activeSave || creatingInitialDraft}
                                        passwordPlaceholder=""
                                        oninput={(path, value) => {
                                            authPassword = String(value ?? "");
                                            fieldErrors[path] = "";
                                        }}
                                    />
                                {/if}
                                <FieldRenderer
                                    field={{ ...authConfirmPasswordField, label: t("auth.confirmPassword") }}
                                    path={authConfirmPasswordField.name}
                                    value={authConfirmPassword}
                                    data={draft}
                                    sibling={draft}
                                    errors={fieldErrors}
                                    {mode}
                                    id={initial?.id}
                                    disabled={activeSave || creatingInitialDraft}
                                    passwordPlaceholder=""
                                    oninput={(path, value) => {
                                        authConfirmPassword = String(value ?? "");
                                        fieldErrors[path] = "";
                                    }}
                                />
                            {:else}
                                <div class="auth-fields__actions">
                                    <button
                                        type="button"
                                        class="admin-docform-secondary"
                                        disabled={activeSave || lockDisabled}
                                        onclick={() => (changePassword = true)}
                                    >{t("auth.changePassword")}</button>
                                    <button
                                        type="button"
                                        class="admin-docform-secondary"
                                        disabled={unlocking || activeSave}
                                        onclick={forceUnlock}
                                    >{t("auth.forceUnlock")}</button>
                                </div>
                            {/if}

                            {#if mode === "edit" && changePassword}
                                <div class="auth-fields__actions">
                                    <button
                                        type="button"
                                        class="admin-docform-secondary"
                                        disabled={activeSave || lockDisabled}
                                        onclick={cancelPasswordChange}
                                    >{t("general.cancel")}</button>
                                </div>
                            {/if}
                        </div>
                    {/if}

                    {#if upload}
                        <div class="render-upload">
                            <UploadFieldWidget
                                upload={upload}
                                slug={slug}
                                id={initial?.id ?? current?.id}
                                mode={mode}
                                current={current}
                                selectedFiles={selectedFiles}
                                selectedPreviewUrl={selectedPreviewUrl}
                                currentFileUrl={currentFileUrl}
                                currentPreviewUrl={currentPreviewUrl}
                                canSelect={canSelectUpload}
                                canRemoveCurrent={mode === "edit" && canSave}
                                disabled={trashed || lockDisabled}
                                uploadEdits={uploadEdits}
                                onfileschange={setSelectedFiles}
                                onrename={renameSelectedFile}
                                onremovecurrent={removeUploadFile}
                                oncroprequest={openUploadCrop}
                            />
                        </div>
                    {/if}

                    <div class="render-fields">
                        {#each visibleMainFields as f, i (f.name || `main-layout-frame-${i}`)}
                            {@render renderField(f)}
                        {/each}
                    </div>
                </div>
                {#if hasRenderableSidebarFields}
                    <aside
                        class="admin-docform-sidebar"
                        aria-label={t('fields.sidebarFields')}
                    >
                        {#each visibleSidebarFields as f, i (f.name || `sidebar-layout-frame-${i}`)}
                            {@render renderField(f)}
                        {/each}
                    </aside>
                {/if}
            </div>

            {#if livePreviewPanelOpen}
                <LivePreview
                    open={livePreviewPanelOpen}
                    url={livePreviewUrl}
                    breakpoints={livePreviewBreakpoints}
                    onPopupOpen={handleLivePreviewPopup}
                    onFrameLoad={(frame) => { livePreviewFrame = frame; }}
                />
            {/if}
        </fieldset>
        {@render children?.()}
</form>
    {#if relatedDrawer}
        <FormDrawer request={relatedDrawer} onClose={() => (relatedDrawer = null)} localeConfig={localeConfig} />
    {/if}
    {#if cropDrawer}
        <UploadCropDrawer
            fileName={cropDrawer.fileName}
            fileSrc={cropDrawer.fileSrc}
            initialCrop={uploadEdits?.crop ?? null}
            onCancel={closeUploadCrop}
            onApply={applyUploadCrop}
        />
    {/if}
</section>

<ConfirmModal
    open={deleteModalOpen}
    title={t('form.confirmDeletion')}
    message={!canTrash || trashed
        ? t('form.confirmDeletePermanent', { title: String(current?.title ?? initial?.title ?? t('form.thisDocument')) })
        : trashEnabled
            ? t('form.confirmMoveToTrash', { title: String(current?.title ?? initial?.title ?? t('form.thisDocument')) })
            : t('form.confirmDelete', { title: String(current?.title ?? initial?.title ?? t('form.thisDocument')) })}
    checkboxLabel={!trashed && trashEnabled && canTrash && canDelete ? t('form.skipTrash') : null}
    bind:checked={skipTrash}
    onCancel={() => (deleteModalOpen = false)}
    onConfirm={confirmRemove}
/>
<ConfirmModal
    open={restoreModalOpen}
    title={t('form.confirmRestoration')}
    message={t('form.confirmRestore', { title: String(current?.title ?? initial?.title ?? t('form.thisDocument')) })}
    checkboxLabel={t('form.restoreAsPublished')}
    bind:checked={restoreAsPublished}
    onCancel={() => (restoreModalOpen = false)}
    onConfirm={confirmRestore}
/>
<style>
    /* El fieldset solo aporta el `disabled` sobre los campos cuando el documento
       está en papelera: no debe cambiar el layout ni dibujar borde propio.
       live-preview: fila flex para que el panel (sticky, 60%) quede a la derecha
       de la columna de campos cuando está abierto. */
    .admin-docform-readonly {
        display: flex;
        min-inline-size: 0;
        margin: 0;
        padding: 0;
        border: 0;
        flex: auto;
    }

    .admin-docform {
        height: 100%;
        display: flex;
        flex-direction: column;
    }

    .doc-header__header {
        align-items: center;
        gap: calc(var(--base) / 2);
        display: flex;
        flex-wrap: wrap;
    }

    .render-title {
        display: inline-block;
    }

    .doc-header__title {
        white-space: nowrap;
        text-overflow: ellipsis;
        padding-bottom: calc(var(--base) * .4);
        vertical-align: top;
        flex-grow: 1;
        margin: 0;
        padding-bottom: 0;
        overflow: hidden;
    }

    .doc-tabs {
        display: flex;
    }

    .doc-tabs__tabs {
        gap: calc(var(--base) / 2);
        align-items: center;
        margin: 0;
        padding-left: 0;
        list-style: none;
        display: flex;
    }

    .doc-tab__label {
        width: 100%;
        height: 100%;
        line-height: calc(var(--base) * 1.2);
        align-items: center;
        gap: 4px;
        display: flex;
        position: relative;
    }

    .doc-header__after-header {
        padding-top: calc(var(--base) * .8);
    }

    .admin-docform-id,
    .admin-docform-create-context {
        margin-inline-start: var(--admin-space-2);
        padding: 0.25rem 0.5rem;
        border-radius: var(--admin-radius-sm);
        background: var(--admin-bg-subtle, #e5e7eb);
        color: var(--admin-fg-muted);
        font-size: 0.85rem;
        white-space: nowrap;
    }

    .admin-docform-back {
        margin-inline-start: auto;
        color: var(--admin-accent);
        font-size: 0.9rem;
        text-decoration: none;
    }

    .admin-docform-back:hover {
        text-decoration: underline;
    }

    .admin-docform-form {
        display: flex;
        flex: auto;
        flex-direction: column;
    }

    .auth-fields {
        padding: calc(var(--base) * 2);
        background: var(--theme-elevation-50);
        gap: var(--base);
        flex-direction: column;
        display: flex;

        :global {
            .field-type {
                margin-bottom: 0;
            }
        }
    }

    .collection-edit__auth {
        border-radius: var(--style-radius-s);
        margin-bottom: 32px;
    }

    .auth-fields__actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--admin-space-2);
    }

    .admin-docform-form.creatingInitialDraft :global(.field-label .fw-hint) {
        display: none;
    }

    .admin-docform-fields-layout {
        --main-border: 1px solid var(--theme-elevation-100);
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        flex: auto;
        height: 100%;
    }

    .admin-docform-fields-layout.has-sidebar {
        --main-width: 66.66%;
        --main-field-margin: calc(var(--base) * -2);
        grid-template-columns: minmax(0, 2fr) minmax(16rem, 1fr);
        max-width: none;
    }

    .admin-docform-fields-layout.has-sidebar .admin-docform-main-fields {
        padding-left: var(--main-gutter-h-left);
        padding-right: var(--main-gutter-h-right);
        border-right: var(--main-border);
    }

    /* live-preview Fase 0: con el panel abierto los campos ocupan una sola
       columna (main + sidebar apilados) y el sidebar pierde su gutter/borde
       propio para alinearse con admin-docform-main-fields. La columna reparte
       el ancho restante frente al panel (60%, sticky). */
    .admin-docform.collection-edit--is-live-previewing .admin-docform-fields-layout {
        grid-template-columns: minmax(0, 1fr);
        flex: 1;
        min-width: 0;
    }

    .admin-docform.collection-edit--is-live-previewing .admin-docform-sidebar {
        padding-right: var(--main-gutter-h-right);
        padding-left: var(--main-gutter-h-left);
        padding-top: 0;
    }

    /* Con el panel abierto los campos y el sidebar se apilan en una sola
       columna: ambos llevan el borde derecho para que el separador con el
       iframe llegue hasta el final de la página, haya o no sidebar. */
    .admin-docform.collection-edit--is-live-previewing .admin-docform-main-fields,
    .admin-docform.collection-edit--is-live-previewing .admin-docform-sidebar {
        border-right: var(--main-border);
    }

    .admin-docform-main-fields,
    .admin-docform-sidebar {
        min-width: 0;
        padding-top: 30px;
        padding-bottom: 60px;
    }

    /* Embebido (FormDrawer): sin gutter, conserva el padding propio */
    .admin-docform.embedded .doc-header,
    .admin-docform.embedded .admin-docform-actions,
    .admin-docform.embedded .admin-docform-main-fields,
    .admin-docform.embedded .admin-docform-sidebar {
        padding-inline: var(--admin-space-4);
    }

    .admin-docform-sidebar {
        padding-left: var(--sidebar-gutter-h-left);
        padding-right: var(--sidebar-gutter-h-right);
    }

    @media (max-width: 56rem) {
        .admin-docform-fields-layout.has-sidebar {
            grid-template-columns: minmax(0, 1fr);
        }

        .admin-docform-sidebar {
            /*padding-block-start: var(--admin-space-3);
			padding-inline-start: 0;*/
            border-block-start: 1px solid var(--admin-border);
            border-inline-start: 0;
        }
    }

    .admin-docform-actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--admin-space-2);
        min-height: 56px;
        position: sticky;
        top: 0;
        z-index: 5;

        @media (max-width: 1024px) {
            height: unset;
            flex-direction: column;
            gap: 0;
            padding-inline: 0;
            align-items: flex-start;
            top: -56px;

            .admin-docform-actions__left {
                height: 56px;
                align-items: center;
                overflow: auto;
            }

            .admin-docform-actions__right {
                background-color: var(--theme-bg);
                height: var(--app-header-height);
                border-top: 1px solid var(--theme-elevation-100);
            }

            .admin-docform-actions__left, .admin-docform-actions__right {
                padding-inline: var(--gutter-h);
                width: 100%;
            }
        }

        &::before, &::after {
            content: " ";
            position: absolute;
            inset: 0;
        }

        &::before {
            background: var(--admin-bg);
            opacity: .3;
        }

        &::after {
            -webkit-backdrop-filter: blur(8px);
            backdrop-filter: blur(8px);
        }
    }

    .admin-docform-divider {
        background: var(--theme-elevation-100);
        height: 1px;
        left: 0;
        position: absolute;
        top: 100%;
        width: 100%;
        z-index: 3;
    }

    .admin-docform-actions__left {
        display: flex;
        gap: 1.5rem;
        font-size: 13px;
        line-height: 20px;
        position: relative;
        z-index: 4;
        white-space: nowrap;

        .status-label {
            color: var(--theme-elevation-450);
        }

        .status-value {
            font-weight: 500;
        }

        .status-separator {
            color: var(--theme-elevation-450);
            margin-inline: 0.35rem;
        }

        .admin-docform-revert {
            margin: 0;
            padding: 0;
            border: 0;
            background: none;
            color: inherit;
            font: inherit;
            font-weight: 500;
            text-decoration: underline;
            text-underline-offset: 2px;
            cursor: pointer;
        }

        .admin-docform-revert:hover:not(:disabled) {
            color: var(--admin-accent);
        }

        .admin-docform-revert:disabled {
            opacity: 0.5;
            cursor: not-allowed;
        }
    }

    .admin-docform-actions__right {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        position: relative;
        z-index: 4;
    }

    .admin-docform-schedule {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .admin-docform-schedule__label {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
    }

    .admin-docform-save {
        padding: var(--admin-space-2) var(--admin-space-3);
        border: 1px solid transparent;
        border-radius: var(--admin-radius-sm);
        background: var(--admin-accent);
        color: var(--admin-accent-fg);
        font-weight: 600;
        cursor: pointer;
    }

    .admin-docform-save:hover:not(:disabled) {
        filter: brightness(1.08);
    }

    .admin-docform-save:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    .admin-docform-secondary {
        padding: var(--admin-space-2) var(--admin-space-3);
        border: 1px solid var(--admin-border);
        border-radius: var(--admin-radius-sm);
        background: var(--admin-bg);
        color: var(--admin-fg);
        cursor: pointer;
    }

    .admin-docform-secondary:hover {
        border-color: var(--admin-accent);
        color: var(--admin-accent);
    }

</style>
