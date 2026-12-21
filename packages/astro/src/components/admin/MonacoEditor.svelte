<script lang="ts">
	import { onMount } from 'svelte';
	import type { editor as MonacoEditorApi } from 'monaco-editor';
	import {
		adminMonacoTheme,
		configureMonacoLanguage,
		loadMonaco,
		type MonacoApi,
	} from '../../lib/monaco-client';

	interface Props {
		value?: string;
		language?: string;
		disabled?: boolean;
		error?: boolean;
		id?: string;
		label?: string;
		oninput?: (value: string) => void;
	}

	let {
		value = $bindable(''),
		language = 'plaintext',
		disabled = false,
		error = false,
		id = undefined,
		label = undefined,
		oninput = undefined,
	}: Props = $props();

	const MIN_HEIGHT = 56;
	const LINE_HEIGHT = 19;
	const BORDER = 2;

	let container: HTMLDivElement;
	let height = $state(measure(typeof value === 'string' ? value : ''));
	let ready = $state(false);
	let started = $state(false);
	let monacoRef: MonacoApi | null = null;
	let editor: MonacoEditorApi.IStandaloneCodeEditor | undefined;
	let model: MonacoEditorApi.ITextModel | undefined;
	let lastKnown = '';

	function normalizeLanguage(lang: string | undefined): string {
		switch (lang) {
			case 'js':
			case 'jsx':
				return 'javascript';
			case 'ts':
			case 'tsx':
				return 'typescript';
			case undefined:
			case '':
				return 'plaintext';
			default:
				return lang;
		}
	}

	/** Mismo cálculo que Payload: el editor crece con las líneas, con un mínimo de 56px. */
	function measure(text: string): number {
		const lines = Math.max(1, text.split('\n').length);
		return Math.max(MIN_HEIGHT, lines * LINE_HEIGHT + BORDER);
	}

	/**
	 * Monaco 0.58 usa 24px por fila del menú contextual; Payload (Monaco anterior)
	 * usa 26px. El menú vive en un shadow root, así que inyectamos la regla ahí.
	 */
	function matchPayloadMenuRows(root: HTMLElement): MutationObserver {
		const decorate = () => {
			for (const host of root.querySelectorAll<HTMLElement>('.shadow-root-host')) {
				const shadow = host.shadowRoot;
				if (!shadow || shadow.querySelector('style[data-flexicms-monaco-menu]')) continue;
				const style = document.createElement('style');
				style.setAttribute('data-flexicms-monaco-menu', '');
				style.textContent =
					'.monaco-menu .monaco-action-bar.vertical .action-menu-item { height: 26px; }';
				shadow.appendChild(style);
			}
		};
		decorate();
		const observer = new MutationObserver(decorate);
		observer.observe(root, { childList: true, subtree: true });
		return observer;
	}

	let disposed = false;
	let themeObserver: MutationObserver | undefined;
	let menuObserver: MutationObserver | undefined;
	let intersectionObserver: IntersectionObserver | undefined;

	async function initEditor() {
			try {
				const initialLanguage = normalizeLanguage(language);
				const monaco = await loadMonaco(initialLanguage);
				if (disposed || !container) return;

				monacoRef = monaco;
				const initial = value ?? '';
				lastKnown = initial;
				height = measure(initial);

				model = monaco.editor.createModel(initial, initialLanguage);
				editor = monaco.editor.create(container, {
					model,
					theme: adminMonacoTheme(),
					automaticLayout: true,
					minimap: { enabled: false },
					fontSize: 14,
					lineHeight: LINE_HEIGHT,
					hideCursorInOverviewRuler: true,
					lineDecorationsWidth: 12,
					lineNumbersMinChars: 5,
					overviewRulerBorder: false,
					renderLineHighlight: 'none',
					scrollBeyondLastLine: false,
					wordWrap: 'on',
					scrollbar: { alwaysConsumeMouseWheel: false },
					quickSuggestions: { other: true, comments: false, strings: false },
					quickSuggestionsDelay: 10,
					suggestOnTriggerCharacters: true,
					suggestSelection: 'first',
					acceptSuggestionOnEnter: 'on',
					tabCompletion: 'on',
					wordBasedSuggestions: 'currentDocument',
					readOnly: disabled,
					ariaLabel: label,
					padding: { top: 0, bottom: 0 },
				});

				editor.onDidChangeModelContent(() => {
					const next = editor?.getValue() ?? '';
					height = measure(next);
					if (next === lastKnown) return;
					lastKnown = next;
					value = next;
					oninput?.(next);
				});

				ready = true;
				const editorRoot = container.querySelector<HTMLElement>('.monaco-editor') ?? container;
				menuObserver = matchPayloadMenuRows(editorRoot);
				themeObserver = new MutationObserver(() => {
					if (!monacoRef || !editor) return;
					monacoRef.editor.setTheme(adminMonacoTheme());
				});
				themeObserver.observe(document.documentElement, {
					attributes: true,
					attributeFilter: ['data-theme'],
				});
			} catch (error) {
				console.error('[flexicms] No se pudo cargar Monaco Editor', error);
			}
		}

	// Lazy mount: no descargar Monaco (editor + workers) hasta que el campo se
	// acerca al viewport o el usuario interactúa con él. Evita cargar ~10 MB
	// en formularios largos con campos code/json fuera de pantalla.
	function start() {
		if (started || disposed) return;
		started = true;
		intersectionObserver?.disconnect();
		intersectionObserver = undefined;
		void initEditor();
	}

	onMount(() => {
		disposed = false;
		if (typeof IntersectionObserver === 'undefined') {
			start();
		} else {
			intersectionObserver = new IntersectionObserver(
				(entries) => {
					if (entries.some((entry) => entry.isIntersecting)) start();
				},
				{ rootMargin: '200px 0px' },
			);
			intersectionObserver.observe(container);
		}

		return () => {
			disposed = true;
			intersectionObserver?.disconnect();
			themeObserver?.disconnect();
			menuObserver?.disconnect();
			editor?.dispose();
			model?.dispose();
			editor = undefined;
			model = undefined;
			ready = false;
		};
	});

	$effect(() => {
		if (!ready || !editor) return;
		const next = value ?? '';
		if (next !== lastKnown) {
			lastKnown = next;
			editor.setValue(next);
			height = measure(next);
		}
		editor.updateOptions({ readOnly: disabled });
	});

	$effect(() => {
		if (!ready || !editor || !model || !monacoRef) return;
		const nextLanguage = normalizeLanguage(language);
		if (model.getLanguageId() !== nextLanguage) {
			configureMonacoLanguage(monacoRef, nextLanguage);
			monacoRef.editor.setModelLanguage(model, nextLanguage);
		}
	});
