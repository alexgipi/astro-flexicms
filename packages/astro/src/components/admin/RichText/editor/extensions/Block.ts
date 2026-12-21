import { Node, mergeAttributes } from '@tiptap/core';
import { SvelteNodeViewRenderer } from '@flexicms/richtext';
import type { FormBlocksMeta } from '@flexicms/core/admin/form-meta';
import type { getAllContexts } from 'svelte';

import BlockNodeView from '../components/BlockNodeView.svelte';

/**
 * Extensión del nodo `flexiBlock` (rich-text/spec R6): un bloque embebido del
 * campo `blocks`, atom y arrastrable, cuyos datos viven en `attrs` con el mismo
 * shape que una fila del campo `blocks` — `blockType`, `blockName?` y una clave
 * por campo del bloque. El editor solo registra el nodo cuando el campo declara
 * bloques; si no, un `flexiBlock` en un documento guardado se descarta al
 * reabrir, igual que cualquier nodo fuera del schema (R2.4).
 *
 * El nombre NO puede ser `block`: el `doc` de Tiptap declara `content: 'block+'`,
 * donde `block` es un **grupo** de nodos, y ProseMirror resuelve el término de
 * la expresión hacia el *tipo* con ese nombre cuando existe. Un nodo llamado
 * `block` en el grupo `block` reescribe el spec del doc a "uno o más atoms", el
 * doc deja de aceptar párrafos y cualquier reemplazo a nivel de doc (incluido el
 * `trailingNode` del StarterKit) lanza "Called contentMatchAt on a node with
 * invalid content". Nombres de nodo ≠ nombres de grupo (`block`, `inline`).
 *
 * Una attr por nombre de campo (unión de todos los bloques del campo): los attrs
 * de ProseMirror son estáticos por extensión y los nombres de campo varían por
 * `blockType`. `Node.toJSON()` serializa todos los attrs (no omite defaults),
 * así que el documento persistido lleva el bloque completo.
 *
 * Los bloques y el `mode` viajan en `options`: el NodeView los lee de
 * `extension.options` (no hay context del DocForm dentro de un NodeView). Tampoco
 * hay context de i18n: el NodeView se monta como raíz Svelte propia, así que el
 * editor le pasa el context del Admin (`getAllContexts()`) para que
 * `getTranslation()` dentro del NodeView encuentre la raíz que lo inicializó.
 */
export function createBlockExtension(
	blocks: FormBlocksMeta[],
	mode: 'create' | 'edit',
	adminContext?: ReturnType<typeof getAllContexts>,
	path = '',
	initBlocksCollapsed = false,
	getErrors: () => Record<string, string> = () => ({}),
	getSubmittedErrors: () => Record<string, string> = () => ({}),
) {
	const fieldNames = new Set<string>();
	for (const block of blocks) {
		for (const nested of block.fields) {
			if (nested.name) fieldNames.add(nested.name);
		}
	}
	return Node.create({
		name: 'flexiBlock',
		group: 'block',
		atom: true,
		draggable: true,
		inline: false,

		addOptions() {
			return { blocks, mode, path, initBlocksCollapsed, getErrors, getSubmittedErrors };
		},

		addAttributes() {
			const attrs: Record<string, { default: unknown }> = {
				id: { default: null },
				blockType: { default: null },
				blockName: { default: '' },
			};
			for (const name of fieldNames) {
				attrs[name] = { default: null };
			}
			return attrs;
		},

		parseHTML() {
			return [{ tag: 'flexi-block' }];
		},

		renderHTML({ HTMLAttributes }) {
			return ['flexi-block', mergeAttributes(HTMLAttributes)];
		},

		addNodeView() {
			return SvelteNodeViewRenderer(BlockNodeView, adminContext ? { context: adminContext } : undefined);
		},
	});
}
