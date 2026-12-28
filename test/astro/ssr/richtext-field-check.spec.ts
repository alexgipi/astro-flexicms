import { it } from 'vitest';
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
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';
import { isEmptyDoc, isRichTextDoc, RICH_TEXT_NODES, type RichTextDoc } from '@flexicms/richtext/server';
import { formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import type { CollectionField } from '@flexicms/core/flexi';

it('RichText: compilación, wiring del editor y bubble menu', async () => {

const adminDir = resolve('../packages/astro/src/components/admin');
const fieldPath = resolve(adminDir, 'RichText/field/RichTextField.svelte');
const editorPath = resolve(adminDir, 'RichText/editor/RichTextEditor.svelte');
const editorRuntimePath = resolve(adminDir, 'RichText/editor/RichTextEditorRuntime.svelte');
const floatingPath = resolve(adminDir, 'RichText/editor/RichTextFloating.svelte');
const diffPath = resolve(adminDir, 'RichText/editor/richtext-ai-diff.ts');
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
const editorWrapper = await compileComponent(editorPath, 'RichTextEditor');
const editor = await compileComponent(editorRuntimePath, 'RichTextEditorRuntime');
const floating = await compileComponent(floatingPath, 'RichTextFloating');
const aiDiff = await readFile(diffPath, 'utf8');
const renderer = await readFile(rendererPath, 'utf8');

// ── R6: bloques embebidos ──────────────────────────────────────────────────────
const nodeViewPath = resolve(adminDir, 'RichText/editor/components/BlockNodeView.svelte');
const extensionPath = resolve(adminDir, 'RichText/editor/extensions/Block.ts');
const nodeView = await compileComponent(nodeViewPath, 'BlockNodeView');
const extension = await readFile(extensionPath, 'utf8');

// ── Imports relativos existen de verdad ────────────────────────────────────────
// El `compile()` de arriba no resuelve imports (solo parsea), y un path relativo
// mal contado explota en el dev server de Vite, no en el test. Se comprueba aquí
// para cada componente: cada import relativo debe apuntar a un archivo real.
for (const [source, dir] of [
	[field, resolve(adminDir, 'RichText/field')],
	[editorWrapper, resolve(adminDir, 'RichText/editor')],
	[editor, resolve(adminDir, 'RichText/editor')],
	[floating, resolve(adminDir, 'RichText/editor')],
	[nodeView, resolve(adminDir, 'RichText/editor/components')],
	[extension, resolve(adminDir, 'RichText/editor/extensions')],
] as const) {
	const specifiers = [...source.matchAll(/from\s+'(\.[^']+)'/g)];
	for (const [, spec] of specifiers) {
		const candidates = [
			resolve(dir, spec),
			resolve(dir, `${spec}.ts`),
			resolve(dir, `${spec}.js`),
		];
		assert.ok(
			candidates.some((p) => existsSync(p)),
			`El import relativo '${spec}' no existe (en ${dir})`,
		);
	}
}

// La extensión registra el nodo `flexiBlock`: atom (sin content), arrastrable y
// con NodeView de Svelte. Solo existe si el campo declara bloques. El nombre no
// puede ser `block` (el grupo del doc de Tiptap): un tipo llamado igual que un
// grupo reescribe `content: 'block+'` y rompe el schema — ver regression abajo.
assert.match(extension, /name:\s*'flexiBlock'/);
assert.doesNotMatch(extension, /name:\s*'block',/);
assert.match(extension, /atom:\s*true/);
assert.match(extension, /draggable:\s*true/);
assert.match(extension, /SvelteNodeViewRenderer\(BlockNodeView,\s*adminContext \? \{ context: adminContext \} : undefined\)/);
assert.match(extension, /addOptions\(\)\s*\{\s*return\s*\{\s*blocks,\s*mode,\s*path,\s*initBlocksCollapsed,\s*getErrors,\s*getSubmittedErrors\s*\}/);

// El NodeView reutiliza el editor de bloques del Admin (R6.1): los campos del
// bloque se montan con el mismo FieldRenderer que usa BlockEditor, y escribir
// va por `updateAttributes` — el camino `getJSON()` de siempre, no un draft.
assert.match(nodeView, /<FieldRenderer/);
assert.match(nodeView, /updateAttributes\(\{\s*\[fieldName\]:\s*value\s*\}\)/);
assert.match(nodeView, /deleteNode\(\)/);
// En richText el bloque no es una fila de un campo `blocks`: no lleva handle de
// arrastre propio (lo arrastra el DragHandle del editor) ni número ordinal.
assert.doesNotMatch(nodeView, /data-drag-handle/);
assert.doesNotMatch(nodeView, /dragHandleAttrs/);
// El índice del bloque es el número de nodo dentro del `content` del documento
// (todos los nodos, 0-based) y es la base de su path de campos/errores
// (`<campo>.block.<indicesNodo>.<campoBloque>`), igual que en el toast.
assert.match(nodeView, /let nodePath = \$state<number\[\]>\(untrack\(\(\) => computeBlockNodePath\(\)\)\)/);
assert.match(nodeView, /if \(childPos === targetPos && child\.type\.name === 'flexiBlock'\)/);
assert.match(nodeView, /const nodePathKey = \$derived\(nodePath\.join\('\.'\)\)/);
assert.match(nodeView, /block\.\$\{nodePathKey\}/);
assert.match(nodeView, /countErrorsUnderPrefix\(allErrors, blockPath\)/);
assert.doesNotMatch(nodeView, /let errors = \$state/);
assert.doesNotMatch(nodeView, /validateFieldMeta/);
// Plegado por nodo (paridad con `BlockEditor`): toggle en el header y body
// condicional. Es estado de vista — no va en attrs ni dispara el PATCH. El
// estado vive en una WeakMap por Node de ProseMirror en un módulo aparte: al
// mover un bloque, ProseMirror recrea el NodeView, y en Svelte 5 el `<script>`
// del componente se ejecuta por instancia (un WeakMap allí no se comparte).
assert.match(nodeView, /import \{[\s\S]*?isBlockCollapsed[\s\S]*?\} from '\.\/block-collapsed'/);
assert.doesNotMatch(nodeView, /new WeakMap/);
assert.match(nodeView, /consumeInsertedBlockState\(\)/);
assert.match(nodeView, /isBlockCollapsed\(node, defaultCollapsed\)/);
assert.match(nodeView, /defaultCollapsed = \$derived\(block\?\.initCollapsed \?\? initBlocksCollapsed\)/);
// El `$effect` mantiene el mapa compartido sincronizado con el nodo actual; si el
// nodo prop cambia (editar un campo o el blockName crea un Node nuevo) conserva el
// plegado y re-registra la clave nueva.
const collapsedState = await readFile(resolve(adminDir, 'RichText/editor/components/block-collapsed.ts'), 'utf8');
assert.match(collapsedState, /const collapsedNodes = new WeakMap<object, boolean>\(\)/);
assert.match(collapsedState, /export function isBlockCollapsed\(node: object, defaultCollapsed = false\): boolean/);
assert.match(collapsedState, /export function setBlockCollapsed\(node: object, collapsed: boolean\): void/);
assert.match(collapsedState, /export function withInsertedBlockState/);
assert.match(nodeView, /if \(node !== currentNode\) \{[\s\S]*?clearBlockCollapsed\(previous\);/);
assert.match(nodeView, /setBlockCollapsed\(node, collapsed\)/);
// Paridad visual con `BlockEditor`: reutiliza la misma fila plegable, header y
// menú de acciones (mismos estilos que el campo `blocks`).
assert.match(nodeView, /import CollapsibleRow from '\.\.\/\.\.\/\.\.\/CollapsibleRow\.svelte'/);
assert.match(nodeView, /import BlockRowHeader from '\.\.\/\.\.\/\.\.\/BlockRowHeader\.svelte'/);
assert.match(nodeView, /import RowActionsMenu from '\.\.\/\.\.\/\.\.\/RowActionsMenu\.svelte'/);
assert.match(nodeView, /<CollapsibleRow/);
assert.match(nodeView, /hasError=\{errorCount > 0\}/);
assert.match(nodeView, /sortable=\{false\}/);
// El header no muestra número a la izquierda; el número de nodo va a la
// derecha del todo (antes del menú de acciones/more) y solo si el error viene
// de submit/servidor (toast).
assert.match(nodeView, /index=\{nodePath\[0\] \?\? 0\}/);
assert.match(nodeView, /showNumber=\{false\}/);
assert.doesNotMatch(nodeView, /numberLabel=\{nodeNumberLabel\}|errorIndexLabel=\{errorIndexLabel\}/);
assert.match(nodeView, /\{#snippet actions\(\)\}[\s\S]*?\{#if errorIndexLabel\}[\s\S]*?<RowActionsMenu/);
assert.match(nodeView, /errorCount > 0 && countErrorsUnderPrefix\(submittedErrors, blockPath\) > 0/);
assert.match(nodeView, /toggleLabel=\{collapsed \? t\('fields\.expand'\) : t\('fields\.collapse'\)\}/);
assert.match(nodeView, /onToggle=\{\(\) => \(collapsed = !collapsed\)\}/);
assert.match(nodeView, /\{#snippet children\(\)\}[\s\S]*?<FieldRenderer/);
assert.doesNotMatch(nodeView, /updateAttributes\(\{\s*collapsed/);
// La extensión llega al NodeView por `options`, no por context: dentro de un
// NodeView no hay context del DocForm.
assert.match(nodeView, /extension\.options/);
// El path de los campos del bloque se deriva del path real del campo richText
// (no de un `richText` hardcodeado), para que relationship/upload resuelvan el
// field aunque el campo se llame distinto o esté anidado.
assert.match(nodeView, /\(extension\.options as \{ path\?: string \}\)\.path/);
assert.match(nodeView, /path=\{`\$\{blockPath\}\.\$\{nested\.name \?\? ''\}`\}/);
assert.doesNotMatch(nodeView, /path=\{`richText\.block\./);
// Errores compartidos del DocForm: la extensión recibe un getter reactivo y el
// NodeView lee `allErrors` (selección de bloque, pill y campos) del mapa global.
assert.match(nodeView, /\(extension\.options as \{ getErrors\?: \(\) => Record<string, string> \}\)\.getErrors/);
assert.match(nodeView, /const allErrors = \$derived\(getErrors\?\.\(\) \?\? \{\}\);/);
assert.match(nodeView, /\(extension\.options as \{ getSubmittedErrors\?: \(\) => Record<string, string> \}\)\.getSubmittedErrors/);
assert.match(nodeView, /errors=\{allErrors\}/);

// El editor registra la extensión solo con bloques declarados e inserta con el
// shape de una fila de blocks (blockType + blockName? + campos). El nodo del
// editor es `flexiBlock`: llamarlo `block` colisiona con el grupo homónimo del
// doc de Tiptap y rompe el schema (regression de `embedded-node.test.ts`).
assert.match(editor, /const getBlockErrors = \(\) => errors;/);
assert.match(editor, /const getBlockSubmittedErrors = \(\) => submittedErrors;/);
assert.match(editor, /createBlockExtension\(\s*blocks,\s*mode,\s*adminContext,\s*path,\s*initBlocksCollapsed,\s*getBlockErrors,\s*getBlockSubmittedErrors,?\s*\)/);
assert.match(editor, /const adminContext = getAllContexts\(\)/);
assert.match(editor, /withInsertedBlockState\(insertBlocksCollapsed,/);
assert.match(editor, /insertContent\(\{\s*type:\s*'flexiBlock',\s*attrs:\s*blankBlock\(block\)\s*\}\)/);
// Los documentos guardados con el nombre original se renombran al montar.
assert.match(editor, /normalizeLegacyBlocks/);
assert.match(editor, /next\.type === 'block'/);

// El chunk de Tiptap/ProseMirror se carga en cliente al acercarse al viewport
// (no entra en el bundle inicial de FieldRenderer).
assert.match(editorWrapper, /import\('\.\/RichTextEditorRuntime\.svelte'\)/);
assert.match(editorWrapper, /new IntersectionObserver/);
assert.match(editorWrapper, /<Runtime \{\.\.\.props\} \/>/);

// El campo reenvía los bloques, el mode y el path desde el renderer.
assert.match(field, /<RichTextEditor[\s\S]*?\{blocks\}/);
assert.match(field, /<RichTextEditor[\s\S]*?\{initBlocksCollapsed\}/);
assert.match(field, /<RichTextEditor[\s\S]*?\{insertBlocksCollapsed\}/);
assert.match(field, /<RichTextEditor[\s\S]*?\{mode\}/);
assert.match(field, /<RichTextEditor[\s\S]*?\{path\}/);
assert.match(field, /<RichTextEditor[\s\S]*?\{errors\}/);
assert.match(field, /<RichTextEditor[\s\S]*?\{submittedErrors\}/);
assert.match(renderer, /flexicms:submittedErrors/);
assert.match(renderer, /<RichTextField[\s\S]*?\{path\}[\s\S]*?\{errors\}[\s\S]*?\{submittedErrors\}[\s\S]*?blocks=\{field\.blocks \?\? \[\]\}/);
// Los bloques del richText NO se validan todos en vivo al cambiar el documento:
// los errores se calculan con `collectErrors` al publicar/guardar; el campo que
// se está editando dentro de un bloque sí valida en vivo con su FieldRenderer
// (solo en ese bloque).
assert.doesNotMatch(renderer, /collectRichTextBlockErrors|validateRichText|validateOnInput/);
assert.doesNotMatch(nodeView, /validateOnInput/);
assert.match(nodeView, /errors=\{allErrors\}/);
assert.match(renderer, /initBlocksCollapsed=\{field\.initBlocksCollapsed === true\}/);
assert.match(renderer, /insertBlocksCollapsed=\{field\.insertBlocksCollapsed === true\}/);

// El vocabulario persistido lleva `flexiBlock` (y no `block`): el nombre del
// nodo es contrato (R2.3/R2.4) y no puede coincidir con el grupo del doc.
const VOCABULARIO = RICH_TEXT_NODES as readonly string[];
assert.ok(VOCABULARIO.includes('flexiBlock'), 'el vocabulario declara flexiBlock');
assert.ok(!VOCABULARIO.includes('block'), 'el vocabulario ya no declara block (colisión con el grupo)');

// ── Ejecutable: la meta serializa los bloques del richText como la del blocks ──
const { toNestedFieldMeta } = await import('@flexicms/core/admin/form-meta');
const { registerGlobalBlocks } = await import('@flexicms/core/flexi/blocks-registry');

const RICH_FIELD = {
	name: 'rich_body',
	type: 'richText',
	blocks: [
		{
			slug: 'quote',
			labels: { singular: 'Cita' },
			fields: [
				{ name: 'quoteText', type: 'text', required: true },
				{ name: 'author', type: 'text' },
			],
		},
	],
} as never;

const meta = await toNestedFieldMeta(RICH_FIELD);
assert.ok(Array.isArray(meta.blocks), 'la meta lleva los bloques declarados');
assert.equal(meta.blocks?.length, 1);
assert.equal(meta.blocks?.[0]?.slug, 'quote');
assert.equal(meta.blocks?.[0]?.label, 'Cita');
assert.equal((meta.blocks?.[0]?.fields as Array<{ name: string }>)?.[1]?.name, 'author');

// Sin bloques declarados, la meta no lleva la lista vacía.
const metaSin = await toNestedFieldMeta({ name: 'rich_body', type: 'richText' } as never);
assert.equal((metaSin as { blocks?: unknown }).blocks, undefined, 'sin bloques declarados no viaja `blocks`');

// La config del editor viaja por FormFieldMeta.editor (R5.7–R5.10).
const richEditorConfig = {
	features: ['h1', 'bold', 'link', 'bulletList'],
	toolbar: [['headings', 'bold'], ['lists']],
	bubbleMenu: [['bold', 'link']],
	icons: { bold: '<svg data-test="bold"></svg>' },
	insertMenu: false,
};
const metaEditor = await toNestedFieldMeta({
	name: 'rich_body',
	type: 'richText',
	editor: richEditorConfig,
} as never);
assert.deepEqual(metaEditor.editor, richEditorConfig);
const metaEditorSin = await toNestedFieldMeta({ name: 'rich_body', type: 'richText' } as never);
assert.equal(metaEditorSin.editor, undefined);

// Y con blockReferences, la meta los resuelve desde el registro global.
registerGlobalBlocks([
	{ slug: 'cta', fields: [{ name: 'label', type: 'text' }] },
] as never);
try {
	const metaRefs = await toNestedFieldMeta(
		{ name: 'rich_body', type: 'richText', blocks: [], blockReferences: ['cta'] } as never,
	);
	assert.equal(metaRefs.blocks?.[0]?.slug, 'cta', 'blockReferences se serializa como blocks resueltos');
	assert.deepEqual(metaRefs.blockReferences, ['cta']);
} finally {
	registerGlobalBlocks([]);
}

// R5.7–R5.10: el campo reenvía `editor` (features, toolbar, bubbleMenu, icons,
// insertMenu) al editor; `editor.features` compone el schema con
// buildFeatureExtensions y la UI usa los controles/iconos/menú de inserción.
assert.match(field, /toolbar=\{editor\?\.toolbar\}/);
assert.match(field, /features=\{editor\?\.features\}/);
assert.match(field, /bubbleMenu=\{editor\?\.bubbleMenu\}/);
assert.match(field, /icons=\{editor\?\.icons\}/);
assert.match(field, /insertMenu=\{editor\?\.insertMenu\}/);
assert.match(renderer, /<RichTextField[\s\S]*?editor=\{field\.editor\}/);
assert.match(editor, /buildFeatureExtensions\(features\)/);
assert.match(editor, /buildInsertMenuGroups\(/);
assert.match(editor, /filterInsertMenuGroups\(/);
assert.match(editor, /<RichTextControls/);
assert.match(editor, /<InsertMenu/);
assert.match(editor, /showAdd=\{insertMenuEnabled\}/);
assert.match(editor, /handleKeyDown/);
assert.match(editor, /resolveControlGroups\(/);
assert.match(editor, /variant="bubble"/);
assert.match(editor, /addIcon=\{icons\?\.addBlock\}/);
// El editor emite el documento y recibe el valor inicial.
assert.match(editor, /onUpdate:\s*\(\{\s*editor\s*\}\)\s*=>\s*\{[\s\S]*?onupdate\?\.\(editor\.getJSON\(\)\)/);
assert.match(editor, /content:\s*toContent\(value\)/);
assert.match(editor, /editable,/);
// rich-text-editing: sincronización externa, puente montado, propuestas y overlay.
assert.match(editor, /registerRichTextEditor\(controller\)/);
assert.match(editor, /notifyRichTextEditorChanged\(path, registrationLocale\)/);
assert.match(editor, /subscribeRichTextBridge/);
assert.match(editor, /acceptRichTextProposal/);
assert.match(editor, /discardRichTextProposal/);
assert.doesNotMatch(editor, /RichTextAiReviewBar/);
assert.match(editor, /setMeta\('addToHistory', true\)/);
assert.match(editor, /Decoration\.node/);
assert.match(editor, /Decoration\.widget/);
assert.match(editor, /rte-ai-diff-source-hidden/);
assert.match(editor, /replace_nodes/);
assert.match(editor, /collectTopLevelSelectionRefs/);
assert.match(editor, /createProposalDiffCard/);
assert.match(editor, /createLiveCard/);
assert.match(editor, /<RichTextFloating/);
assert.match(editor, /<EditorToolbar/);
assert.match(editor, /rte-ai-toolbar-actions/);
assert.match(editor, /onmousedown=\{preventMouseDown\}/);
assert.match(floating, /@floating-ui\/dom/);
assert.match(floating, /autoUpdate/);
assert.match(floating, /computePosition/);
assert.match(floating, /document\.addEventListener\('pointerdown'/);
assert.match(floating, /window\.addEventListener\('scroll'/);
assert.match(aiDiff, /createProposalDiffCard/);
assert.match(aiDiff, /rte-ai-diff-side--old/);
assert.match(aiDiff, /rte-ai-diff-side--new/);
assert.match(aiDiff, /DOMSerializer\.fromSchema/);
assert.match(aiDiff, /createLiveCard/);
assert.match(editor, /focusOnOpen/);
assert.match(renderer, /localized=\{field\.localized === true\}/);
assert.match(field, /locale=\{activeLocale\}/);
// El contenido hardcodeado de la demo habría pisado el documento guardado.
assert.doesNotMatch(editor, /svelte-counter-component<\/svelte-counter-component>/);

// El menú flotante va como componente del paquete y decide con `shouldShow`: solo
// selección de texto real. El `DragHandle` despacha un `NodeRangeSelection` al
// arrastrar, que no está vacía y lo abriría sobre el bloque que se mueve.
assert.match(editor, /<BubbleMenu[\s\S]*?shouldShow=\{shouldShow\}/);
assert.match(editor, /editor\.view\.dragging/);
assert.match(editor, /!isTextSelection\(state\.selection\)/);
// El div arranca oculto y posicionado: el plugin solo escribe la posición de
// forma asíncrona y nunca oculta el elemento al montar, así que sin esto se
// pinta como un item más del grid, en el centro del editor.
const bubble = await readFile(resolve('../packages/richtext/src/BubbleMenu.svelte'), 'utf8');
assert.match(bubble, /style="visibility: hidden;"/);
assert.match(bubble, /element\.style\.visibility = 'hidden';\s*\n\s*element\.style\.position = 'absolute';/);

// El campo es el puente: normaliza a null lo vacío y llama a oninput.
assert.match(field, /oninput\?\.\(isEmptyDoc\(next\)\s*\?\s*null\s*:\s*next\)/);
assert.match(field, /<RichTextEditor[\s\S]*?value=\{doc\}/);
assert.match(field, /editable=\{!disabled\}/);
assert.match(field, /onupdate=\{handleUpdate\}/);
// `docToPlainText` degrada a texto: un doc con imagen o nodo de bloque salía "vacío".
assert.doesNotMatch(field, /docToPlainText\(/);

// Y el renderer lo engancha al draft.
assert.match(renderer, /field\.type === ['"]richText['"][\s\S]*?<RichTextField[\s\S]*?oninput=\{\(v\) => emit\(v\)\}/);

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

// ── Bloques embebidos: relationship/upload populados → IDs en draft y body ──
const MEDIA_REF = { id: 'media-1', alt: 'Uno', filename: 'uno.png' };
const RICH_BLOCKS_FIELD = {
	name: 'rich_body',
	type: 'richText',
	blocks: [
		{
			slug: 'imageBlock',
			fields: [
				{ name: 'media_file_relationship', type: 'relationship', relationTo: 'media' },
				{ name: 'media_file_upload', type: 'upload', relationTo: 'media' },
				{ name: 'caption', type: 'text' },
			],
		},
	],
} as never;
const POPULATED_RICH_DOC = {
	type: 'doc',
	content: [
		{
			type: 'flexiBlock',
			attrs: {
				id: 'blk-1',
				blockType: 'imageBlock',
				media_file_relationship: MEDIA_REF,
				media_file_upload: MEDIA_REF,
				caption: 'Imagen',
			},
		},
		{
			type: 'blockquote',
			content: [
				{
					type: 'flexiBlock',
					attrs: {
						id: 'blk-2',
						blockType: 'imageBlock',
						media_file_relationship: MEDIA_REF,
						media_file_upload: MEDIA_REF,
						caption: 'Anidada',
					},
				},
			],
		},
	],
};
const DRAFT_RICH_DOC = {
	type: 'doc',
	content: [
		{
			type: 'flexiBlock',
			attrs: {
				id: 'blk-1',
				blockType: 'imageBlock',
				media_file_relationship: 'media-1',
				media_file_upload: 'media-1',
				caption: 'Imagen',
			},
		},
		{
			type: 'blockquote',
			content: [
				{
					type: 'flexiBlock',
					attrs: {
						id: 'blk-2',
						blockType: 'imageBlock',
						media_file_relationship: 'media-1',
						media_file_upload: 'media-1',
						caption: 'Anidada',
					},
				},
			],
		},
	],
};
assert.deepEqual(formatDraftValue(RICH_BLOCKS_FIELD, POPULATED_RICH_DOC, 'edit', FMT, false), DRAFT_RICH_DOC);
assert.deepEqual(serializeDraftValue(RICH_BLOCKS_FIELD, DRAFT_RICH_DOC), DRAFT_RICH_DOC);
assert.deepEqual(serializeDraftValue(RICH_BLOCKS_FIELD, POPULATED_RICH_DOC), DRAFT_RICH_DOC);

// Un bloque legacy sin id recibe uno estable en draft y se conserva al serializar.
const NO_ID_RICH_DOC = {
	type: 'doc',
	content: [{ type: 'flexiBlock', attrs: { blockType: 'imageBlock', caption: 'Sin id' } }],
};
const noIdDraft = formatDraftValue(RICH_BLOCKS_FIELD, NO_ID_RICH_DOC, 'edit', FMT, false) as {
	content: Array<{ attrs: Record<string, unknown> }>;
};
const generatedId = noIdDraft.content[0].attrs.id;
assert.equal(typeof generatedId, 'string');
assert.ok(generatedId && String(generatedId).length > 0);
const noIdSerialized = serializeDraftValue(RICH_BLOCKS_FIELD, NO_ID_RICH_DOC) as {
	content: Array<{ attrs: Record<string, unknown> }>;
};
assert.equal(typeof noIdSerialized.content[0].attrs.id, 'string');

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
});