</script>

<div
	id={id}
	class="mf"
	class:mf-disabled={disabled}
	class:mf-error={error}
	class:mf-ready={ready}
	class:mf-pending={!started}
	style:height={`${height}px`}
	tabindex={!ready && !disabled ? 0 : undefined}
	role={!ready ? 'textbox' : undefined}
	aria-label={label}
	onfocusin={start}
	onpointerdown={start}
	bind:this={container}
></div>

<style>
	.mf {
		width: 100%;
		min-height: 56px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-input-bg);
		overflow: visible;
		direction: ltr;
		contain: inline-size;
		transition-property: border, box-shadow, background-color;
		transition-duration: 0.1s, 0.1s, 0.5s;
		transition-timing-function: cubic-bezier(0, 0.2, 0.2, 1);
	}

	.mf:hover:not(.mf-disabled) {
		border-color: var(--theme-elevation-250);
	}

	.mf:focus-within {
		border-color: var(--theme-elevation-400);
	}

	.mf.mf-error,
	.mf.mf-error:hover:not(.mf-disabled),
	.mf.mf-error:focus-within {
		border-color: var(--theme-error-500);
		background-color: var(--theme-error-50);
	}

	:global(html[data-theme="dark"]) .mf.mf-error,
	:global(html[data-theme="dark"]) .mf.mf-error:hover:not(.mf-disabled),
	:global(html[data-theme="dark"]) .mf.mf-error:focus-within {
		border-color: var(--theme-error-400);
		background-color: var(--theme-error-100);
	}

	.mf-disabled {
		opacity: 0.6;
	}

	.mf :global(.monaco-editor) {
		border-radius: 2px;
		/* Variables que usa el CSS del menú contextual de Monaco dentro del shadow root. */
		--vscode-cornerRadius-large: 5px;
		--vscode-cornerRadius-medium: 4px;
		--vscode-shadow-lg: 0 2px 8px rgba(0, 0, 0, 0.36);
	}

	.mf :global(.monaco-editor .overflow-guard) {
		border-radius: 2px;
	}
</style>
