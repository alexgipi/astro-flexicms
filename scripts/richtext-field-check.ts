/**
 * Checks del Admin del field `richText`: que el documento que escribe el editor llegue
 * al draft y de ahí al body, y que la normalización "vacío → null" se aplique antes.
 *
 * Los componentes se compilan con `svelte/compiler` (no se montan: el editor necesita
 * un DOM de verdad y aquí no lo hay) y sobre su **fuente** se comprueba el contrato
 * `onupdate` → `oninput` → `emit`, que es justo lo que se rompió al no pasar props al
 * editor. La parte ejecutable —el round-trip del documento por el draft y la política
 * de vacío— sí se prueba de verdad, importando los módulos puros.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';
import { isEmptyDoc, isRichTextDoc, type RichTextDoc } from '@flexicms/richtext/server';
import { formatDraftValue, serializeDraftValue } from '../src/lib/admin/field-form';
import type { FormFieldMeta } from '../src/lib/admin/form-meta';
import type { CollectionField } from '../src/lib/flexi';

const adminDir = resolve('src/components/admin');
const fieldPath = resolve(adminDir, 'RichText/field/RichTextField.svelte');
const editorPath = resolve(adminDir, 'RichText/editor/RichTextEditor.svelte');
const rendererPath = resolve(adminDir, 'FieldRenderer.svelte');

const IGNORED_WARNINGS = ['a11y_no_noninteractive_element_interactions'];

async function compileComponent(path: string, name: string) {
	const source = await readFile(path, 'utf8');
	// El Admin se renderiza en SSR, así que compila para cliente **y** para servidor.
	for (const generate of ['client', 'server'] as const) {
		const { js, warnings } = compile(source, { filename: path, name, generate });
		assert.deepEqual(
			warnings.filter((warning) => !IGNORED_WARNINGS.includes(warning.code)),
			[],
			`${name} debe compilar sin warnings (${generate})`,
		);
		assert.ok(js.code.length > 0, `${name} debe generar código (${generate})`);
	}
	return source;
}

const field = await compileComponent(fieldPath, 'RichTextField');
const editor = await compileComponent(editorPath, 'RichTextEditor');
const renderer = await readFile(rendererPath, 'utf8');
console.log('[component] RichTextField y RichTextEditor compilan sin warnings (cliente y SSR)');

// El editor emite el documento y recibe el valor inicial.
assert.match(editor, /onUpdate:\s*\(\{\s*editor\s*\}\)\s*=>\s*onupdate\?\.\(editor\.getJSON\(\)/);
assert.match(editor, /content:\s*toContent\(value\)/);
assert.match(editor, /editable,/);
// El contenido hardcodeado de la demo habría pisado el documento guardado.
assert.doesNotMatch(editor, /svelte-counter-component<\/svelte-counter-component>/);

// El `element` del BubbleMenu es obligatorio y tiene que existir cuando se crea el
// editor: si el div queda dentro del `{#if}` del editor, llega `undefined`.
assert.match(editor, /BubbleMenu\.configure\(\{[^}]*element:\s*bubbleMenu[^}]*\}\)/);
const bloqueEditor = editor.match(/\{#if editor(?:State\.editor)?\}[\s\S]*?\{\/if\}/)?.[0];
assert.ok(bloqueEditor, 'El editor debe seguir montándose tras crearse');
assert.doesNotMatch(
	bloqueEditor,
	/bind:this=\{bubbleMenu\}/,
	'El div del BubbleMenu no puede vivir dentro del {#if} del editor: en onMount todavía no existe',
);
assert.match(editor, /\{\/if\}[\s\S]*?<div bind:this=\{bubbleMenu\}/);
console.log('[wiring] RichTextEditor emite getJSON() en onUpdate y monta el BubbleMenu con elemento real');

// El menú flotante solo se abre sobre una selección de texto: el `DragHandle`
// despacha un `NodeRangeSelection` al arrastrar, que no está vacía y lo abriría
// sobre el bloque que se mueve.
assert.match(editor, /shouldShow,?/);
assert.match(editor, /editor\.view\.dragging/);
assert.match(editor, /!isTextSelection\(state\.selection\)/);
// Y el div arranca oculto y posicionado: el plugin nunca lo oculta al montar.
const bubbleCss = editor.match(/\.bubble-menu\s*\{[^}]*\}/)?.[0];
assert.ok(bubbleCss, 'El div del BubbleMenu necesita su estado inicial');
assert.match(bubbleCss, /position:\s*absolute/);
assert.match(bubbleCss, /visibility:\s*hidden/);
console.log('[bubble-menu] solo con selección de texto y con estado inicial oculto/posicionado');

// El campo es el puente: normaliza a null lo vacío y llama a oninput.
assert.match(field, /oninput\?\.\(isEmptyDoc\(next\)\s*\?\s*null\s*:\s*next\)/);
assert.match(field, /<RichTextEditor[\s\S]*?value=\{doc\}/);
assert.match(field, /editable=\{!disabled\}/);
assert.match(field, /onupdate=\{handleUpdate\}/);
// `docToPlainText` degrada a texto: un doc con imagen o nodo de bloque salía "vacío".
assert.doesNotMatch(field, /docToPlainText\(/);

// Y el renderer lo engancha al draft.
assert.match(renderer, /field\.type === 'richText'[\s\S]*?<RichTextField[\s\S]*?oninput=\{\(v\) => emit\(v\)\}/);
console.log('[wiring] RichTextField normaliza y emite; FieldRenderer lo pasa a emit');

// ── Parte ejecutable: el documento llega intacto al body ──────────────────────────

const FIELD: CollectionField = { name: 'rich_body', type: 'richText' } as CollectionField;
const META: FormFieldMeta = { name: 'rich_body', type: 'richText' } as FormFieldMeta;
const FMT = { stringify: (v: unknown) => String(v), resolveDefault: () => '' };

const DOC: RichTextDoc = {
	type: 'doc',
	content: [
		{ type: 'h1', content: [{ type: 'text', text: 'Titulo' }] },
		{
			type: 'paragraph',
			content: [{ type: 'text', text: 'hola', marks: [{ type: 'bold' }] }],
		},
	],
};

// DB → draft → body: el documento no se tocastrea ni se stringifya por el camino.
assert.deepEqual(formatDraftValue(META, DOC, 'edit', FMT), DOC);
assert.deepEqual(serializeDraftValue(META, DOC), DOC);
assert.deepEqual(serializeDraftValue(FIELD, DOC), DOC);
assert.equal(JSON.stringify(serializeDraftValue(META, DOC)), JSON.stringify(DOC));

// Y el body es serializable, que es lo que necesita el `JSON.stringify` de DocForm.
assert.doesNotThrow(() => JSON.parse(JSON.stringify(serializeDraftValue(META, DOC))));
console.log('[round-trip] el documento llega intacto de la BD al body del PATCH');

// ── Normalización: vacío es null, ausente es null ────────────────────────────────

const emitPolicy = (raw: unknown): unknown => {
	const next = isRichTextDoc(raw) ? raw : null;
	return isEmptyDoc(next) ? null : next;
};

assert.equal(emitPolicy(null), null);
// Esto es lo que devuelve `getJSON()` con el editor recién montado.
assert.equal(emitPolicy({ type: 'doc', content: [{ type: 'paragraph' }] }), null);
assert.equal(emitPolicy({ type: 'doc', content: [] }), null);
assert.equal(emitPolicy({ type: 'doc' }), null);
// Un nodo sin texto sigue siendo contenido: no se descarta.
assert.deepEqual(emitPolicy({ type: 'doc', content: [{ type: 'SvelteCounterComponent' }] }), {
	type: 'doc',
	content: [{ type: 'SvelteCounterComponent' }],
});
assert.deepEqual(emitPolicy(DOC), DOC);
assert.equal(serializeDraftValue(META, emitPolicy({ type: 'doc', content: [{ type: 'paragraph' }] })), null);
console.log('[policy] un documento sin contenido se emite como null, no como doc vacío');

console.log('RichText field checks passed');
