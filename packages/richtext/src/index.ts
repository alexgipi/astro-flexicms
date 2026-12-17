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
export { default as createEditor } from './createEditor';
export { default as SvelteRenderer } from './SvelteRenderer';
export { default as SvelteNodeViewRenderer } from './SvelteNodeViewRenderer.svelte';
export { default as EditorContent } from './EditorContent.svelte';
export { default as NodeViewWrapper } from './NodeViewWrapper.svelte';
export { default as NodeViewContent } from './NodeViewContent.svelte';
export { default as DragHandle } from './DragHandle.svelte';
export { default as BubbleMenu } from './BubbleMenu.svelte';


export {
  DEFAULT_TOOLBAR,
  MINIMAL_TOOLBAR,
  canRunCommand, hasCommand, resolveToolbar, runCommand
} from './toolbar';
export type { Toolbar, ToolbarItem, ToolbarMode } from './toolbar';
export { docToPlainText, isEmptyDoc, isRichTextDoc, plainTextToDoc, validateRichTextDoc, RICH_TEXT_NODES, RICH_TEXT_MARKS } from './doc';
export type { RichTextDoc } from './doc';
