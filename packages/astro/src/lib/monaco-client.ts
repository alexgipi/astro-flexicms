/**
 * Carga perezosa de Monaco Editor (solo navegador).
 *
 * Los workers se importan con `?worker` únicamente cuando se monta el editor,
 * de modo que el render SSR de Astro nunca evalúa el módulo de Monaco.
 */
export type MonacoApi = typeof import('monaco-editor');

let monacoPromise: Promise<MonacoApi> | null = null;

export function adminMonacoTheme(): 'flexicms-dark' | 'flexicms-light' {
	if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark') {
		return 'flexicms-dark';
	}
	return 'flexicms-light';
}

function defineThemes(monaco: MonacoApi): void {
	monaco.editor.defineTheme('flexicms-dark', {
		base: 'vs-dark',
		inherit: true,
		rules: [],
		colors: {
			'editor.background': '#1e1e1e',
			'editor.lineHighlightBackground': '#00000000',
			'editor.lineHighlightBorder': '#00000000',
			'editorGutter.background': '#1e1e1e',
			'editorLineNumber.foreground': '#c6c6c6',
			'editorLineNumber.activeForeground': '#c6c6c6',
		},
	});
	monaco.editor.defineTheme('flexicms-light', {
		base: 'vs',
		inherit: true,
		rules: [],
		colors: {
			'editor.background': '#ffffff',
			'editor.lineHighlightBackground': '#00000000',
			'editor.lineHighlightBorder': '#00000000',
			'editorGutter.background': '#ffffff',
			'editorLineNumber.foreground': '#8d8d8d',
			'editorLineNumber.activeForeground': '#1f2328',
		},
	});
}

function configureLanguageFeatures(monaco: MonacoApi): void {
	const ts = monaco.typescript;
	ts.typescriptDefaults.setEagerModelSync(true);
	ts.typescriptDefaults.setCompilerOptions({
		allowNonTsExtensions: true,
		allowSyntheticDefaultImports: true,
		esModuleInterop: true,
		jsx: ts.JsxEmit.ReactJSX,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.NodeJs,
		skipLibCheck: true,
		target: ts.ScriptTarget.ESNext,
	});
	ts.javascriptDefaults.setEagerModelSync(true);
	ts.javascriptDefaults.setCompilerOptions({
		allowNonTsExtensions: true,
		allowJs: true,
		allowSyntheticDefaultImports: true,
		checkJs: false,
		esModuleInterop: true,
		jsx: ts.JsxEmit.ReactJSX,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.NodeJs,
		skipLibCheck: true,
		target: ts.ScriptTarget.ESNext,
	});
}

async function configureWorkers(): Promise<void> {
	if (typeof self === 'undefined') return;
	const scope = self as typeof self & { MonacoEnvironment?: unknown };
	if (scope.MonacoEnvironment) return;

	const [editorWorker, jsonWorker, cssWorker, htmlWorker, tsWorker] = await Promise.all([
		import('monaco-editor/editor/editor.worker.js?worker'),
		import('monaco-editor/language/json/json.worker.js?worker'),
		import('monaco-editor/language/css/css.worker.js?worker'),
		import('monaco-editor/language/html/html.worker.js?worker'),
		import('monaco-editor/language/typescript/ts.worker.js?worker'),
	]);

	scope.MonacoEnvironment = {
		getWorker(_workerId: string, label: string) {
			if (label === 'json') return new jsonWorker.default();
			if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker.default();
			if (label === 'html' || label === 'handlebars' || label === 'razor') {
				return new htmlWorker.default();
			}
			if (label === 'typescript' || label === 'javascript') return new tsWorker.default();
			return new editorWorker.default();
		},
	};
}

export function loadMonaco(): Promise<MonacoApi> {
	if (typeof window === 'undefined') {
		return Promise.reject(new Error('Monaco editor is only available in the browser'));
	}
	if (!monacoPromise) {
		monacoPromise = (async () => {
			await configureWorkers();
			const monaco = await import('monaco-editor');
			defineThemes(monaco);
			configureLanguageFeatures(monaco);
			return monaco;
		})();
	}
	return monacoPromise;
}
