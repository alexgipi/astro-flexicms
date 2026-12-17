import { describe, expect, it } from 'vitest';
import { Editor, Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

/**
 * Regresión del nombre del nodo embebido (R6): un tipo llamado igual que un
 * **grupo** del schema reescribe la expresión de contenido que lo referencia.
 * El `doc` de Tiptap declara `content: 'block+'`, donde `block` es el grupo de
 * nodos de nivel bloque; un nodo llamado `block` hace que ProseMirror resuelva
 * el término hacia el *tipo*, el doc deja de aceptar párrafos y cualquier
 * reemplazo a nivel de doc (el `trailingNode` del StarterKit, el
 * `insertContent` del drawer) lanza "Called contentMatchAt on a node with
 * invalid content". El nodo se llama `flexiBlock` y este test fija ese nombre.
 */

/** Un atom como el de `Block.ts`, parametrizado por nombre para la regresión. */
function embeddedNode(name: string) {
	return Node.create({
		name,
		group: 'block',
		atom: true,
		draggable: true,
		inline: false,
		addAttributes() {
			return {
				blockType: { default: null },
				blockName: { default: '' },
			};
		},
		parseHTML() {
			return [{ tag: 'flexi-block' }];
		},
		renderHTML({ HTMLAttributes }) {
			return ['flexi-block', mergeAttributes(HTMLAttributes)];
		},
	});
}

function mountEditor(nodeName: string) {
	const element = document.createElement('div');
	document.body.appendChild(element);
	const editor = new Editor({
		element,
		extensions: [StarterKit.configure({ heading: false }), embeddedNode(nodeName)],
		content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hola' }] }] },
	});
	return { editor, element };
}

describe('nombre del nodo embebido (regresión: colisión nodo/grupo)', () => {
	it('con flexiBlock el doc acepta párrafos y el nodo, y el doc montado es válido', () => {
		const { editor, element } = mountEditor('flexiBlock');
		try {
			const top = editor.schema.topNodeType;
			expect(top.contentMatch.matchType(editor.schema.nodes.paragraph)).toBeTruthy();
			expect(top.contentMatch.matchType(editor.schema.nodes.flexiBlock)).toBeTruthy();
			// El doc montado (con su párrafo) satisface el spec del doc.
			expect(editor.state.doc.type.contentMatch.matchFragment(editor.state.doc.content)).toBeTruthy();
		} finally {
			editor.destroy();
			element.remove();
		}
	});

	it('insertar el nodo embebido funciona y no rompe el resto del documento', () => {
		const { editor, element } = mountEditor('flexiBlock');
		try {
			editor
				.chain()
				.focus()
				.insertContent({ type: 'flexiBlock', attrs: { blockType: 'quote', blockName: '' } })
				.run();
			const types: string[] = [];
			editor.state.doc.forEach((node) => types.push(node.type.name));
			expect(types).toContain('flexiBlock');
			expect(types).toContain('paragraph');
			// Y el documento resultante sigue siendo válido para su propio spec.
			expect(editor.state.doc.type.contentMatch.matchFragment(editor.state.doc.content)).toBeTruthy();
		} finally {
			editor.destroy();
			element.remove();
		}
	});

	it('un nodo llamado block (el nombre original) corrompe el schema: documenta el bug', () => {
		const { editor, element } = mountEditor('block');
		try {
			// El término `block` de `content: 'block+'` se resuelve hacia el tipo:
			// el doc deja de aceptar párrafos (el síntoma del bug original).
			expect(editor.schema.topNodeType.contentMatch.matchType(editor.schema.nodes.paragraph)).toBeFalsy();
			// Y el doc montado ya no satisface su propio spec.
			expect(editor.state.doc.type.contentMatch.matchFragment(editor.state.doc.content)).toBeFalsy();
		} finally {
			editor.destroy();
			element.remove();
		}
	});
});
