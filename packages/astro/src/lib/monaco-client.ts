import type * as MonacoModule from 'monaco-editor';
import { MONACO_VS_BASE } from './monaco-constants';

/**
 * Carga perezosa de Monaco Editor (solo navegador).
 *
 * Usa el build preempaquetado `min/vs` de monaco-editor con su `loader.js`
 * AMD, servido por la integración en `MONACO_VS_BASE` (igual que Payload carga
 * `min/vs` desde CDN, pero self-hosted). Así el navegador descarga solo los
 * chunks minificados que necesita el lenguaje del campo, en vez de todo el
 * árbol ESM sin empaquetar que Vite sirve en dev. Los workers se cargan de
 * forma perezosa desde `editor.main` según el lenguaje del modelo.
 */
export type MonacoApi = typeof MonacoModule;

interface AmdRequire {
	config(options: { paths: Record<string, string> }): void;
	(deps: string[], onLoad: (module: MonacoApi) => void, onError?: (error: unknown) => void): void;
}

declare global {
	interface Window {
		require?: AmdRequire;
		define?: unknown;
	}
}

let monacoPromise: Promise<MonacoApi> | null = null;
let loaderPromise: Promise<AmdRequire> | null = null;
let typescriptDefaultsConfigured = false;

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
			'editorLineHighlightBorder': '#00000000',
			'editorGutter.background': '#ffffff',
			'editorLineNumber.foreground': '#8d8d8d',
			'editorLineNumber.activeForeground': '#1f2328',
		},
	});
}

/**
 * Ajustes de TS/JS bajo demanda: solo se aplican la primera vez que un editor
 * usa un lenguaje `javascript`/`typescript`. `setEagerModelSync(false)` evita
 * que el worker de TypeScript se inicialice de forma anticipada; los
 * diagnósticos/completions siguen disponibles cuando el usuario interactúa
 * con el editor.
 */
export function configureMonacoLanguage(monaco: MonacoApi, language: string): void {
	if (language !== 'javascript' && language !== 'typescript') return;
	if (typescriptDefaultsConfigured) return;
	const ts = monaco.typescript;
	if (!ts) return;
	typescriptDefaultsConfigured = true;
	ts.typescriptDefaults.setEagerModelSync(false);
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
	ts.javascriptDefaults.setEagerModelSync(false);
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

function loadAmdLoader(): Promise<AmdRequire> {
	if (typeof window === 'undefined') {
		return Promise.reject(new Error('Monaco editor is only available in the browser'));
	}
	if (loaderPromise) return loaderPromise;

	loaderPromise = new Promise<AmdRequire>((resolve, reject) => {
		const script = document.createElement('script');
		script.src = `${MONACO_VS_BASE}/loader.js`;
		script.async = true;
		script.onload = () => {
			const amdRequire = window.require;
			if (!amdRequire || typeof amdRequire.config !== 'function') {
				loaderPromise = null;
				reject(new Error('Monaco AMD loader no disponible'));
				return;
			}
			amdRequire.config({ paths: { vs: MONACO_VS_BASE } });
			resolve(amdRequire);
		};
		script.onerror = () => {
			loaderPromise = null;
			reject(new Error('No se pudo cargar Monaco AMD loader'));
		};
		document.head.appendChild(script);
	});

	return loaderPromise;
}

function loadMonacoRuntime(): Promise<MonacoApi> {
	if (typeof window === 'undefined') {
		return Promise.reject(new Error('Monaco editor is only available in the browser'));
	}
	if (!monacoPromise) {
		monacoPromise = (async () => {
			const amdRequire = await loadAmdLoader();
			const monaco = await new Promise<MonacoApi>((resolve, reject) => {
				amdRequire(
					['vs/editor/editor.main'],
					(module) => resolve(module),
					(error) => reject(error),
				);
			});
			defineThemes(monaco);
			return monaco;
		})();
		monacoPromise.catch(() => {
			monacoPromise = null;
		});
	}
	return monacoPromise;
}

/**
 * Carga Monaco y, si el lenguaje del campo es JS/TS, aplica los defaults de
 * TypeScript/JavaScript (sin forzar el worker hasta que haga falta).
 */
export async function loadMonaco(language?: string): Promise<MonacoApi> {
	const monaco = await loadMonacoRuntime();
	if (language) configureMonacoLanguage(monaco, language);
	return monaco;
}
