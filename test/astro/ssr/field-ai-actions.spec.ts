import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'vitest';
import { compile } from 'svelte/compiler';
import { en } from '@flexicms/translations/languages/en';
import { es } from '@flexicms/translations/languages/es';
import { ca } from '@flexicms/translations/languages/ca';
import { fr } from '@flexicms/translations/languages/fr';

const adminDir = resolve('../packages/astro/src/components/admin');
const actionsPath = resolve(adminDir, 'FieldAI/FieldAiActions.svelte');
const wrapperPath = resolve(adminDir, 'FieldWrapper.svelte');
const rendererPath = resolve(adminDir, 'FieldRenderer.svelte');
const richFieldPath = resolve(adminDir, 'RichText/field/RichTextField.svelte');
const richRuntimePath = resolve(adminDir, 'RichText/editor/RichTextEditorRuntime.svelte');
const richEditorPath = resolve(adminDir, 'RichText/editor/RichTextEditor.svelte');
const richFloatingPath = resolve(adminDir, 'RichText/editor/RichTextFloating.svelte');
const richDiffPath = resolve(adminDir, 'RichText/editor/richtext-ai-diff.ts');
const dragHandlePath = resolve('../packages/richtext/src/DragHandle.svelte');

function compileBoth(path: string, name: string): string {
	const source = readFileSync(path, 'utf8');
	for (const generate of ['client', 'server'] as const) {
		const { js, warnings } = compile(source, { filename: path, generate, name });
		assert.deepEqual(
			warnings.filter(
				(warning) =>
					warning.code !== 'a11y_no_noninteractive_element_interactions' &&
					warning.code !== 'svelte_component_deprecated',
			),
			[],
			`${name} compila sin warnings (${generate})`,
		);
		assert.ok(js.code.length > 0);
	}
	return source;
}

