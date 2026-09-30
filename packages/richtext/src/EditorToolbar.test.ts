import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { tick } from 'svelte';

import EditorToolbar from './EditorToolbar.svelte';
import { DEFAULT_TOOLBAR, MINIMAL_TOOLBAR, type Toolbar } from './toolbar';
import { HEADINGS } from './extensions/Headings';

function crearEditor() {
	const element = document.createElement('div');
	document.body.appendChild(element);

	// Schema real del editor: `StarterKit` sin `heading` + los nodos `h1`…`h6`.
	return new Editor({
		element,
		extensions: [StarterKit.configure({ heading: false }), ...HEADINGS],
		content: '<p>hola</p>',
	});
}

/** Coloca el cursor dentro del primer nodo, para que `isActive` tenga algo que mirar. */
function alInteriorDelPrimero(editor: Editor) {
	editor.commands.focus(2);
}

const botones = () => screen.queryAllByRole('button');

describe('EditorToolbar', () => {
	it('pinta un botón por item de la toolbar por defecto', () => {
		render(EditorToolbar, { props: { editor: crearEditor() } });

		expect(botones()).toHaveLength(DEFAULT_TOOLBAR.length);
	});

	it('acepta "minimal" como prop', () => {
		render(EditorToolbar, { props: { editor: crearEditor(), toolbar: 'minimal' } });

		expect(botones()).toHaveLength(MINIMAL_TOOLBAR.length);
	});

	it('no pinta botones con toolbar=false', () => {
		render(EditorToolbar, { props: { editor: crearEditor(), toolbar: false } });

		expect(botones()).toHaveLength(0);
	});

	it('omite los items cuyo comando no trae el schema', () => {
		const toolbar: Toolbar = [
			{ id: 'bold', label: 'Negrita', command: 'toggleBold' },
			{ id: 'table', label: 'Tabla', command: 'insertTable' },
		];

		render(EditorToolbar, { props: { editor: crearEditor(), toolbar } });

		expect(botones()).toHaveLength(1);
		expect(screen.queryByTitle('Tabla')).toBeNull();
	});

	it('marca el botón del item activo', async () => {
		const editor = crearEditor();
		render(EditorToolbar, { props: { editor } });

		alInteriorDelPrimero(editor);
		await tick();

		const negrita = screen.getByTitle('Negrita');

		expect(negrita.getAttribute('aria-pressed')).toBe('false');

		negrita.click();
		await tick();

		expect(screen.getByTitle('Negrita').getAttribute('aria-pressed')).toBe('true');
	});

	it('no envía el formulario del Admin al pulsar un botón', () => {
		render(EditorToolbar, { props: { editor: crearEditor() } });

		for (const boton of botones()) {
			expect(boton.getAttribute('type')).toBe('button');
		}
	});

	it('deja deshacer y rehacer deshabilitados hasta que hay historial', () => {
		render(EditorToolbar, { props: { editor: crearEditor() } });

		const deshacer = screen.getByTitle('Deshacer') as HTMLButtonElement;
		const rehacer = screen.getByTitle('Rehacer') as HTMLButtonElement;

		expect(deshacer.disabled).toBe(true);
		expect(rehacer.disabled).toBe(true);
	});

	it('aplica el comando del item al pulsarlo', async () => {
		const editor = crearEditor();
		render(EditorToolbar, { props: { editor } });

		alInteriorDelPrimero(editor);
		screen.getByTitle('Subtítulo').click();
		await tick();

		// El subtítulo es el nodo `h2`, no `heading` con `attrs.level`.
		expect(editor.getJSON().content?.[0]?.type).toBe('h2');
	});

	it('deja de suscribirse a las transacciones al destruirse', async () => {
		const editor = crearEditor();
		const { unmount } = render(EditorToolbar, { props: { editor } });

		unmount();
		editor.commands.selectAll();
		editor.commands.toggleBold();
		await tick();

		expect(editor.isActive('bold')).toBe(true);
	});
});
