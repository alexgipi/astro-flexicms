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
export { default as RichTextEditor } from './RichTextEditor.svelte';
export { DEFAULT_TOOLBAR, MINIMAL_TOOLBAR } from './toolbar';
export type { Toolbar, ToolbarItem, ToolbarMode } from './toolbar';
export { docToPlainText, isEmptyDoc, isRichTextDoc, plainTextToDoc } from './doc';
export type { RichTextDoc } from './doc';