describe('field-ai UI común: FieldAiActions y cabecera de campo', () => {
	it('compila en SSR/cliente y sus imports relativos existen', () => {
		const actions = compileBoth(actionsPath, 'FieldAiActions');
		const wrapper = compileBoth(wrapperPath, 'FieldWrapper');
		const renderer = compileBoth(rendererPath, 'FieldRenderer');
		const richField = compileBoth(richFieldPath, 'RichTextField');
		const richRuntime = compileBoth(richRuntimePath, 'RichTextEditorRuntime');
		const richEditor = compileBoth(richEditorPath, 'RichTextEditor');
		const richFloating = compileBoth(richFloatingPath, 'RichTextFloating');
		const dragHandle = compileBoth(dragHandlePath, 'DragHandle');
		void renderer;
		void richRuntime;
		void richEditor;
		void richFloating;
		for (const [source, dir] of [
			[actions, resolve(adminDir, 'FieldAI')],
			[wrapper, adminDir],
			[richField, resolve(adminDir, 'RichText/field')],
			[dragHandle, resolve('../packages/richtext/src')],
		] as const) {
			for (const [, spec] of source.matchAll(/from\s+'(\.[^']+)'/g)) {
				const candidates = [
					resolve(dir, spec),
					resolve(dir, `${spec}.ts`),
					resolve(dir, `${spec}.js`),
				];
				assert.ok(
					candidates.some((candidate) => existsSync(candidate)),
					`import relativo '${spec}' existe en ${dir}`,
				);
			}
		}
	});

	it('FieldWrapper pinta el icono al final de la línea del label salvo en richText', () => {
		const wrapper = readFileSync(wrapperPath, 'utf8');
		assert.ok(wrapper.includes('import FieldAiActions'));
		assert.ok(wrapper.includes('<div class="fw-label-row">'));
		assert.ok(
			(wrapper.match(/\{@render labelContent\(\)\}/g) ?? []).length === 2,
			'mantiene el snippet labelContent en ambas ramas',
		);
		assert.ok(wrapper.includes('field.type !== \'richText\''));
		assert.ok(wrapper.includes('<FieldAiActions'));
		assert.ok(wrapper.includes('field.ai?.actions?.length'));
		assert.ok(
			wrapper.indexOf('<FieldAiActions') >
				wrapper.indexOf('{@render labelContent()}'),
			'el icono va en la línea del label, fuera del snippet del Label',
		);
		const labelSnippet = wrapper.slice(
			wrapper.indexOf('{#snippet labelContent()}'),
			wrapper.indexOf('{/snippet}', wrapper.indexOf('{#snippet labelContent()}')),
		);
		assert.ok(!labelSnippet.includes('FieldAiActions'));

		const renderer = readFileSync(rendererPath, 'utf8');
		assert.ok(renderer.includes('<RichTextField'));
		assert.ok(renderer.includes('ai={field.ai}'));
	});

	it('FieldAiActions cubre menú, popover, estados, revisión, a11y y cancelación', () => {
		const source = readFileSync(actionsPath, 'utf8');
		for (const token of [
			'aria-label={t(\'fieldAi.open\')}',
			'aria-haspopup="menu"',
			'aria-expanded={menuOpen || popoverOpen}',
			'role="menu"',
			'role="menuitem"',
			"role={status === 'input' ? 'dialog' : undefined}",
			'role="alert"',
			'aria-live="polite"',
			't(\'fieldAi.generate\')',
			't(\'fieldAi.cancel\')',
			't(\'fieldAi.accept\')',
			't(\'fieldAi.discard\')',
			't(\'fieldAi.conflict\')',
			't(\'fieldAi.preview\')',
			'AbortController',
			'abortController?.abort()',
			'runFieldAiAction',
			'applyFieldAiValue',
			'event.key !== \'Escape\'',
			'document.addEventListener(\'pointerdown\'',
			'triggerEl?.focus()',
			'FieldAiActionResult',
		]) {
			assert.ok(source.includes(token), `FieldAiActions incluye ${token}`);
		}
		// Revisión antes/después legible; aceptar aplica, descartar no.
		assert.ok(source.includes('fa-preview-before'));
		assert.ok(source.includes('fa-preview-after'));
		assert.ok(source.includes('applyFieldAiValue(path, nextValue, snapshotRevision)'));
		// Acciones sin input se ejecutan directamente; con input abren popover.
		assert.ok(source.includes('if (action.input && action.input.length > 0)'));
		assert.ok(source.includes('void executeAction()'));
	});

	it('RichTextField propaga el descriptor ai hasta el runtime', () => {
		const field = readFileSync(richFieldPath, 'utf8');
		assert.ok(field.includes('ai?: FormFieldMeta[\'ai\']'));
		assert.ok(field.includes('{ai}'));
		const editor = readFileSync(richEditorPath, 'utf8');
		assert.ok(editor.includes('<Runtime {...props} />'));
		const runtime = readFileSync(richRuntimePath, 'utf8');
		assert.ok(runtime.includes('ai?: FormFieldMeta[\'ai\']'));
	});

	it('controles inline del editor: toolbar + floating-ui, bubble, diff inline, streaming y chat', () => {
		const runtime = readFileSync(richRuntimePath, 'utf8');
		for (const token of [
			'aiSelectionActions',
			'aiBubbleQuick',
			'aiBubbleMore',
			'aiToolbarActions',
			'handleBubbleAiClick',
			'handleToolbarAiClick',
			'handleAiMenuEntry',
			'collectTopLevelSelectionRefs',
			'replace_nodes',
			'operation.target.refs',
			'operationIds: [operationId]',
			'<EditorToolbar',
			'rte-ai-toolbar-actions',
			'<DragHandle',
			'<RichTextFloating',
			'class="rte-ai-panel"',
			'focusOnOpen',
			'runRichTextInlineAction',
			'AbortController',
			'cancelAiLive',
			'cancelAiInput',
			'rte-ai-live-preview',
			'rte-ai-diff-source-hidden',
			'createProposalDiffCard',
			'createLiveCard',
			'getDocFormBridge',
			'CHAT_OPEN_CHANGE_EVENT',
			'openAiInChat',
			't(\'fieldAi.openInChat\')',
			't(\'fieldAi.generate\')',
			't(\'fieldAi.cancel\')',
			't(\'fieldAi.open\')',
			'fieldAi.stale',
			'ariaLive="polite"',
			'aria-haspopup="menu"',
			'event.key !== \'Escape\'',
		]) {
			assert.ok(runtime.includes(token), `RichTextEditorRuntime incluye ${token}`);
		}
		assert.ok(runtime.includes('bubbleMenu !== false'));
		// El botón de IA vive dentro de la toolbar y el bubble conserva el foco
		// (sin el blur que se comía el primer clic).
		assert.ok(runtime.indexOf('rte-ai-toolbar-actions') > runtime.indexOf('<EditorToolbar'));
		assert.ok(runtime.includes('onmousedown={preventMouseDown}'));
		assert.ok(runtime.includes('onclick={() => handleBubbleAiClick(action)}'));
		// El dropdown del "more" toma el trigger del evento/estado del menú, no de
		// un bind:this que el menú de toolbar pueda limpiar (lo dejaría oculto).
		assert.ok(runtime.includes('function handleBubbleMore(event: MouseEvent)'));
		assert.ok(!runtime.includes('aiBubbleMoreTriggerEl'));
		assert.ok(runtime.includes("aiMenu?.kind === 'bubble' ? aiMenu.triggerEl : null"));

		const floating = readFileSync(richFloatingPath, 'utf8');
		assert.ok(floating.includes('@floating-ui/dom'));
		assert.ok(floating.includes('autoUpdate'));
		assert.ok(floating.includes('computePosition'));
		assert.ok(floating.includes("document.addEventListener('pointerdown'"));
		assert.ok(floating.includes("window.addEventListener('scroll'"));
		assert.ok(floating.includes('flip(') && floating.includes('shift('));

		const diff = readFileSync(richDiffPath, 'utf8');
		for (const token of [
			'createProposalDiffCard',
			'createLiveCard',
			'rte-ai-diff-side--old',
			'rte-ai-diff-side--new',
			'DOMSerializer.fromSchema',
			'onAccept',
			'onDiscard',
			'rte-ai-live-preview',
		]) {
			assert.ok(diff.includes(token), `richtext-ai-diff incluye ${token}`);
		}
		// Sin barra de revisión encima del editor.
		assert.ok(!runtime.includes('RichTextAiReviewBar'));

		// El handle de nodo ya no lleva botón de IA: solo arrastre + insertar.
		const dragHandle = readFileSync(dragHandlePath, 'utf8');
		assert.ok(!dragHandle.includes('showAi'));
		assert.ok(!dragHandle.includes('onAi'));
		assert.ok(!dragHandle.includes('drag-handle-ai'));
	});

	it('i18n: las claves fieldAi existen en los cuatro idiomas', () => {
		const keys = [
			'open',
			'generate',
			'cancel',
			'accept',
			'discard',
			'close',
			'running',
			'preview',
			'message',
			'error',
			'conflict',
			'stale',
			'required',
			'more',
			'openInChat',
			'empty',
		];
		for (const dict of [en, es, ca, fr] as const) {
			for (const key of keys) {
				const value = (dict as any).fieldAi?.[key];
				assert.equal(typeof value, 'string');
				assert.ok(value.trim().length > 0, `fieldAi.${key} no vacío`);
			}
			for (const key of ['before', 'after']) {
				const value = (dict as any).richTextAi?.[key];
				assert.equal(typeof value, 'string');
				assert.ok(value.trim().length > 0, `richTextAi.${key} no vacío`);
			}
		}
	});
});
