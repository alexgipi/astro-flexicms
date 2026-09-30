import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';

import {
	DEFAULT_TOOLBAR,
	MINIMAL_TOOLBAR,
	canRunCommand,
	hasCommand,
	resolveToolbar,
	runCommand,
	type ToolbarItem,
} from './toolbar';

function crearEditor() {
	const element = document.createElement('div');
	document.body.appendChild(element);

	return new Editor({ element, extensions: [StarterKit], content: '<p>hola</p>' });
}

/**
 * Coloca el cursor dentro del primer nodo del documento.
 *
 * `runCommand` encadena un `focus()` sin argumentos, que lleva el cursor al final
 * del documento; como `StarterKit` añade un párrafo vacío al final, el cursor
 * queda ahí y no dentro del nodo que acaba de transformarse. En el navegador la
 * selección la tiene el usuario, así que hay que colocarla explícitamente para
 * preguntar por `isActive`.
 */
function alInteriorDelPrimero(editor: Editor) {
	editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)));
}

const item = (id: string): ToolbarItem => {
	const encontrado = DEFAULT_TOOLBAR.find((i) => i.id === id);

	if (!encontrado) {
		throw new Error(`DEFAULT_TOOLBAR no tiene el item "${id}"`);
	}

	return encontrado;
};

describe('resolveToolbar', () => {
	it('resuelve undefined y "default" a la toolbar por defecto', () => {
		expect(resolveToolbar(undefined)).toBe(DEFAULT_TOOLBAR);
		expect(resolveToolbar('default')).toBe(DEFAULT_TOOLBAR);
	});

	it('resuelve "minimal" y los modos sin barra a listas concretas', () => {
		expect(resolveToolbar('minimal')).toBe(MINIMAL_TOOLBAR);
		expect(resolveToolbar('none')).toEqual([]);
		expect(resolveToolbar(false)).toEqual([]);
	});

	it('deja pasar una lista explícita tal cual', () => {
		const propia: ToolbarItem[] = [{ id: 'bold', label: 'B', command: 'toggleBold' }];

		expect(resolveToolbar(propia)).toBe(propia);
	});
});

describe('hasCommand', () => {
	it('reconoce los comandos que trae el schema', () => {
		const editor = crearEditor();

		expect(hasCommand(editor, 'toggleBold')).toBe(true);
		expect(hasCommand(editor, 'toggleHeading')).toBe(true);
		expect(hasCommand(editor, 'setHorizontalRule')).toBe(true);
	});

	it('filtra los items cuyo comando no existe en el schema', () => {
		const editor = crearEditor();
		const sinSchema: ToolbarItem[] = [
			{ id: 'table', label: 'Tabla', command: 'insertTable' },
		];

		expect(resolveToolbar(sinSchema).filter((i) => hasCommand(editor, i.command))).toEqual([]);
	});
});

describe('runCommand', () => {
	it('ejecuta un comando sin atributos', () => {
		const editor = crearEditor();

		editor.commands.selectAll();
		runCommand(editor, 'toggleBold');

		expect(editor.getJSON().content?.[0].content?.[0].marks?.map((m) => m.type)).toContain(
			'bold'
		);
	});

	it('pasa los atributos a los comandos parametrizados', () => {
		const editor = crearEditor();

		editor.commands.selectAll();
		runCommand(editor, 'toggleHeading', { level: 2 });

		const nodo = editor.getJSON().content?.[0];

		expect(nodo?.type).toBe('heading');
		expect(nodo?.attrs?.level).toBe(2);
	});

	it('no revienta si el comando no existe', () => {
		const editor = crearEditor();

		expect(() => runCommand(editor, 'insertTable')).not.toThrow();
	});

	it('aplica el nivel que declara el item de título de DEFAULT_TOOLBAR', () => {
		for (const [id, level] of [
			['heading-1', 1],
			['heading-2', 2],
		] as const) {
			const editor = crearEditor();
			const titulo = item(id);

			expect(titulo.options).toEqual({ level });
			expect(titulo.isActive?.(editor)).toBe(false);

			editor.commands.selectAll();
			runCommand(editor, titulo.command, titulo.options);

			const nodo = editor.getJSON().content?.[0];

			expect(nodo?.type).toBe('heading');
			expect(nodo?.attrs?.level).toBe(level);

			alInteriorDelPrimero(editor);
			expect(titulo.isActive?.(editor)).toBe(true);
		}
	});
});

describe('canRunCommand', () => {
	it('informa de si un comando se puede ejecutar ahora', () => {
		const editor = crearEditor();

		editor.commands.selectAll();
		runCommand(editor, 'toggleBold');

		expect(canRunCommand(editor, 'undo')).toBe(true);
		expect(canRunCommand(editor, 'redo')).toBe(false);
	});

	it('devuelve false en lugar de reventar si el comando no existe', () => {
		const editor = crearEditor();

		expect(canRunCommand(editor, 'insertTable')).toBe(false);
	});
});

describe('isActive por defecto', () => {
	it('usa el id del item cuando no declara isActive', () => {
		const editor = crearEditor();
		const negrita = item('bold');

		expect(negrita.isActive).toBeUndefined();

		editor.commands.selectAll();
		runCommand(editor, negrita.command, negrita.options);

		expect(editor.isActive(negrita.id)).toBe(true);
	});
});
