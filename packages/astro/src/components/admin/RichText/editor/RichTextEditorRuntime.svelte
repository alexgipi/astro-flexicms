<script lang="ts">
  import "./styles.css";
  import { onMount, onDestroy, getAllContexts, untrack } from 'svelte';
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
    type RichTextEditorConfig,
    type InsertMenuGroup,
    type InsertMenuItem,
  } from '@flexicms/richtext';
  import Placeholder from '@tiptap/extension-placeholder';
  import { isTextSelection, type Editor } from '@tiptap/core';
  import { TextSelection } from '@tiptap/pm/state';
  import { effectiveFields, formatDraftValue } from '@flexicms/core/admin/field-form';
  import { rowId } from '@flexicms/core/admin/path';
  import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
  import type { FormBlocksMeta } from '@flexicms/core/admin/form-meta';
  import { getTranslation } from '../../../../svelte-i18n.svelte';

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
    customExtensions = [],
    blocks = [],
    errors = {},
    submittedErrors = {},
    initBlocksCollapsed = false,
    insertBlocksCollapsed = false,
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
    if (!isTextSelection(state.selection)) return false;
    if (state.selection.empty) return false;
    return state.doc.textBetween(from, to).length > 0;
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
          ...(blockExtension ? [blockExtension] : []),
          ...(customExtensions as any),
        ],
        // Solo en el montaje: `editable` y el contenido no se resincronizan luego
        // (tras guardar, `DocForm` regenera el draft y un `setContent` movería el
        // cursor; cuando un `condition` oculta el campo, el componente se remonta).
        content: toContent(value),
        editable,
        editorProps: {
          attributes: {
            class: 'flexitext',
            ...(id ? { id } : {}),
          },
          handleKeyDown: (view, event) => handleInsertMenuKeydown(view, event),
        },
        onUpdate: ({ editor }) => onupdate?.(editor.getJSON()),
        onTransaction: ({ editor }) => {
          // Update the state signal to force a re-render
          editorState = { editor };
          if (activeInsertMenu) syncInsertMenuWithEditor(editor);
        },
      },
    );
  });

  onDestroy(() => {
    editorState.editor?.destroy();
  });
</script>

<div class="rte">
  {#if editorState.editor}
    <EditorToolbar editor={editorState.editor} {toolbar} labels={controlLabels} {icons} />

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

    {#if bubbleMenu !== false && bubbleMenuGroups.length > 0}
      <BubbleMenu class="bubble-menu" editor={editorState.editor} shouldShow={shouldShow}>
        <RichTextControls
          editor={editorState.editor}
          groups={bubbleMenuGroups}
          variant="bubble"
          labels={controlLabels}
          {icons}
        />
      </BubbleMenu>
    {/if}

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

  .rte > :global(.rte-editor-toolbar) {
      margin-bottom: 1.75rem;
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
