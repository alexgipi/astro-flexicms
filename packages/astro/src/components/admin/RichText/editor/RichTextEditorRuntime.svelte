<script lang="ts">
  import "./styles.css";
  import { onMount, onDestroy, getAllContexts, tick, untrack } from 'svelte';
  import {
    EditorContent,
    createEditor,
    EditorToolbar,
    DragHandle,
    BubbleMenu,
    RichTextControls,
    InsertMenu,
    runCommand,
    resolveControlGroups,
    buildFeatureExtensions,
    buildInsertMenuGroups,
    filterInsertMenuGroups,
    flattenInsertItems,
    hasInsertableItems,
    getControlDefinition,
    DEFAULT_BUBBLE_MENU,
    isEmptyDoc,
    richTextDocFingerprint,
    type RichTextDoc,
    type RichTextEditorConfig,
    type InsertMenuGroup,
    type InsertMenuItem,
  } from '@flexicms/richtext';
  import Placeholder from '@tiptap/extension-placeholder';
  import { isTextSelection, posToDOMRect, Extension, type Editor } from '@tiptap/core';
  import type { VirtualElement } from '@floating-ui/dom';
  import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
  import { Decoration, DecorationSet } from '@tiptap/pm/view';
  import { effectiveFields, formatDraftValue } from '@flexicms/core/admin/field-form';
  import { rowId } from '@flexicms/core/admin/path';
  import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
  import type { FormBlocksMeta, FormFieldMeta } from '@flexicms/core/admin/form-meta';
  import type { FieldAiActionDescriptor } from '@flexicms/ai';
  import { getTranslation } from '../../../../svelte-i18n.svelte';
  import { getDocFormBridge } from '../../../../lib/admin-docform-bridge';
  import { runRichTextInlineAction } from '../../../../lib/admin-richtext-inline';
  import {
    CHAT_OPEN_CHANGE_EVENT,
    syncAdminChatShell,
  } from '../../../../lib/admin-chat-shell';
  import {
    acceptRichTextProposal,
    discardRichTextProposal,
    getActiveRichTextProposal,
    notifyRichTextEditorChanged,
    registerRichTextEditor,
    setRichTextSelection,
    subscribeRichTextBridge,
    type RichTextEditorController,
    type RichTextEditorSelection,
    type RichTextProposal,
  } from '../../../../lib/admin-richtext-bridge';
  import RichTextFloating from './RichTextFloating.svelte';
  import {
    createLiveCard,
    createProposalDiffCard,
    findDecorationRange,
    type RichTextAiDiffLabels,
    type RichTextAiLiveOverlay,
  } from './richtext-ai-diff';

  const { t } = getTranslation();
  const translation = getTranslation();

  /** Label visible de un bloque del drawer/menú: el configurado o su slug. */
  function blockLabel(block: FormBlocksMeta) {
    return resolveConfiguredLabel(
      block.label,
      translation.i18n.language,
      translation.i18n.fallbackLanguage,
      block.slug,
    );
  }

  import { SvelteCounterExtension, SvelteEditableExtension } from './components/SvelteExtension';
  import { createBlockExtension } from './extensions/Block';
  import { withInsertedBlockState } from './components/block-collapsed';

  let {
    value = null,
    editable = true,
    id = undefined,
    placeholder = 'Escribe aquí…',
    features = undefined,
    toolbar = 'default',
    bubbleMenu = undefined,
    icons = undefined,
    insertMenu = undefined,
    ai = undefined,
    customExtensions = [],
    blocks = [],
    errors = {},
    submittedErrors = {},
    initBlocksCollapsed = false,
    insertBlocksCollapsed = false,
    localized = false,
    locale = undefined,
    mode = 'edit',
    path = '',
    onupdate = undefined,
  }: {
    value?: unknown;
    editable?: boolean;
    id?: string;
    placeholder?: string;
    features?: RichTextEditorConfig['features'];
    toolbar?: RichTextEditorConfig['toolbar'] | unknown[];
    bubbleMenu?: RichTextEditorConfig['bubbleMenu'];
    icons?: RichTextEditorConfig['icons'];
    insertMenu?: boolean;
    ai?: FormFieldMeta['ai'];
    customExtensions?: unknown[];
    blocks?: FormBlocksMeta[];
    /** Errores por path del formulario (incluye `<path>.block.<n>.<campo>`). */
    errors?: Record<string, string>;
    /** Errores originados por validación de submit/servidor (asociados al toast). */
    submittedErrors?: Record<string, string>;
    /** Bloque existente colapsado al cargar (admin.initBlocksCollapsed). */
    initBlocksCollapsed?: boolean;
    /** Bloque recién insertado colapsado al insertar (admin.insertBlocksCollapsed). */
    insertBlocksCollapsed?: boolean;
    /** Campo localized: el puente del editor se direcciona por path + locale. */
    localized?: boolean;
    /** Locale de contenido activo. */
    locale?: string;
    mode?: 'create' | 'edit';
    path?: string;
    onupdate?: (doc: unknown) => void;
  } = $props();

  /**
   * Context del Admin capturado en la inicialización (getAllContexts solo ve el
   * context durante el init del componente): el NodeView del bloque se monta como
   * raíz Svelte propia y sin esto `getTranslation()` no encuentra la i18n.
   */
  const adminContext = getAllContexts();

  /**
   * R6: el nodo `flexiBlock` solo se registra cuando el campo declara bloques. Sin
   * bloques, un `flexiBlock` en un documento guardado se descarta al reabrir, igual
   * que cualquier otro nodo fuera del schema (R2.4).
   */
  const getBlockErrors = () => errors;
  const getBlockSubmittedErrors = () => submittedErrors;
  const blockExtension = $derived(
    blocks.length > 0
      ? createBlockExtension(
          blocks,
          mode,
          adminContext,
          path,
          initBlocksCollapsed,
          getBlockErrors,
          getBlockSubmittedErrors,
        )
      : null,
  );

  const fmt = {
    stringify: (v: unknown) => String(v ?? ''),
    resolveDefault: (v: unknown) => String(v ?? ''),
  };

  /**
   * Attrs iniciales de un bloque recién insertado: el shape de una fila de
   * `blocks` sin `_key` (el bloque vive en los attrs del nodo, no en una fila).
   */
  function blankBlock(block: FormBlocksMeta) {
    const attrs: Record<string, unknown> = { id: rowId(), blockType: block.slug };
    if (!block.disableBlockName) attrs.blockName = '';
    for (const nested of effectiveFields(block.fields)) {
      attrs[nested.name] = formatDraftValue(nested, undefined, mode, fmt, false);
    }
    return attrs;
  }

  function insertBlock(slug: string) {
    const editor = editorState.editor;
    if (!editor) return;
    const block = blocks.find((b) => b.slug === slug);
    if (!block) return;
    // El estado de inserción lo decide el campo padre (`insertBlocksCollapsed`),
    // no el init del bloque; el NodeView nuevo lo consume al montar.
    withInsertedBlockState(insertBlocksCollapsed, () => {
      editor
        .chain()
        .focus()
        .insertContent({ type: 'flexiBlock', attrs: blankBlock(block) })
        .run();
    });
  }

  let editorState = $state({ editor: null as Editor | null });

  // -------------------------------------------------------------------------
  // field-ai: controles inline (bubble + toolbar) con floating-ui y diff inline
  // -------------------------------------------------------------------------
  type AiInlineScope = 'selection' | 'node' | 'document';

  interface AiMenuEntry {
    action: FieldAiActionDescriptor;
    scope: AiInlineScope;
    nodeRef?: string;
  }

  interface AiMenuState {
    kind: 'toolbar' | 'bubble';
    entries: AiMenuEntry[];
    triggerEl: Element | null;
    selection?: RichTextEditorSelection | null;
  }

  interface AiAnchor {
    from: number;
    to: number;
    ref?: string;
  }

  interface AiInputState {
    action: FieldAiActionDescriptor;
    scope: AiInlineScope;
    nodeRef?: string;
    selection?: RichTextEditorSelection | null;
    anchor: AiAnchor;
    anchorEl: Element | null;
    inputs: Record<string, unknown>;
    inputError: string;
  }

  interface AiLiveState extends RichTextAiLiveOverlay {
    anchor: AiAnchor;
  }

  let aiMenu = $state<AiMenuState | null>(null);
  let aiInput = $state<AiInputState | null>(null);
  let aiLive = $state<AiLiveState | null>(null);
  let aiLiveNonce = 0;
  let aiAbort: AbortController | null = null;
  let aiPreviewEl: HTMLElement | null = null;
  let aiPreviewText = '';
  let aiToolbarTriggerEl: HTMLButtonElement | undefined = $state();

  const aiActions = $derived(ai?.actions ?? []);
  const aiSelectionActions = $derived(
    aiActions.filter((action) => action.scopes.includes('selection')),
  );
  const aiToolbarActions = $derived(
    aiActions.filter(
      (action) => action.scopes.includes('document') || action.scopes.includes('node'),
    ),
  );
  const aiBubbleQuick = $derived(aiSelectionActions.slice(0, 2));
  const aiBubbleMore = $derived(aiSelectionActions.slice(2));
  const aiEnabled = $derived(aiActions.length > 0);

  function aiActionLabel(action: FieldAiActionDescriptor): string {
    return resolveConfiguredLabel(
      action.label,
      translation.i18n.language,
      translation.i18n.fallbackLanguage,
      action.id,
    );
  }

  function aiInputLabel(label: unknown, fallback: string): string {
    return resolveConfiguredLabel(
      label as never,
      translation.i18n.language,
      translation.i18n.fallbackLanguage,
      fallback,
    );
  }

  function aiDiffLabels(): RichTextAiDiffLabels {
    return {
      before: t('richTextAi.before'),
      after: t('richTextAi.after'),
      accept: t('fieldAi.accept'),
      discard: t('fieldAi.discard'),
      close: t('fieldAi.close'),
      cancel: t('fieldAi.cancel'),
      openInChat: t('fieldAi.openInChat'),
    };
  }

  function selectionVirtualReference(
    editor: Editor,
    from: number,
    to: number,
  ): VirtualElement {
    const rect = () => {
      const max = editor.state.doc.content.size;
      const safeFrom = Math.max(0, Math.min(from, max));
      const safeTo = Math.max(safeFrom, Math.min(to, max));
      try {
        return posToDOMRect(editor.view, safeFrom, safeTo);
      } catch {
        return new DOMRect(0, 0, 0, 0);
      }
    };
    return {
      contextElement: editor.view.dom,
      getBoundingClientRect: rect,
      getClientRects: () => [rect()],
    };
  }

  const aiToolbarMenuReference = $derived(aiToolbarTriggerEl ?? null);
  const aiBubbleMoreReference = $derived(
    aiMenu?.kind === 'bubble' ? aiMenu.triggerEl : null,
  );
  const aiInputReference = $derived.by(() => {
    if (!aiInput) return null;
    if (aiInput.anchorEl) return aiInput.anchorEl;
    const editor = editorState.editor;
    if (!editor || editor.isDestroyed) return null;
    const selection = aiInput.selection;
    if (selection) return selectionVirtualReference(editor, selection.from, selection.to);
    const current = editor.state.selection;
    return selectionVirtualReference(editor, current.from, current.to);
  });

  function aiDefaultInputs(action: FieldAiActionDescriptor): Record<string, unknown> {
    const next: Record<string, unknown> = {};
    const activeLocale = getDocFormBridge()?.getLocale?.() ?? locale;
    for (const input of action.input ?? []) {
      if (input.defaultValue !== undefined) {
        next[input.name] = input.defaultValue;
        continue;
      }
      if (action.id === 'translate' && input.name === 'locale') {
        const options = input.options ?? [];
        const preferred =
          options.find((option) => option.value !== activeLocale) ?? options[0];
        if (preferred) next[input.name] = preferred.value;
        continue;
      }
      if (input.type === 'boolean') next[input.name] = false;
      else next[input.name] = '';
    }
    return next;
  }

  function setAiInput(name: string, value: unknown) {
    if (!aiInput) return;
    aiInput = {
      ...aiInput,
      inputs: { ...aiInput.inputs, [name]: value },
      inputError: '',
    };
  }

  function collectAiInputs(action: FieldAiActionDescriptor): Record<string, unknown> | null {
    const panel = aiInput;
    const out: Record<string, unknown> = {};
    for (const input of action.input ?? []) {
      const raw = panel?.inputs[input.name];
      const empty =
        raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
      if (empty) {
        if (input.required) {
          if (aiInput) {
            aiInput = {
              ...aiInput,
              inputError: `${t('fieldAi.required')} (${aiInputLabel(input.label, input.name)})`,
            };
          }
          return null;
        }
        continue;
      }
      if (input.type === 'number') {
        const numeric = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(numeric)) {
          if (aiInput) {
            aiInput = {
              ...aiInput,
              inputError: `${aiInputLabel(input.label, input.name)}: number`,
            };
          }
          return null;
        }
        out[input.name] = numeric;
        continue;
      }
      if (input.type === 'boolean') {
        out[input.name] = raw === true;
        continue;
      }
      out[input.name] = typeof raw === 'string' ? raw : String(raw);
    }
    return out;
  }

  function nodeRefAtCursor(editor: Editor): string | undefined {
    return findRefPathAtPos(editor.state.doc, 0, editor.state.selection.from)?.join('.');
  }

  function anchorForAction(
    scope: AiInlineScope,
    selection: RichTextEditorSelection | null,
    nodeRef: string | undefined,
  ): AiAnchor {
    const editor = editorState.editor;
    if (scope === 'selection') {
      const refs = selection?.refs ?? [];
      const ref = refs.length > 0 ? refs[refs.length - 1] : selection?.ref;
      return {
        from: selection?.from ?? 0,
        to: selection?.to ?? selection?.from ?? 0,
        ...(ref ? { ref } : {}),
      };
    }
    if (scope === 'node') {
      if (editor && nodeRef) {
        const found = findDecorationRange(editor.state.doc, nodeRef);
        if (found) return { from: found.from, to: found.to, ref: nodeRef };
      }
      const pos = editor?.state.selection.from ?? 0;
      return { from: pos, to: pos, ...(nodeRef ? { ref: nodeRef } : {}) };
    }
    return { from: 0, to: 0 };
  }

  function closeAiInput(focusEditor = true) {
    aiInput = null;
    if (focusEditor && editorState.editor && !editorState.editor.isDestroyed) {
      editorState.editor.view.focus();
    }
  }

  function startAiAction(
    action: FieldAiActionDescriptor,
    scope: AiInlineScope,
    options: {
      nodeRef?: string;
      selection?: RichTextEditorSelection | null;
      anchorEl?: Element | null;
    } = {},
  ) {
    const editor = editorState.editor;
    const currentSelection =
      options.selection ?? (editor && !editor.isDestroyed ? computeSelection(editor) : null);
    const nodeRef =
      scope === 'node' ? (options.nodeRef ?? (editor ? nodeRefAtCursor(editor) : undefined)) : options.nodeRef;
    const anchor = anchorForAction(scope, currentSelection, nodeRef);
    aiMenu = null;
    hideBubbleMenu();
    const hasInputs = Boolean(action.input && action.input.length > 0);
    if (hasInputs) {
      aiInput = {
        action,
        scope,
        ...(nodeRef !== undefined ? { nodeRef } : {}),
        ...(currentSelection ? { selection: currentSelection } : {}),
        anchor,
        anchorEl: options.anchorEl ?? null,
        inputs: aiDefaultInputs(action),
        inputError: '',
      };
      void tick().then(() => {
        if (typeof document === 'undefined') return;
        document
          .querySelector<HTMLElement>('.rte-ai-panel input, .rte-ai-panel textarea, .rte-ai-panel select')
          ?.focus();
      });
      return;
    }
    void executeAiAction(
      action,
      scope,
      nodeRef,
      scope === 'selection' ? currentSelection : undefined,
      {},
      anchor,
    );
  }

  function refreshLiveOverlay() {
    liveOverlayForDecorations.current = aiLive;
    refreshAiDecorations();
  }

  function hideBubbleMenu() {
    const editor = editorState.editor;
    if (!editor || editor.isDestroyed) return;
    const selection = computeSelection(editor);
    if (selection) suppressedBubbleKey = selectionKey(selection);
    try {
      editor.view.dispatch(
        editor.state.tr.setMeta('SvelteTiptapBubbleMenu', 'hide'),
      );
    } catch {
      // El plugin del bubble puede no estar montado (editor sin selección).
    }
  }

  async function executeAiAction(
    action: FieldAiActionDescriptor,
    scope: AiInlineScope,
    nodeRef: string | undefined,
    selection: RichTextEditorSelection | null | undefined,
    input: Record<string, unknown>,
    anchor: AiAnchor,
  ) {
    const label = aiActionLabel(action);
    aiAbort?.abort();
    const controller = new AbortController();
    aiAbort = controller;
    aiLiveNonce += 1;
    const liveId = aiLiveNonce;
    aiPreviewEl = null;
    aiPreviewText = '';
    aiLive = {
      id: liveId,
      status: 'running',
      actionLabel: label,
      delta: '',
      anchor,
    };
    hideBubbleMenu();
    refreshLiveOverlay();
    const outcome = await runRichTextInlineAction({
      path,
      ...(registrationLocale !== undefined ? { locale: registrationLocale } : {}),
      action,
      actionLabel: label,
      mode: scope,
      ...(selection ? { selection } : {}),
      ...(nodeRef !== undefined ? { nodeRef } : {}),
      input,
      signal: controller.signal,
      onDelta: (text) => {
        if (controller.signal.aborted || !aiLive || aiLive.id !== liveId) return;
        aiPreviewText += text;
        if (aiLive.status === 'running') aiLive.delta = aiPreviewText;
        const preview = aiPreviewEl?.querySelector<HTMLElement>('.rte-ai-live-preview-text');
        if (preview) preview.textContent = aiPreviewText;
      },
    });
    if (aiAbort === controller) aiAbort = null;
    if (controller.signal.aborted || outcome.status === 'cancelled') {
      if (aiLive?.id === liveId) {
        aiLive = null;
        refreshLiveOverlay();
      }
      return;
    }
    if (outcome.status === 'proposed') {
      aiLive = null;
      aiPreviewEl = null;
      refreshProposalState();
      return;
    }
    if (outcome.status === 'message') {
      aiLive = {
        id: liveId,
        status: 'message',
        actionLabel: label,
        delta: '',
        message: outcome.message,
        anchor,
      };
      refreshLiveOverlay();
      return;
    }
    if (outcome.status === 'stale') {
      aiLive = {
        id: liveId,
        status: 'error',
        actionLabel: label,
        delta: '',
        error: t('fieldAi.stale'),
        anchor,
      };
      refreshLiveOverlay();
      return;
    }
    aiLive = {
      id: liveId,
      status: 'error',
      actionLabel: label,
      delta: '',
      error: outcome.error || t('fieldAi.error'),
      anchor,
    };
    refreshLiveOverlay();
  }

  function submitAiPanel() {
    const panel = aiInput;
    if (!panel) return;
    const input = collectAiInputs(panel.action);
    if (!input) return;
    aiInput = null;
    void executeAiAction(
      panel.action,
      panel.scope,
      panel.nodeRef,
      panel.scope === 'selection' ? (panel.selection ?? null) : undefined,
      input,
      panel.anchor,
    );
  }

  function cancelAiInput() {
    closeAiInput(true);
  }

  function cancelAiLive() {
    aiAbort?.abort();
    aiAbort = null;
    aiLive = null;
    aiPreviewEl = null;
    refreshLiveOverlay();
  }

  function handleToolbarAiClick() {
    if (!aiEnabled || aiToolbarActions.length === 0) return;
    if (aiMenu?.kind === 'toolbar') {
      aiMenu = null;
      return;
    }
    const editor = editorState.editor;
    const nodeRef = editor && !editor.isDestroyed ? nodeRefAtCursor(editor) : undefined;
    const entries: AiMenuEntry[] = aiToolbarActions.map((action) =>
      action.scopes.includes('document')
        ? { action, scope: 'document' as const }
        : {
            action,
            scope: 'node' as const,
            ...(nodeRef !== undefined ? { nodeRef } : {}),
          },
    );
    if (entries.length === 0) return;
    aiInput = null;
    hideBubbleMenu();
    aiMenu = {
      kind: 'toolbar',
      entries,
      triggerEl: aiToolbarTriggerEl ?? null,
      selection: editor && !editor.isDestroyed ? computeSelection(editor) : null,
    };
  }

  function handleBubbleAiClick(action: FieldAiActionDescriptor) {
    startAiAction(action, 'selection');
  }

  function handleBubbleMore(event: MouseEvent) {
    if (aiBubbleMore.length === 0) return;
    if (aiMenu?.kind === 'bubble') {
      aiMenu = null;
      return;
    }
    const editor = editorState.editor;
    const triggerEl = event.currentTarget instanceof Element ? event.currentTarget : null;
    aiInput = null;
    aiMenu = {
      kind: 'bubble',
      entries: aiBubbleMore.map((action) => ({ action, scope: 'selection' as const })),
      triggerEl,
      selection: editor && !editor.isDestroyed ? computeSelection(editor) : null,
    };
  }

  function handleAiMenuEntry(entry: AiMenuEntry) {
    const menu = aiMenu;
    aiMenu = null;
    const selection =
      entry.scope === 'selection'
        ? (menu?.selection ?? (editorState.editor ? computeSelection(editorState.editor) : null))
        : undefined;
    startAiAction(entry.action, entry.scope, {
      ...(entry.nodeRef !== undefined ? { nodeRef: entry.nodeRef } : {}),
      ...(selection ? { selection } : {}),
      anchorEl: menu?.kind === 'toolbar' ? (aiToolbarTriggerEl ?? null) : null,
    });
  }

  function handleAiKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    if (aiMenu) {
      event.preventDefault();
      const kind = aiMenu.kind;
      aiMenu = null;
      if (kind === 'toolbar') void aiToolbarTriggerEl?.focus();
      return;
    }
    if (aiInput) {
      event.preventDefault();
      cancelAiInput();
      return;
    }
    if (aiLive) {
      event.preventDefault();
      if (aiLive.status === 'running') cancelAiLive();
      else {
        aiLive = null;
        refreshLiveOverlay();
      }
    }
  }

  function openAiInChat() {
    if (typeof document === 'undefined') return;
    syncAdminChatShell(true);
    document.dispatchEvent(
      new CustomEvent(CHAT_OPEN_CHANGE_EVENT, { detail: { open: true } }),
    );
    aiMenu = null;
    aiInput = null;
    if (aiLive?.status === 'running') cancelAiLive();
    else if (aiLive) {
      aiLive = null;
      refreshLiveOverlay();
    }
  }

  function aiInputValue(name: string): string {
    const raw = aiInput?.inputs[name];
    return raw === undefined || raw === null ? '' : String(raw);
  }

  function preventMouseDown(event: MouseEvent) {
    event.preventDefault();
  }

  /**
   * Compat con el nombre original del nodo embebido: documentos guardados con
   * `type: 'block'` (escrito antes del rename a `flexiBlock`, R2.4) se renombran
   * al montar, para que un doc viejo no pierda sus bloques al reabrir. El editor
   * solo produce `flexiBlock`, así que esto solo afecta a la lectura inicial.
   */
  function normalizeLegacyBlocks(node: any): any {
    if (Array.isArray(node)) return node.map(normalizeLegacyBlocks);
    if (!node || typeof node !== 'object') return node;
    const next = { ...node };
    if (next.type === 'block') next.type = 'flexiBlock';
    if (Array.isArray(next.content)) next.content = next.content.map(normalizeLegacyBlocks);
    return next;
  }

  /**
   * `RichTextDoc` declara la forma mínima del JSON de ProseMirror (`content` sin
   * tipar), así que Tiptap no la reconoce como su `JSONContent`. El solape es
   * correcto —el documento viene de `getJSON()` o es `null`—, pero el compilador no
   * puede saberlo. Sin valor, `''` es lo que deja a Tiptap crear el `paragraph` vacío.
   */
  function toContent(doc: any) {
    return doc ? normalizeLegacyBlocks(doc) : '';
  }

  /**
   * Huella canónica para comparar el `value` externo con el documento del
   * editor: un valor vacío/ausente equivale al doc mínimo que produce Tiptap.
   */
  function externalDocFingerprint(raw: unknown): string {
    const normalized = normalizeLegacyBlocks(raw);
    if (!normalized || typeof normalized !== 'object' || !Array.isArray((normalized as any).content)) {
      return richTextDocFingerprint({ type: 'doc', content: [{ type: 'paragraph' }] });
    }
    if (isEmptyDoc(normalized as RichTextDoc)) {
      return richTextDocFingerprint({ type: 'doc', content: [{ type: 'paragraph' }] });
    }
    return richTextDocFingerprint(normalized);
  }

  /** Última huella conocida del documento del editor (propia o sincronizada). */
  let lastKnownFingerprint = '';

  // -------------------------------------------------------------------------
  // Puente richText, propuestas revisables, transacciones y overlay (IA)
  // -------------------------------------------------------------------------
  let activeProposal = $state<RichTextProposal | null>(null);
  let registrationLocale: string | undefined = undefined;
  let lastSelectionKey = '';
  let suppressedBubbleKey: string | null = null;

  function selectionKey(selection: RichTextEditorSelection): string {
    return `${selection.from}:${selection.to}:${selection.text}:${selection.ref ?? ''}`;
  }
  let unregisterEditor: (() => void) | null = null;
  let unsubscribeBridge: (() => void) | null = null;
  const activeProposalForDecorations: { current: RichTextProposal | null } = { current: null };
  const liveOverlayForDecorations: { current: RichTextAiLiveOverlay | null } = { current: null };

  function findRefPathAtPos(
    parent: any,
    contentStart: number,
    targetPos: number,
    prefix: number[] = [],
  ): number[] | null {
    let result: number[] | null = null;
    parent.forEach((child: any, offset: number, index: number) => {
      if (result) return;
      const childPos = contentStart + offset;
      if (targetPos >= childPos && targetPos < childPos + child.nodeSize) {
        const next = [...prefix, index];
        if (
          child.isTextblock ||
          child.type.name === 'flexiBlock' ||
          child.isLeaf ||
          child.content.size === 0
        ) {
          result = next;
          return;
        }
        result = findRefPathAtPos(child, childPos + 1, targetPos, next) ?? next;
      }
    });
    return result;
  }

  function collectTopLevelSelectionRefs(
    doc: any,
    from: number,
    to: number,
  ): string[] {
    if (to <= from) return [];
    const refs: string[] = [];
    doc.forEach((child: any, offset: number, index: number) => {
      if (!child || child.type?.name === 'text') return;
      const start = offset;
      const end = offset + child.nodeSize;
      if (end <= from || start >= to) return;
      refs.push(String(index));
    });
    return refs;
  }

  function computeSelection(editor: Editor): RichTextEditorSelection | null {
    const selection = editor.state.selection;
    const path =
      findRefPathAtPos(editor.state.doc, 0, selection.from) ??
      (selection instanceof NodeSelection && selection.node
        ? findRefPathAtPos(editor.state.doc, 0, selection.from)
        : null);
    const text = selection.empty
      ? ''
      : editor.state.doc
          .textBetween(selection.from, selection.to, ' ')
          .slice(0, 4000);
    const topLevelRefs = selection.empty
      ? []
      : collectTopLevelSelectionRefs(editor.state.doc, selection.from, selection.to);
    const refs = topLevelRefs.length > 1 ? topLevelRefs : undefined;
    const ref = refs ? refs[0] : path?.join('.');
    return {
      from: selection.from,
      to: selection.to,
      empty: selection.empty,
      text,
      ...(ref ? { ref } : {}),
      ...(refs ? { refs } : {}),
    };
  }

  function publishSelection(editor: Editor): void {
    if (!path) return;
    const selection = computeSelection(editor);
    if (!selection) return;
    const key = selectionKey(selection);
    if (key === lastSelectionKey) return;
    lastSelectionKey = key;
    setRichTextSelection(path, registrationLocale, selection);
  }

  function applyDocTransaction(nextDoc: RichTextDoc | null): boolean {
    const editor = editorState.editor;
    if (!editor || editor.isDestroyed) return false;
    try {
      const content = nextDoc && !isEmptyDoc(nextDoc) ? normalizeLegacyBlocks(nextDoc) : { type: 'doc', content: [{ type: 'paragraph' }] };
      const node = editor.schema.nodeFromJSON(content);
      let tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, node.content);
      const size = tr.doc.content.size;
      const anchor = Math.max(0, Math.min(editor.state.selection.from, size));
      tr = tr.setSelection(TextSelection.near(tr.doc.resolve(anchor)));
      tr.setMeta('addToHistory', true);
      editor.view.dispatch(tr);
      return true;
    } catch {
      return false;
    }
  }

  function focusEditorAfterAi(): void {
    queueMicrotask(() => {
      const editor = editorState.editor;
      if (editor && !editor.isDestroyed) editor.view.focus();
    });
  }

  function refreshAiDecorations(): void {
    const editor = editorState.editor;
    if (!editor || editor.isDestroyed) return;
    try {
      editor.view.dispatch(editor.state.tr.setMeta('aiProposalRefresh', Date.now()));
    } catch {
      // Un editor destruyéndose no debe romper el puente.
    }
  }

  function buildAiDecorations(doc: any): DecorationSet {
    const editor = editorState.editor;
    if (!editor || editor.isDestroyed) return DecorationSet.empty;
    const decorations: Decoration[] = [];
    const proposal = activeProposalForDecorations.current;
    if (proposal && proposal.status === 'pending') {
      const labels = aiDiffLabels();
      const callbacks = {
        onAccept: (operationId: string) => {
          acceptRichTextProposal(proposal.id, { operationIds: [operationId] });
          focusEditorAfterAi();
        },
        onDiscard: (operationId: string) => {
          discardRichTextProposal(proposal.id, 'Discarded by the user.', {
            operationIds: [operationId],
          });
          focusEditorAfterAi();
        },
      };
      for (const operation of proposal.operations) {
        if (operation.status !== 'pending') continue;
        const key = `ai-${proposal.id}-${operation.id}`;
        const cardFactory = () =>
          createProposalDiffCard(editor, proposal, operation, labels, callbacks);
        if (operation.op === 'replace_doc') {
          doc.forEach((child: any, offset: number) => {
            decorations.push(
              Decoration.node(offset, offset + child.nodeSize, {
                class: 'rte-ai-diff-source-hidden',
                'data-ai-op': operation.id,
              }),
            );
          });
          decorations.push(
            Decoration.widget(0, cardFactory, {
              side: -1,
              key,
              stopEvent: () => true,
            }),
          );
          continue;
        }
        if (operation.op === 'replace_nodes') {
          const refs =
            operation.target.refs ??
            (operation.target.ref ? [operation.target.ref] : []);
          const ranges = refs
            .map((candidate) => findDecorationRange(doc, candidate))
            .filter((found): found is { from: number; to: number; node: any } => found !== null)
            .sort((a, b) => a.from - b.from);
          if (ranges.length === 0) continue;
          for (const range of ranges) {
            decorations.push(
              Decoration.node(range.from, range.to, {
                class: 'rte-ai-diff-source-hidden',
                'data-ai-op': operation.id,
              }),
            );
          }
          decorations.push(
            Decoration.widget(ranges[0]!.from, cardFactory, {
              side: -1,
              key,
              stopEvent: () => true,
            }),
          );
          continue;
        }
        const ref = operation.target.ref;
        if (!ref) continue;
        const found = findDecorationRange(doc, ref);
        if (!found) continue;
        if (operation.op === 'insert_before') {
          decorations.push(
            Decoration.widget(found.from, cardFactory, {
              side: -1,
              key,
              stopEvent: () => true,
            }),
          );
        } else if (operation.op === 'insert_after') {
          decorations.push(
            Decoration.widget(found.to, cardFactory, {
              side: 1,
              key,
              stopEvent: () => true,
            }),
          );
        } else {
          decorations.push(
            Decoration.node(found.from, found.to, {
              class: 'rte-ai-diff-source-hidden',
              'data-ai-op': operation.id,
            }),
          );
          decorations.push(
            Decoration.widget(found.from, cardFactory, {
              side: -1,
              key,
              stopEvent: () => true,
            }),
          );
        }
      }
    }

    const live = liveOverlayForDecorations.current;
    if (live) {
      const liveId = live.id;
      let pos = live.anchor.from;
      if (live.anchor.ref) {
        const found = findDecorationRange(doc, live.anchor.ref);
        if (found) pos = found.to;
      }
      pos = Math.max(0, Math.min(pos, doc.content.size));
      const labels = aiDiffLabels();
      decorations.push(
        Decoration.widget(
          pos,
          () => {
            const card = createLiveCard(editor, live, labels, {
              onCancel: () => cancelAiLive(),
              onClose: () => {
                if (aiLive?.id === liveId) {
                  aiLive = null;
                  refreshLiveOverlay();
                }
              },
              onOpenInChat: () => openAiInChat(),
            });
            if (live.status === 'running') {
              aiPreviewEl = card.querySelector<HTMLElement>('.rte-ai-live-preview');
            }
            return card;
          },
          {
            side: 1,
            key: `ai-live-${live.id}`,
            stopEvent: () => true,
          },
        ),
      );
    }
    return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
  }

  const aiProposalExtension = Extension.create({
    name: 'flexitextAiProposal',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey('flexitextAiProposal'),
          props: {
            decorations: (state) => buildAiDecorations(state.doc),
          },
        }),
      ];
    },
  });

  const controller: RichTextEditorController = untrack(() => ({
    path,
    locale: undefined,
    mode,
    getDoc: () => {
      const editor = editorState.editor;
      if (!editor || editor.isDestroyed) return null;
      try {
        return editor.getJSON() as RichTextDoc;
      } catch {
        return null;
      }
    },
    getBlocks: () => blocks,
    getSelection: () => {
      const editor = editorState.editor;
      if (!editor || editor.isDestroyed) return null;
      return computeSelection(editor);
    },
    applyDoc: (doc) => applyDocTransaction(doc),
  }));

  function refreshProposalState(): void {
    if (!path) return;
    const next = getActiveRichTextProposal(path, registrationLocale);
    activeProposal = next;
    activeProposalForDecorations.current = next;
    liveOverlayForDecorations.current = aiLive;
    if (next && next.status === 'pending') hideBubbleMenu();
    refreshAiDecorations();
  }

  function registerEditor(nextLocale: string | undefined): void {
    if (!path || !editorState.editor || editorState.editor.isDestroyed) return;
    unregisterEditor?.();
    registrationLocale = nextLocale;
    controller.locale = nextLocale;
    unregisterEditor = registerRichTextEditor(controller);
    publishSelection(editorState.editor);
    refreshProposalState();
  }

  function desiredRegistrationLocale(): string | undefined {
    return localized ? locale : undefined;
  }

  /**
   * El menú flotante solo se abre sobre una selección de **texto**.
   *
   * El default de Tiptap solo exige que la selección no esté vacía, y eso es
   * justo lo que produce el `DragHandle`: al empezar el arrastre despacha un
   * `NodeRangeSelection` (o un `NodeSelection` si va con `nested`), que no está
   * vacía y por tanto abriría el menú sobre el bloque que se está moviendo.
   *
   * El foco no se comprueba: el propio plugin lo resuelve (su `blurHandler`
   * mantiene el menú visible mientras la interacción sigue dentro de él) y
   * comprobarlo aquí lo ocultaría justo al pulsar sus propios botones.
   */
  function shouldShow({ editor, state, from, to }: any) {
    if (editor.view.dragging) return false;
    if (!editor.isEditable) return false;
    if (activeProposal && activeProposal.status === 'pending') return false;
    if (aiLive) return false;
    if (!isTextSelection(state.selection)) return false;
    if (state.selection.empty) return false;
    if (state.doc.textBetween(from, to).length === 0) return false;
    if (suppressedBubbleKey) {
      const selection = computeSelection(editor);
      if (selection && selectionKey(selection) === suppressedBubbleKey) return false;
    }
    return true;
  }

  /** Labels i18n de los controles y del menú de inserción (catálogo del Admin). */
  const controlLabels = $derived<Record<string, string>>({
    paragraph: t('fields.paragraph'),
    h1: t('fields.heading1'),
    h2: t('fields.heading2'),
    h3: t('fields.heading3'),
    h4: t('fields.heading4'),
    h5: t('fields.heading5'),
    h6: t('fields.heading6'),
    headings: t('fields.headings'),
    lists: t('fields.lists'),
    bold: t('fields.bold'),
    italic: t('fields.italic'),
    underline: t('fields.underline'),
    strike: t('fields.strike'),
    code: t('fields.code'),
    link: t('fields.link'),
    blockquote: t('fields.blockquote'),
    bulletList: t('fields.bulletList'),
    orderedList: t('fields.orderedList'),
    codeBlock: t('fields.codeBlock'),
    horizontalRule: t('fields.horizontalRule'),
    undo: t('fields.undo'),
    redo: t('fields.redo'),
    'fields.insertGroupLists': t('fields.insertGroupLists'),
    'fields.insertGroupBasic': t('fields.insertGroupBasic'),
    'fields.insertGroupBlocks': t('fields.insertGroupBlocks'),
    'fields.noResults': t('fields.noResults'),
    'fields.insertMenu': t('fields.insertMenu'),
    'fields.linkHref': t('fields.linkHref'),
    'fields.applyLink': t('fields.applyLink'),
    'fields.removeLink': t('fields.removeLink'),
  });

  const insertMenuEnabled = $derived(insertMenu !== false);

  const insertMenuBlocks = $derived(
    blocks.map((block) => ({ slug: block.slug, label: blockLabel(block) })),
  );

  const allInsertGroups = $derived<InsertMenuGroup[]>(
    buildInsertMenuGroups({
      features,
      blocks: insertMenuBlocks,
      labels: controlLabels,
    }),
  );

  const bubbleMenuGroups = $derived(
    resolveControlGroups(bubbleMenu === undefined ? (DEFAULT_BUBBLE_MENU as any) : bubbleMenu),
  );

  interface InsertMenuState {
    mode: 'plus' | 'slash';
    query: string;
    targetPos: number;
    slashFrom: number | null;
    activeId: string | null;
    anchor: 'node' | 'caret';
  }

  let activeInsertMenu = $state<InsertMenuState | null>(null);

  const visibleInsertGroups = $derived(
    activeInsertMenu
      ? filterInsertMenuGroups(allInsertGroups, activeInsertMenu.query)
      : [],
  );

  const visibleInsertItems = $derived(flattenInsertItems(visibleInsertGroups));

  const activeInsertId = $derived.by(() => {
    const current = activeInsertMenu;
    if (!current) return null;
    if (current.activeId && visibleInsertItems.some((item) => item.id === current.activeId)) {
      return current.activeId;
    }
    return visibleInsertItems[0]?.id ?? null;
  });

  function firstInsertId(query: string): string | null {
    const groups = filterInsertMenuGroups(allInsertGroups, query);
    return flattenInsertItems(groups)[0]?.id ?? null;
  }

  function openInsertMenu(
    mode: 'plus' | 'slash',
    targetPos: number,
    slashFrom: number | null,
    anchor: 'node' | 'caret',
  ) {
    if (!hasInsertableItems(allInsertGroups)) return;
    activeInsertMenu = {
      mode,
      query: '',
      targetPos,
      slashFrom,
      activeId: firstInsertId(''),
      anchor,
    };
  }

  function closeInsertMenu(
    editor: Editor | null,
    snapshot: InsertMenuState | null = activeInsertMenu,
    cleanupRange = true,
    defer = false,
  ) {
    if (!snapshot) return;
    activeInsertMenu = null;
    const targetEditor = editor ?? editorState.editor;
    if (!cleanupRange || snapshot.slashFrom === null || !targetEditor || targetEditor.isDestroyed) return;
    const deleteRange = () => {
      if (!targetEditor || targetEditor.isDestroyed) return;
      const node = targetEditor.state.doc.nodeAt(snapshot.targetPos);
      if (!node || !node.isTextblock) return;
      const from = snapshot.targetPos + 1;
      const to = from + node.content.size;
      if (to <= from) return;
      targetEditor.view.dispatch(targetEditor.state.tr.delete(from, to));
    };
    if (defer) queueMicrotask(deleteRange);
    else deleteRange();
  }

  /**
   * Mantiene sincronizado el menú de inserción con el documento: query = texto
   * `/…` hasta el cursor en el nodo objetivo; si el cursor sale o se escribe
   * texto normal tras abrir con +, se cierra (limpiando el rango si era slash).
   */
  function syncInsertMenuWithEditor(editor: Editor) {
    const current = activeInsertMenu;
    if (!current) return;
    if (!editor.isEditable) {
      closeInsertMenu(editor, current, true, true);
      return;
    }
    const { selection } = editor.state;
    if (!selection.empty) {
      closeInsertMenu(editor, current, true, true);
      return;
    }
    const resolvedFrom = selection.$from;
    const node = resolvedFrom.parent;
    if (!node.isTextblock) {
      closeInsertMenu(editor, current, true, true);
      return;
    }
    const nodePos = resolvedFrom.before(resolvedFrom.depth);
    if (nodePos !== current.targetPos) {
      closeInsertMenu(editor, current, true, true);
      return;
    }
    const text = node.textContent;
    const offset = resolvedFrom.parentOffset;
    let mode = current.mode;
    let slashFrom = current.slashFrom;
    let anchor = current.anchor;
    let query = current.query;

    if (mode === 'plus') {
      if (text === '') {
        query = '';
      } else if (text.startsWith('/')) {
        mode = 'slash';
        slashFrom = nodePos + 1;
        anchor = 'caret';
        query = text.slice(1, offset);
      } else {
        closeInsertMenu(editor, current, false, true);
        return;
      }
    } else {
      if (!text.startsWith('/') || offset < 1) {
        closeInsertMenu(editor, current, false, true);
        return;
      }
      query = text.slice(1, offset);
    }

    const groups = filterInsertMenuGroups(allInsertGroups, query);
    const flat = flattenInsertItems(groups);
    const queryChanged = query !== current.query;
    const stillActive =
      current.activeId !== null && flat.some((item) => item.id === current.activeId);
    const activeId = flat.length === 0 ? null : stillActive && !queryChanged ? current.activeId : flat[0].id;

    if (
      mode !== current.mode ||
      query !== current.query ||
      slashFrom !== current.slashFrom ||
      anchor !== current.anchor ||
      activeId !== current.activeId
    ) {
      activeInsertMenu = { ...current, mode, slashFrom, anchor, query, activeId };
    }
  }

  function selectInsertItem(item: InsertMenuItem) {
    const editor = editorState.editor;
    const current = activeInsertMenu;
    if (!editor || !current) return;
    activeInsertMenu = null;

    const node = editor.state.doc.nodeAt(current.targetPos);
    if (node && node.isTextblock && node.content.size > 0) {
      const from = current.targetPos + 1;
      const to = from + node.content.size;
      editor.chain().focus().deleteRange({ from, to }).run();
    } else {
      editor.commands.focus();
    }

    if (item.blockSlug) {
      insertBlock(item.blockSlug);
      return;
    }
    if (item.feature) {
      const definition = getControlDefinition(item.feature);
      if (definition?.command) {
        runCommand(editor, definition.command, definition.options);
        editor.view.focus();
      }
    }
  }

  function handleInsertMenuKeydown(view: any, event: KeyboardEvent): boolean {
    const editor = editorState.editor;
    if (!editor || !insertMenuEnabled) return false;
    const current = activeInsertMenu;
    if (current) {
      const flat = flattenInsertItems(filterInsertMenuGroups(allInsertGroups, current.query));
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (flat.length === 0) return true;
        const currentId = activeInsertId;
        const index = Math.max(0, flat.findIndex((item) => item.id === currentId));
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = (index + delta + flat.length) % flat.length;
        activeInsertMenu = { ...current, activeId: flat[nextIndex].id };
        return true;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const active = flat.find((item) => item.id === activeInsertId) ?? flat[0];
        if (active) selectInsertItem(active);
        return true;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        closeInsertMenu(editor, current, true, false);
        return true;
      }
      return false;
    }

    if (
      event.key === '/' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      editor.isEditable &&
      hasInsertableItems(allInsertGroups)
    ) {
      const { selection } = view.state;
      if (!selection.empty) return false;
      const resolvedFrom = selection.$from;
      const parent = resolvedFrom.parent;
      if (!parent.isTextblock || parent.content.size !== 0) return false;
      if (parent.type.name === 'codeBlock') return false;
      event.preventDefault();
      const insertPos = selection.from;
      const targetPos = resolvedFrom.before(resolvedFrom.depth);
      view.dispatch(view.state.tr.insertText('/', insertPos, selection.to));
      openInsertMenu('slash', targetPos, insertPos, 'caret');
      return true;
    }
    return false;
  }

  let hoveredNode: { node: any; pos: number } | null = null;

  function handleNodeChange(data: { node: any; pos: number }) {
    hoveredNode = data.node && data.pos >= 0 ? { node: data.node, pos: data.pos } : null;
  }

  let pinnedDragHandle = $state<{ pos: number; id: number } | null>(null);
  let pinCounter = 0;

  function pinDragHandle(pos: number) {
    pinCounter += 1;
    pinnedDragHandle = { pos, id: pinCounter };
  }

  function handleAddClick() {
    const editor = editorState.editor;
    const hover = hoveredNode;
    if (!editor || !hover?.node || hover.pos < 0 || !editor.isEditable) return;
    const node = hover.node;
    const isEmptyTextblock = node.isTextblock && node.content.size === 0;

    if (isEmptyTextblock) {
      const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, hover.pos + 1));
      editor.view.dispatch(tr);
      editor.view.focus();
      openInsertMenu('plus', hover.pos, null, 'node');
      return;
    }

    const insertPos = hover.pos + node.nodeSize;
    const tr = editor.state.tr.insert(insertPos, editor.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
    editor.view.dispatch(tr);
    // Oculta el handle del nodo hovered y limpia su currentNode en el plugin:
    // el foco ya está en el párrafo nuevo, y el handle no debe quedarse en el
    // nodo anterior hasta que el ratón se mueva (R5.10). El meta es el API del
    // DragHandlePlugin de Tiptap; el próximo mousemove lo vuelve a mostrar.
    editor.view.dispatch(editor.state.tr.setMeta('hideDragHandle', true));
    editor.view.focus();
    openInsertMenu('plus', insertPos, null, 'node');
    pinDragHandle(insertPos);
  }

  function insertMenuReference() {
    const editor = editorState.editor;
    const current = activeInsertMenu;
    if (!editor || !current || editor.isDestroyed) return null;
    const view = editor.view;
    let rect: DOMRect | null = null;
    if (current.anchor === 'node') {
      const dom = view.nodeDOM(current.targetPos);
      const element = dom instanceof Element ? dom : null;
      if (element) {
        const candidate = element.getBoundingClientRect();
        if (candidate.width > 0 || candidate.height > 0) rect = candidate;
      }
    }
    if (!rect) {
      try {
        const pos = Math.min(Math.max(editor.state.selection.from, 1), editor.state.doc.content.size);
        const coords = view.coordsAtPos(pos);
        rect = new DOMRect(coords.left, coords.bottom, 0, 0);
      } catch {
        rect = new DOMRect(0, 0, 0, 0);
      }
    }
    const finalRect = rect;
    return {
      getBoundingClientRect: () => finalRect,
      contextElement: view.dom,
    };
  }

  $effect(() => {
    if (!activeInsertMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && (target.closest('.rte-insert-menu') || target.closest('.drag-handle-add'))) {
        return;
      }
      closeInsertMenu(editorState.editor, activeInsertMenu, true, false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  });

  const featureExtensions = untrack(() => buildFeatureExtensions(features));
  const extensions = untrack(() => [
    ...featureExtensions,
    SvelteCounterExtension,
    SvelteEditableExtension,
    Placeholder.configure({ placeholder }),
  ]);

  onMount(() => {
    editorState.editor = createEditor(
      {
        extensions: [
          ...extensions,
          aiProposalExtension,
          ...(blockExtension ? [blockExtension] : []),
          ...(customExtensions as any),
        ],
        content: toContent(value),
        editable,
        editorProps: {
          attributes: {
            class: 'flexitext',
            ...(id ? { id } : {}),
          },
          handleKeyDown: (view, event) => handleInsertMenuKeydown(view, event),
        },
        onUpdate: ({ editor }) => {
          lastKnownFingerprint = externalDocFingerprint(editor.getJSON());
          if (path) notifyRichTextEditorChanged(path, registrationLocale);
          publishSelection(editor);
          onupdate?.(editor.getJSON());
        },
        onTransaction: ({ editor }) => {
          // Update the state signal to force a re-render
          editorState = { editor };
          if (suppressedBubbleKey) {
            const current = computeSelection(editor);
            if (!current || selectionKey(current) !== suppressedBubbleKey) {
              suppressedBubbleKey = null;
            }
          }
          if (activeInsertMenu) syncInsertMenuWithEditor(editor);
          if (aiMenu?.kind === 'bubble') {
            const selection = computeSelection(editor);
            const base = aiMenu.selection;
            if (
              !selection ||
              selection.empty ||
              selection.from !== base?.from ||
              selection.to !== base?.to
            ) {
              aiMenu = null;
            }
          }
          publishSelection(editor);
        },
      },
    );
    lastKnownFingerprint = externalDocFingerprint(editorState.editor.getJSON());
    unsubscribeBridge = subscribeRichTextBridge((event) => {
      if (event.fieldPath !== path) return;
      const eventLocale = event.locale ?? undefined;
      if (eventLocale !== registrationLocale) return;
      refreshProposalState();
    });
    registerEditor(desiredRegistrationLocale());
  });

  $effect(() => {
    const nextLocale = desiredRegistrationLocale();
    if (!editorState.editor || editorState.editor.isDestroyed) return;
    if (nextLocale !== registrationLocale) {
      registerEditor(nextLocale);
    }
  });

  /**
   * Sincronización con cambios externos del `value` (IA, cambio de locale,
   * refresh del draft): si el valor entrante no coincide con la huella del
   * documento del editor, se aplica con `setContent` sin emitir update para no
   * sobrescribir el borrador y conservando la selección cuando cabe.
   */
  $effect(() => {
    const editor = editorState.editor;
    const incoming = value;
    if (!editor || editor.isDestroyed) return;
    const incomingFp = externalDocFingerprint(incoming);
    if (incomingFp === lastKnownFingerprint) return;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(toContent(incoming), { emitUpdate: false });
    lastKnownFingerprint = externalDocFingerprint(editor.getJSON());
    const size = editor.state.doc.content.size;
    const nextFrom = Math.max(0, Math.min(from, size));
    const nextTo = Math.max(nextFrom, Math.min(to, size));
    try {
      editor.commands.setTextSelection({ from: nextFrom, to: nextTo });
    } catch {
      // Si la selección previa no es válida en el documento nuevo, se deja la del setContent.
    }
  });

  onDestroy(() => {
    aiAbort?.abort();
    aiAbort = null;
    aiPreviewEl = null;
    unsubscribeBridge?.();
    unsubscribeBridge = null;
    unregisterEditor?.();
    unregisterEditor = null;
    editorState.editor?.destroy();
  });
</script>

<svelte:window onkeydown={handleAiKeydown} />

<div class="rte">
  {#if editorState.editor}
    <div class="rte-toolbar-row">
      <EditorToolbar editor={editorState.editor} {toolbar} labels={controlLabels} {icons}>
        {#if aiEnabled && aiToolbarActions.length > 0}
          <div class="rte-ai-toolbar-actions">
            <span class="rte-ai-separator" aria-hidden="true"></span>
            <button
              bind:this={aiToolbarTriggerEl}
              type="button"
              class="rte-ai-toolbar-trigger"
              aria-label={t('fieldAi.open')}
              title={t('fieldAi.open')}
              aria-haspopup="menu"
              aria-expanded={aiMenu?.kind === 'toolbar'}
              onclick={handleToolbarAiClick}
            >
              <span aria-hidden="true">✦</span>
              <span>{t('fieldAi.open')}</span>
            </button>
          </div>
        {/if}
      </EditorToolbar>
    </div>

    <EditorContent editor={editorState.editor} />

    <DragHandle
      editor={editorState.editor}
      showAdd={insertMenuEnabled}
      onAdd={handleAddClick}
      addLabel={t('fields.insertBlock')}
      addIcon={icons?.addBlock}
      dragLabel={t('fields.dragBlock')}
      pinnedNode={pinnedDragHandle}
      onNodeChange={handleNodeChange}
    />

    {#if bubbleMenu !== false && (aiSelectionActions.length > 0 || bubbleMenuGroups.length > 0)}
      <BubbleMenu
        class="bubble-menu"
        editor={editorState.editor}
        shouldShow={shouldShow}
        updateDelay={0}
      >
        {#if bubbleMenuGroups.length > 0}
          <RichTextControls
            editor={editorState.editor}
            groups={bubbleMenuGroups}
            variant="bubble"
            labels={controlLabels}
            {icons}
          />
        {/if}
        {#if aiSelectionActions.length > 0}
          <span class="rte-ai-separator" aria-hidden="true"></span>
          <div class="rte-ai-bubble-actions" role="group" aria-label={t('fieldAi.open')}>
            {#each aiBubbleQuick as action (action.id)}
              <button
                type="button"
                class="rte-ai-bubble-action"
                title={aiActionLabel(action)}
                onmousedown={preventMouseDown}
                onclick={() => handleBubbleAiClick(action)}
              >
                {aiActionLabel(action)}
              </button>
            {/each}
            {#if aiBubbleMore.length > 0}
              <button
                type="button"
                class="rte-ai-bubble-action rte-ai-bubble-more"
                aria-label={t('fieldAi.more')}
                title={t('fieldAi.more')}
                aria-haspopup="menu"
                aria-expanded={aiMenu?.kind === 'bubble'}
                onmousedown={preventMouseDown}
                onclick={handleBubbleMore}
              >
                ⋯
              </button>
            {/if}
          </div>
        {/if}
      </BubbleMenu>
    {/if}

    <RichTextFloating
      open={aiMenu?.kind === 'toolbar'}
      reference={aiToolbarMenuReference}
      trigger={aiToolbarTriggerEl ?? null}
      class="rte-ai-menu"
      role="menu"
      ariaLabel={t('fieldAi.open')}
      onDismiss={() => {
        aiMenu = null;
      }}
    >
      {#if aiMenu?.kind === 'toolbar'}
        {#each aiMenu.entries as entry (entry.action.id)}
          <button
            type="button"
            role="menuitem"
            class="rte-ai-menu-item"
            onmousedown={preventMouseDown}
            onclick={() => handleAiMenuEntry(entry)}
          >
            <span>{aiActionLabel(entry.action)}</span>
            {#if entry.action.description}
              <span class="rte-ai-menu-description">{entry.action.description}</span>
            {/if}
          </button>
        {/each}
      {/if}
    </RichTextFloating>

    <RichTextFloating
      open={aiMenu?.kind === 'bubble'}
      reference={aiBubbleMoreReference}
      trigger={aiBubbleMoreReference}
      class="rte-ai-menu"
      role="menu"
      ariaLabel={t('fieldAi.more')}
      onDismiss={() => {
        aiMenu = null;
      }}
    >
      {#if aiMenu?.kind === 'bubble'}
        {#each aiMenu.entries as entry (entry.action.id)}
          <button
            type="button"
            role="menuitem"
            class="rte-ai-menu-item"
            onmousedown={preventMouseDown}
            onclick={() => handleAiMenuEntry(entry)}
          >
            {aiActionLabel(entry.action)}
          </button>
        {/each}
      {/if}
    </RichTextFloating>

    <RichTextFloating
      open={Boolean(aiInput)}
      reference={aiInputReference}
      class="rte-ai-panel"
      role="dialog"
      ariaLabel={aiInput ? aiActionLabel(aiInput.action) : ''}
      ariaLive="polite"
      focusOnOpen
      onDismiss={cancelAiInput}
    >
      {#if aiInput}
        <div class="rte-ai-panel-header">
          <strong class="rte-ai-panel-title">{aiActionLabel(aiInput.action)}</strong>
          <div class="rte-ai-panel-header-actions">
            <button type="button" class="rte-ai-panel-link" onclick={openAiInChat}>
              {t('fieldAi.openInChat')}
            </button>
            <button
              type="button"
              class="rte-ai-panel-close"
              aria-label={t('fieldAi.close')}
              onclick={cancelAiInput}
            >
              ×
            </button>
          </div>
        </div>

        <div class="rte-ai-inputs">
          {#each aiInput.action.input ?? [] as input (input.name)}
            {@const inputId = `rte-ai-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}-${aiInput.action.id}-${input.name}`}
            {#if input.type === 'boolean'}
              <label class="rte-ai-checkbox" for={inputId}>
                <input
                  id={inputId}
                  type="checkbox"
                  checked={aiInput.inputs[input.name] === true}
                  onchange={(event) => setAiInput(input.name, event.currentTarget.checked)}
                />
                <span>{aiInputLabel(input.label, input.name)}</span>
              </label>
            {:else}
              <label class="rte-ai-input-label" for={inputId}>
                {aiInputLabel(input.label, input.name)}
                {#if input.required}<span class="rte-ai-required">*</span>{/if}
              </label>
              {#if input.type === 'textarea'}
                <textarea
                  id={inputId}
                  class="rte-ai-input"
                  rows="3"
                  placeholder={input.placeholder ?? ''}
                  value={aiInputValue(input.name)}
                  oninput={(event) => setAiInput(input.name, event.currentTarget.value)}
                ></textarea>
              {:else if input.type === 'select'}
                <select
                  id={inputId}
                  class="rte-ai-input"
                  value={aiInputValue(input.name)}
                  onchange={(event) => setAiInput(input.name, event.currentTarget.value)}
                >
                  {#if !input.required}<option value=""></option>{/if}
                  {#each input.options ?? [] as option (option.value)}
                    <option value={option.value}>
                      {aiInputLabel(option.label, option.value)}
                    </option>
                  {/each}
                </select>
              {:else if input.type === 'number'}
                <input
                  id={inputId}
                  class="rte-ai-input"
                  type="number"
                  value={aiInputValue(input.name)}
                  oninput={(event) => setAiInput(input.name, event.currentTarget.value)}
                />
              {:else}
                <input
                  id={inputId}
                  class="rte-ai-input"
                  type="text"
                  placeholder={input.placeholder ?? ''}
                  value={aiInputValue(input.name)}
                  oninput={(event) => setAiInput(input.name, event.currentTarget.value)}
                />
              {/if}
            {/if}
          {/each}
          {#if aiInput.inputError}
            <p class="rte-ai-error" role="alert">{aiInput.inputError}</p>
          {/if}
          <div class="rte-ai-panel-actions">
            <button type="button" class="rte-ai-generate" onclick={submitAiPanel}>
              {t('fieldAi.generate')}
            </button>
            <button type="button" class="rte-ai-cancel" onclick={cancelAiInput}>
              {t('fieldAi.cancel')}
            </button>
          </div>
        </div>
      {/if}
    </RichTextFloating>

    {#if activeInsertMenu}
      <InsertMenu
        groups={visibleInsertGroups}
        activeId={activeInsertId}
        reference={insertMenuReference}
        labels={controlLabels}
        {icons}
        onSelect={selectInsertItem}
        onHover={(id) => {
          if (activeInsertMenu) activeInsertMenu = { ...activeInsertMenu, activeId: id };
        }}
      />
    {/if}

  {/if}
</div>

<style>
  .rte {
      position: relative;
  }

  .rte-toolbar-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin-bottom: 1.75rem;
  }

  .rte-toolbar-row > :global(.rte-editor-toolbar) {
      flex: 1 1 auto;
      margin-bottom: 0;
  }

  .rte-ai-toolbar-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      margin-inline-start: auto;
  }

  .rte-ai-toolbar-trigger {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 8px;
      border: 1px solid transparent;
      border-radius: var(--admin-radius-sm, 4px);
      background: transparent;
      color: var(--admin-fg, #1f2328);
      font: inherit;
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
  }

  .rte-ai-toolbar-trigger:hover,
  .rte-ai-toolbar-trigger:focus-visible {
      border-color: var(--admin-border, #ebebeb);
      background: var(--admin-bg-muted, rgb(0 0 0 / 0.06));
      outline: none;
  }

  .rte-ai-toolbar-trigger[aria-expanded='true'] {
      border-color: var(--admin-accent, #0969da);
      background: var(--admin-accent-subtle, #ddf4ff);
      color: var(--admin-accent, #0969da);
  }

  .rte-ai-separator {
      display: inline-block;
      width: 1px;
      align-self: stretch;
      margin: 2px 4px;
      background: var(--admin-border, #d0d7de);
  }

  :global(.bubble-menu) {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      max-width: min(640px, 90vw);
      flex-wrap: wrap;
  }

  .rte-ai-bubble-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
  }

  .rte-ai-bubble-action {
      padding: 4px 7px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
  }

  .rte-ai-bubble-action:hover,
  .rte-ai-bubble-action:focus-visible,
  .rte-ai-bubble-action[aria-expanded='true'] {
      background: var(--theme-elevation-100, #f3f4f6);
      outline: none;
  }

  :global(.rte-ai-menu),
  :global(.rte-ai-panel) {
      z-index: 70;
      width: min(320px, 86vw);
      padding: 8px;
      overflow: auto;
      border: 1px solid var(--admin-border, #d0d7de);
      border-radius: 6px;
      background: var(--admin-bg, #fff);
      color: var(--admin-fg, #1f2328);
      box-shadow: 0 4px 18px rgb(0 0 0 / 0.16);
      font-size: 13px;
  }

  :global(.rte-ai-menu) {
      display: flex;
      flex-direction: column;
      gap: 2px;
  }

  .rte-ai-menu-item {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      width: 100%;
      padding: 6px 8px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
  }

  .rte-ai-menu-item:hover,
  .rte-ai-menu-item:focus-visible {
      background: var(--theme-elevation-100, #f3f4f6);
      outline: none;
  }

  .rte-ai-menu-description {
      font-size: 11px;
      color: var(--admin-fg-muted, #59636e);
  }

  :global(.rte-ai-panel) {
      display: flex;
      flex-direction: column;
      gap: 8px;
  }

  .rte-ai-panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
  }

  .rte-ai-panel-title {
      font-size: 13px;
  }

  .rte-ai-panel-header-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
  }

  .rte-ai-panel-link,
  .rte-ai-panel-close {
      padding: 2px 5px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--admin-fg-muted, #59636e);
      font: inherit;
      font-size: 11px;
      cursor: pointer;
  }

  .rte-ai-panel-close {
      font-size: 16px;
      line-height: 1;
  }

  .rte-ai-panel-link:hover,
  .rte-ai-panel-close:hover,
  .rte-ai-panel-link:focus-visible,
  .rte-ai-panel-close:focus-visible {
      background: var(--theme-elevation-100, #f3f4f6);
      outline: none;
  }

  .rte-ai-inputs {
      display: flex;
      flex-direction: column;
      gap: 6px;
  }

  .rte-ai-input-label {
      font-size: 12px;
      color: var(--admin-fg-muted, #59636e);
  }

  .rte-ai-required {
      margin-left: 3px;
      color: var(--theme-error-500, #d1242f);
  }

  .rte-ai-input {
      width: 100%;
      box-sizing: border-box;
      padding: 5px 7px;
      border: 1px solid var(--admin-border, #d0d7de);
      border-radius: 4px;
      background: var(--admin-bg, #fff);
      color: inherit;
      font: inherit;
  }

  .rte-ai-checkbox {
      display: inline-flex;
      align-items: center;
      gap: 6px;
  }

  .rte-ai-panel-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: flex-end;
  }

  .rte-ai-panel-actions button {
      padding: 4px 10px;
      border: 1px solid var(--admin-border, #d0d7de);
      border-radius: 4px;
      background: var(--admin-bg, #fff);
      color: inherit;
      font: inherit;
      cursor: pointer;
  }

  .rte-ai-generate {
      border-color: var(--admin-accent, #0969da) !important;
      color: var(--admin-accent, #0969da) !important;
  }

  .rte-ai-error {
      margin: 0;
      padding: 5px 7px;
      border-radius: 4px;
      background: color-mix(in srgb, var(--theme-error-500, #d1242f) 12%, transparent);
      color: var(--theme-error-700, #a40e26);
      font-size: 12px;
  }

  :global(.rte-ai-spinner) {
      display: inline-block;
      width: 12px;
      height: 12px;
      flex: none;
      border: 2px solid var(--admin-border, #d0d7de);
      border-top-color: var(--admin-accent, #0969da);
      border-radius: 50%;
      animation: rte-ai-spin 0.8s linear infinite;
  }

  :global(.rte-ai-diff-source-hidden) {
      display: none !important;
  }

  :global(.rte-ai-diff-card) {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 8px 0;
      padding: 10px 12px;
      border: 1px solid var(--admin-border, #d0d7de);
      border-radius: 6px;
      background: var(--admin-bg, #fff);
      color: var(--admin-fg, #1f2328);
      box-shadow: 0 2px 10px rgb(0 0 0 / 0.08);
      font-size: 13px;
      line-height: 1.5;
      text-align: left;
      user-select: text;
  }

  :global(.rte-ai-diff-head) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px 10px;
  }

  :global(.rte-ai-live-title) {
      display: inline-flex;
      align-items: center;
      gap: 7px;
  }

  :global(.rte-ai-diff-label) {
      font-size: 12px;
      font-weight: 600;
      color: var(--admin-fg-muted, #59636e);
  }

  :global(.rte-ai-diff-actions) {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
  }

  :global(.rte-ai-diff-btn) {
      padding: 3px 9px;
      border: 1px solid var(--admin-border, #d0d7de);
      border-radius: 4px;
      background: var(--admin-bg, #fff);
      color: inherit;
      font: inherit;
      font-size: 12px;
      line-height: 1.4;
      cursor: pointer;
  }

  :global(.rte-ai-diff-btn--accept) {
      border-color: var(--admin-success, #1a7f37);
      color: var(--admin-success, #1a7f37);
  }

  :global(.rte-ai-diff-btn--accept:hover),
  :global(.rte-ai-diff-btn--accept:focus-visible) {
      background: color-mix(in srgb, var(--admin-success, #1a7f37) 12%, transparent);
      outline: none;
  }

  :global(.rte-ai-diff-btn--discard:hover),
  :global(.rte-ai-diff-btn--ghost:hover),
  :global(.rte-ai-diff-btn--discard:focus-visible),
  :global(.rte-ai-diff-btn--ghost:focus-visible) {
      background: var(--theme-elevation-100, #f3f4f6);
      outline: none;
  }

  :global(.rte-ai-diff-body) {
      display: flex;
      flex-direction: column;
      gap: 6px;
  }

  :global(.rte-ai-diff-side) {
      min-width: 0;
      padding: 8px 10px;
      border-left: 3px solid transparent;
      border-radius: 4px;
  }

  :global(.rte-ai-diff-side--old) {
      border-left-color: var(--admin-danger, #cf222e);
      background: color-mix(in srgb, var(--admin-danger, #cf222e) 11%, transparent);
  }

  :global(.rte-ai-diff-side--new) {
      border-left-color: var(--admin-success, #1a7f37);
      background: color-mix(in srgb, var(--admin-success, #1a7f37) 11%, transparent);
  }

  :global(.rte-ai-diff-tag) {
      display: block;
      margin-bottom: 3px;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--admin-fg-muted, #59636e);
  }

  :global(.rte-ai-diff-side--old .rte-ai-diff-tag) {
      color: var(--admin-danger, #cf222e);
  }

  :global(.rte-ai-diff-side--new .rte-ai-diff-tag) {
      color: var(--admin-success, #1a7f37);
  }

  :global(.rte-ai-diff-content) {
      min-width: 0;
  }

  :global(.rte-ai-diff-content :is(p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre)) {
      margin: 0 0 0.35em;
  }

  :global(.rte-ai-diff-content > :last-child) {
      margin-bottom: 0;
  }

  :global(.rte-ai-diff-content a) {
      pointer-events: none;
  }

  :global(.rte-ai-diff-block),
  :global(.rte-ai-diff-fallback),
  :global(.rte-ai-diff-attrs) {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 12px;
  }

  :global(.rte-ai-live-preview-text) {
      white-space: pre-wrap;
      word-break: break-word;
  }

  :global(.rte-ai-live-preview-text:empty)::before {
      content: '…';
      opacity: 0.5;
  }

  :global(.rte-ai-live-message),
  :global(.rte-ai-live-error) {
      margin: 0;
      font-size: 12px;
      white-space: pre-wrap;
  }

  :global(.rte-ai-live-error) {
      padding: 5px 7px;
      border-radius: 4px;
      background: color-mix(in srgb, var(--theme-error-500, #d1242f) 12%, transparent);
      color: var(--theme-error-700, #a40e26);
  }

  :global(.flexitext) {
      /* La izquierda aloja los controles flotantes del DragHandle (+ y arrastre). */
      padding: var(--admin-space-4);
      padding-inline-start: calc(var(--admin-space-4) + 18px);
      border-left: 1px solid var(--admin-border, #ebebeb);
      outline: none;
  }

  :global(.flexitext:focus) {
      border-left-color: var(--admin-accent, #0969da);
  }

  :global(.svelte-renderer:first-child > div) {
        margin-top: 0;
  }

  :global(.rtf .drag-handle) {
      margin-left: -5px;
  }

  :global(.bubble-menu) {
      z-index: 40;
      padding: 2px;
      border: 1px solid var(--admin-border);
      border-radius: var(--admin-radius-sm);
      background: var(--admin-bg);
      box-shadow: 0 2px 8px rgb(0 0 0 / 0.15);
  }
</style>
