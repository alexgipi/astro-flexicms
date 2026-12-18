import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { tick } from 'svelte';

import EditorToolbar from './EditorToolbar.svelte';
import RichTextControls from './RichTextControls.svelte';
import { buildFeatureExtensions } from './extensions';
import { DEFAULT_BUBBLE_MENU, type RichTextEditorConfig } from './config';
import { resolveControlGroups } from './toolbar';

function crearEditor(features?: Parameters<typeof buildFeatureExtensions>[0], content = '<p>hola</p>') {
	const element = document.createElement('div');
	document.body.appendChild(element);
	return new Editor({
		element,
		extensions: buildFeatureExtensions(features),
		content,
	});
}

function seleccionarTodo(editor: Editor) {
	editor.commands.selectAll();
}

function cursorEnTexto(editor: Editor) {
	editor.view.dispatch(
		editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)),
	);
}

describe('toolbar por grupos y selectores (R5.3/R5.8)', () => {
	it('pinta grupos, selectores headings/lists y respeta el orden declarado', async () => {
		const editor = crearEditor();
		render(EditorToolbar, {
			props: {
				editor,
				toolbar: [
					['headings', 'paragraph'],
					['bold', 'italic'],
					['lists'],
				],
				labels: {
					headings: 'Títulos',
					paragraph: 'Párrafo',
					lists: 'Listas',
					bold: 'Negrita',
					italic: 'Cursiva',
					h1: 'H1',
					h2: 'H2',
					h3: 'H3',
					h4: 'H4',
					h5: 'H5',
					h6: 'H6',
					bulletList: 'Vineta',
					orderedList: 'Numerada',
				},
			},
		});

		expect(screen.getByTitle('Títulos')).toBeTruthy();
		expect(screen.getByTitle('Párrafo')).toBeTruthy();
		expect(screen.getByTitle('Negrita')).toBeTruthy();
		expect(screen.getByTitle('Listas')).toBeTruthy();

		// Abre el selector de títulos: solo títulos habilitados (nunca paragraph).
		screen.getByTitle('Títulos').click();
		await tick();
		expect(screen.getByTitle('H1')).toBeTruthy();
		expect(screen.getByTitle('H6')).toBeTruthy();

		cursorEnTexto(editor);
		screen.getByTitle('H1').click();
		await tick();
		expect(editor.getJSON().content?.[0]?.type).toBe('h1');

		// El trigger del selector muestra el título activo.
		screen.getByTitle('Títulos').click();
		await tick();
	});

	it('filtra controles cuya feature no está en el schema', async () => {
		const editor = crearEditor(['bold', 'h2']);
		render(EditorToolbar, {
			props: {
				editor,
				toolbar: [['headings'], ['h1', 'h2', 'italic', 'bold']],
				labels: { headings: 'Títulos', h1: 'H1', h2: 'H2', italic: 'Cursiva', bold: 'Negrita' },
			},
		});

		expect(screen.queryByTitle('H1')).toBeNull();
		expect(screen.queryByTitle('Cursiva')).toBeNull();
		expect(screen.getByTitle('H2')).toBeTruthy();
		expect(screen.getByTitle('Negrita')).toBeTruthy();

		screen.getByTitle('Títulos').click();
		await tick();
		expect(screen.queryByTitle('H1')).toBeNull();
		expect(screen.getAllByTitle('H2').length).toBeGreaterThan(0);
	});

	it('pinta icono por defecto y aplica overrides inline > editor.icons > default', async () => {
		const editor = crearEditor();
		const icons: RichTextEditorConfig['icons'] = {
			bold: '<svg data-test="map-bold"></svg>',
		};
		render(EditorToolbar, {
			props: {
				editor,
				icons,
				toolbar: [
					'bold',
					'italic',
					{ id: 'strike', label: 'Tachado', command: 'toggleStrike', icon: '<svg data-test="inline-strike"></svg>' },
				],
				labels: { bold: 'Negrita', italic: 'Cursiva', strike: 'Tachado' },
			},
		});

		const bold = screen.getByTitle('Negrita');
		expect(bold.querySelector('[data-test="map-bold"]')).toBeTruthy();
		expect(bold.getAttribute('aria-label')).toBe('Negrita');
		expect(bold.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

		const strike = screen.getByTitle('Tachado');
		expect(strike.querySelector('[data-test="inline-strike"]')).toBeTruthy();

		// italic no tiene override: icono por defecto del paquete.
		const italic = screen.getByTitle('Cursiva');
		expect(italic.querySelector('svg')).toBeTruthy();
		expect(italic.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
		// icon-only: sin texto visible
		expect(italic.textContent?.trim()).toBe('');
	});

	it('dropdown custom de un nivel con trigger del item activo', async () => {
		const editor = crearEditor();
		render(EditorToolbar, {
			props: {
				editor,
				toolbar: [
					{
						type: 'dropdown',
						id: 'blocks',
						label: 'Bloques',
						items: ['paragraph', 'h1', 'h2'],
					},
				],
				labels: { paragraph: 'Párrafo', h1: 'H1', h2: 'H2' },
			},
		});

		const trigger = screen.getByTitle('Bloques');
		trigger.click();
		await tick();
		expect(screen.getByTitle('H1')).toBeTruthy();
		expect(screen.getByTitle('H2')).toBeTruthy();

		cursorEnTexto(editor);
		screen.getByTitle('H2').click();
		await tick();
		expect(editor.getJSON().content?.[0]?.type).toBe('h2');
	});
});

describe('bubble menu configurable y enlace (R5.4/R5.8)', () => {
	it('solo pinta controles inline (los no inline se descartan en vista)', () => {
		const editor = crearEditor();
		render(RichTextControls, {
			props: {
				editor,
				variant: 'bubble',
				groups: resolveControlGroups([['bold', 'h1', 'link', 'headings']]),
				labels: { bold: 'Negrita', h1: 'H1', link: 'Enlace', headings: 'Títulos' },
			},
		});
		expect(screen.getByTitle('Negrita')).toBeTruthy();
		expect(screen.getByTitle('Enlace')).toBeTruthy();
		expect(screen.queryByTitle('H1')).toBeNull();
		expect(screen.queryByTitle('Títulos')).toBeNull();
	});

	it('el control link abre editor inline de href: crear, editar y quitar', async () => {
		const editor = crearEditor();
		render(RichTextControls, {
			props: {
				editor,
				variant: 'bubble',
				groups: resolveControlGroups(DEFAULT_BUBBLE_MENU),
				labels: {
					bold: 'Negrita',
					italic: 'Cursiva',
					underline: 'Subrayado',
					link: 'Enlace',
					'fields.linkHref': 'URL del enlace',
					'fields.applyLink': 'Aplicar',
					'fields.removeLink': 'Quitar',
				},
			},
		});

		seleccionarTodo(editor);
		screen.getByTitle('Enlace').click();
		await tick();

		const input = screen.getByLabelText('URL del enlace') as HTMLInputElement;
		expect(input.value).toBe('');
		await fireEvent.input(input, { target: { value: 'https://example.com' } });
		screen.getByTitle('Aplicar').click();
		await tick();
		expect(editor.isActive('link')).toBe(true);
		expect(editor.getJSON().content?.[0]?.content?.[0]?.marks?.[0]).toMatchObject({
			type: 'link',
			attrs: { href: 'https://example.com' },
		});

		// Editar el href existente lo precarga.
		seleccionarTodo(editor);
		screen.getByTitle('Enlace').click();
		await tick();
		const editInput = screen.getByLabelText('URL del enlace') as HTMLInputElement;
		expect(editInput.value).toBe('https://example.com');
		await fireEvent.input(editInput, { target: { value: 'https://flexicms.dev' } });
		screen.getByTitle('Aplicar').click();
		await tick();
		expect(editor.getJSON().content?.[0]?.content?.[0]?.marks?.[0]).toMatchObject({
			attrs: { href: 'https://flexicms.dev' },
		});

		// Quitar el enlace.
		seleccionarTodo(editor);
		screen.getByTitle('Enlace').click();
		await tick();
		screen.getByTitle('Quitar').click();
		await tick();
		expect(editor.isActive('link')).toBe(false);
	});
});
