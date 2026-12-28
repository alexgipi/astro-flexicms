/**
 * Superficie pública de `@flexicms/richtext` — **solo navegador**.
 *
 * Deliberadamente **no** reexporta ningún símbolo de `@flexicms/tiptap-svelte`
 * (R3.2): `useEditor`, `EditorContent` y `SvelteNodeViewRenderer` tienen su contrato
 * en `specs/richtext/tiptap-svelte/`, y reexportarlos aquí haría que pareciera
 * propiedad del dominio. Tampoco aparece `createEditor`, que es la API de
 * `svelte-tiptap`, un paquete descartado a propósito.
 *
 * El camino de servidor es la entrada `./server`, que sí puede usarse desde una
 * ruta de API porque no arrastra Tiptap ni el binding.
 */
export { default as EditorToolbar } from './EditorToolbar.svelte';
export { default as RichTextControls } from './RichTextControls.svelte';
export { default as InsertMenu } from './InsertMenu.svelte';
export { default as createEditor } from './createEditor';
export { default as SvelteRenderer } from './SvelteRenderer';
export { default as SvelteNodeViewRenderer } from './SvelteNodeViewRenderer.svelte';
export { default as EditorContent } from './EditorContent.svelte';
export { default as NodeViewWrapper } from './NodeViewWrapper.svelte';
export { default as NodeViewContent } from './NodeViewContent.svelte';
export { default as DragHandle } from './DragHandle.svelte';
export { default as BubbleMenu } from './BubbleMenu.svelte';
export { default as RichTextRenderer } from './RichTextRenderer.svelte';
export { richTextToHtml } from './render';
export type { RichTextRenderOptions } from './render';

export {
  DEFAULT_TOOLBAR,
  MINIMAL_TOOLBAR,
  BUILTIN_CONTROLS,
  SELECTOR_CONTROLS,
  canRunCommand, hasCommand, resolveToolbar, resolveControlGroups, runCommand,
  controlLabel, controlIsAvailable, getControlDefinition, isSelectorId,
} from './toolbar';
export type { Toolbar, ToolbarItem, ToolbarMode, BuiltinControl } from './toolbar';
export {
  DEFAULT_BUBBLE_MENU,
  RICH_TEXT_CONTROL_IDS,
  RICH_TEXT_FEATURES,
  RICH_TEXT_INLINE_CONTROLS,
  isControlId,
  isFeatureId,
  isInlineControlId,
  resolveFeatures,
} from './config';
export type {
  FeatureId,
  RichTextBubbleMenu,
  RichTextControl,
  RichTextControlGroup,
  RichTextDropdown,
  RichTextEditorConfig,
  RichTextFeatures,
  RichTextToolbar,
} from './config';
export { buildFeatureExtensions } from './extensions';
export {
  buildInsertMenuGroups,
  filterInsertMenuGroups,
  flattenInsertItems,
  hasInsertableItems,
  normalizeInsertQuery,
} from './insert-menu';
export type {
  InsertMenuBlock,
  InsertMenuGroup,
  InsertMenuGroupId,
  InsertMenuItem,
} from './insert-menu';
export { DEFAULT_ICONS, defaultIconFor } from './components/icons';
export {
  BoldIcon, ItalicIcon, UnderlineIcon, StrikeIcon, CodeIcon, LinkIcon,
  ParagraphIcon, HeadingIcon, HeadingOneIcon, HeadingTwoIcon, HeadingThreeIcon,
  HeadingFourIcon, HeadingFiveIcon, HeadingSixIcon, ListIcon, ListOrderedIcon,
  BlockquoteIcon, CodeBlockIcon, HorizontalRuleIcon, UndoIcon, RedoIcon,
  PlusIcon, BlockIcon, ChevronDownIcon, CloseIcon, GripVerticalIcon,
} from './components/icons';
export { docToPlainText, isEmptyDoc, isRichTextDoc, plainTextToDoc, validateRichTextDoc, RICH_TEXT_NODES, RICH_TEXT_MARKS } from './doc';
export type { RichTextDoc } from './doc';
export {
  AI_RICHTEXT_LIMITS,
  RichTextConversionError,
  buildRichTextOutline,
  filterRichTextDocByRefs,
  filterRichTextOutline,
  isRichTextMarkdownSafe,
  limitRichTextOutline,
  markdownToRichTextDoc,
  richTextBlocksToDoc,
  richTextBlocksToNodes,
  richTextBlockInputToAttrs,
  richTextDocFingerprint,
  richTextDocToMarkdown,
  validateRichTextBlockAttrs,
  validateRichTextBlocks,
  validateRichTextForField,
} from './ai';
export type {
  MarkdownToRichTextOptions,
  RichTextBlockInput,
  RichTextBlockSchema,
  RichTextBlockValidationOptions,
  RichTextOutlineMark,
  RichTextOutlineNode,
  RichTextOutlineResult,
} from './ai';
