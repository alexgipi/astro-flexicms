import type { Editor } from '@tiptap/core';

import {
	normalizeControlGroups,
	type RichTextControl,
	type RichTextControlGroup,
	type RichTextToolbar,
	type ToolbarItem,
	type ToolbarMode,
} from './config';

export type { ToolbarItem, ToolbarMode };

/** `false` equivale a `'none'`. Una lista explícita manda sobre el modo (R5.3). */
export type Toolbar = RichTextToolbar | ToolbarItem[];

export interface BuiltinControl extends ToolbarItem {
	/** Grupo de inserción (R5.10) cuando la feature es de nivel bloque. */
	group?: 'lists' | 'basic';
	/** Términos de búsqueda del menú de inserción (alias/sinónimos, R5.10). */
	terms?: string[];
	/** Label canónico en inglés, para el filtro independientemente del idioma activo. */
	canonicalLabel?: string;
	/** Clave i18n del Admin (el componente recibe labels resueltos por ID). */
	i18nKey?: string;
	/** ¿Es un control del menú de inserción? (`paragraph` no; es el bloque por defecto). */
	insertable?: boolean;
}

const noState = () => false;

/** Registro único de controles built-in (R5.3/R5.8/R5.9/R5.10). */
export const BUILTIN_CONTROLS: Record<string, BuiltinControl> = {
	paragraph: {
		id: 'paragraph',
		label: 'Párrafo',
		command: 'setParagraph',
		canonicalLabel: 'Paragraph',
		i18nKey: 'fields.paragraph',
	},
	h1: {
		id: 'h1',
		label: 'Título',
		command: 'toggleH1',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Heading 1',
		i18nKey: 'fields.heading1',
		terms: ['heading', 'headings', 'heading1', 'title', 'titulo', 'h1'],
		isActive: (e) => e.isActive('h1'),
	},
	h2: {
		id: 'h2',
		label: 'Subtítulo',
		command: 'toggleH2',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Heading 2',
		i18nKey: 'fields.heading2',
		terms: ['heading', 'headings', 'heading2', 'subtitle', 'subtitulo', 'h2'],
		isActive: (e) => e.isActive('h2'),
	},
	h3: {
		id: 'h3',
		label: 'Título 3',
		command: 'toggleH3',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Heading 3',
		i18nKey: 'fields.heading3',
		terms: ['heading', 'headings', 'heading3', 'h3'],
		isActive: (e) => e.isActive('h3'),
	},
	h4: {
		id: 'h4',
		label: 'Título 4',
		command: 'toggleH4',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Heading 4',
		i18nKey: 'fields.heading4',
		terms: ['heading', 'headings', 'heading4', 'h4'],
		isActive: (e) => e.isActive('h4'),
	},
	h5: {
		id: 'h5',
		label: 'Título 5',
		command: 'toggleH5',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Heading 5',
		i18nKey: 'fields.heading5',
		terms: ['heading', 'headings', 'heading5', 'h5'],
		isActive: (e) => e.isActive('h5'),
	},
	h6: {
		id: 'h6',
		label: 'Título 6',
		command: 'toggleH6',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Heading 6',
		i18nKey: 'fields.heading6',
		terms: ['heading', 'headings', 'heading6', 'h6'],
		isActive: (e) => e.isActive('h6'),
	},
	bold: {
		id: 'bold',
		label: 'Negrita',
		command: 'toggleBold',
		canonicalLabel: 'Bold',
		i18nKey: 'fields.bold',
		terms: ['b', 'strong'],
	},
	italic: {
		id: 'italic',
		label: 'Cursiva',
		command: 'toggleItalic',
		canonicalLabel: 'Italic',
		i18nKey: 'fields.italic',
		terms: ['em', 'cursiva'],
	},
	underline: {
		id: 'underline',
		label: 'Subrayado',
		command: 'toggleUnderline',
		canonicalLabel: 'Underline',
		i18nKey: 'fields.underline',
		terms: ['u'],
	},
	strike: {
		id: 'strike',
		label: 'Tachado',
		command: 'toggleStrike',
		canonicalLabel: 'Strikethrough',
		i18nKey: 'fields.strike',
		terms: ['strikethrough', 'delete', 's'],
	},
	code: {
		id: 'code',
		label: 'Código',
		command: 'toggleCode',
		canonicalLabel: 'Code',
		i18nKey: 'fields.code',
		terms: ['inlinecode'],
	},
	link: {
		id: 'link',
		label: 'Enlace',
		command: 'toggleLink',
		canonicalLabel: 'Link',
		i18nKey: 'fields.link',
		terms: ['href', 'url'],
	},
	blockquote: {
		id: 'blockquote',
		label: 'Cita',
		command: 'toggleBlockquote',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Quote',
		i18nKey: 'fields.blockquote',
		terms: ['blockquote', 'quote', 'citation', 'cita'],
	},
	bulletList: {
		id: 'bulletList',
		label: 'Lista',
		command: 'toggleBulletList',
		group: 'lists',
		insertable: true,
		canonicalLabel: 'Bullet List',
		i18nKey: 'fields.bulletList',
		terms: ['list', 'lists', 'unordered', 'unorderedlist', 'ul', 'bullet', 'bullets', 'lista'],
	},
	orderedList: {
		id: 'orderedList',
		label: 'Lista numerada',
		command: 'toggleOrderedList',
		group: 'lists',
		insertable: true,
		canonicalLabel: 'Ordered List',
		i18nKey: 'fields.orderedList',
		terms: ['list', 'lists', 'ordered', 'orderedlist', 'ol', 'numbered', 'numero'],
	},
	codeBlock: {
		id: 'codeBlock',
		label: 'Bloque de código',
		command: 'toggleCodeBlock',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Code Block',
		i18nKey: 'fields.codeBlock',
		terms: ['code', 'codeblock', 'pre', 'snippet', 'codigo'],
	},
	horizontalRule: {
		id: 'horizontalRule',
		label: 'Separador',
		command: 'setHorizontalRule',
		group: 'basic',
		insertable: true,
		canonicalLabel: 'Horizontal Rule',
		i18nKey: 'fields.horizontalRule',
		terms: ['hr', 'divider', 'separator', 'rule', 'line', 'separador'],
	},
	undo: {
		id: 'undo',
		label: 'Deshacer',
		command: 'undo',
		canonicalLabel: 'Undo',
		i18nKey: 'fields.undo',
		isActive: noState,
		isAvailable: (e) => canRunCommand(e, 'undo'),
	},
	redo: {
		id: 'redo',
		label: 'Rehacer',
		command: 'redo',
		canonicalLabel: 'Redo',
		i18nKey: 'fields.redo',
		isActive: noState,
		isAvailable: (e) => canRunCommand(e, 'redo'),
	},
};

export const SELECTOR_CONTROLS: Record<string, BuiltinControl> = {
	headings: {
		id: 'headings',
		label: 'Títulos',
		command: '',
		canonicalLabel: 'Headings',
		i18nKey: 'fields.headings',
		terms: ['heading', 'headings', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'titulos'],
	},
	lists: {
		id: 'lists',
		label: 'Listas',
		command: '',
		canonicalLabel: 'Lists',
		i18nKey: 'fields.lists',
		terms: ['list', 'lists', 'ul', 'ol'],
	},
};

export function isSelectorId(id: string): id is 'headings' | 'lists' {
	return id === 'headings' || id === 'lists';
}

export function getControlDefinition(id: string): BuiltinControl | undefined {
	return BUILTIN_CONTROLS[id] ?? SELECTOR_CONTROLS[id];
}

export const DEFAULT_TOOLBAR: ToolbarItem[] = [
	BUILTIN_CONTROLS.paragraph,
	BUILTIN_CONTROLS.h1,
	BUILTIN_CONTROLS.h2,
	BUILTIN_CONTROLS.bold,
	BUILTIN_CONTROLS.italic,
	BUILTIN_CONTROLS.underline,
	BUILTIN_CONTROLS.strike,
	BUILTIN_CONTROLS.code,
	BUILTIN_CONTROLS.codeBlock,
	BUILTIN_CONTROLS.bulletList,
	BUILTIN_CONTROLS.orderedList,
	BUILTIN_CONTROLS.blockquote,
	BUILTIN_CONTROLS.horizontalRule,
	BUILTIN_CONTROLS.undo,
	BUILTIN_CONTROLS.redo,
];

export const MINIMAL_TOOLBAR: ToolbarItem[] = [
	BUILTIN_CONTROLS.bold,
	BUILTIN_CONTROLS.italic,
	BUILTIN_CONTROLS.bulletList,
	BUILTIN_CONTROLS.orderedList,
	BUILTIN_CONTROLS.undo,
	BUILTIN_CONTROLS.redo,
];

/** Resuelve la prop `toolbar` a la lista plana legacy. `undefined` es `default`. */
export function resolveToolbar(toolbar: Toolbar | undefined): ToolbarItem[] {
	if (toolbar === undefined || toolbar === 'default') return DEFAULT_TOOLBAR;
	if (toolbar === false || toolbar === 'none') return [];
	if (toolbar === 'minimal') return MINIMAL_TOOLBAR;
	if (Array.isArray(toolbar)) {
		// Compat: un array de ToolbarItem se devuelve tal cual (identidad).
		return toolbar as ToolbarItem[];
	}
	return [];
}

/**
 * Resuelve `toolbar`/`bubbleMenu` a grupos de controles. Un array plano es un
 * único grupo; los strings se expanden a su definición built-in (el filtrado por
 * schema lo hace la vista).
 */
export function resolveControlGroups(
	toolbar: Toolbar | undefined,
	fallback: RichTextControlGroup[] = []
): RichTextControlGroup[] {
	let resolved: unknown;
	if (toolbar === undefined || toolbar === 'default') resolved = DEFAULT_TOOLBAR;
	else if (toolbar === false || toolbar === 'none') resolved = [];
	else if (toolbar === 'minimal') resolved = MINIMAL_TOOLBAR;
	else resolved = toolbar;
	return normalizeControlGroups(resolved).map((group) =>
		group.map((control) => {
			if (typeof control === 'string') return getControlDefinition(control) ?? control;
			return control as RichTextControl;
		})
	);
}

export function hasCommand(editor: Editor, command: string): boolean {
	if (!command) return false;
	return typeof (editor.commands as unknown as Record<string, unknown>)[command] === 'function';
}

export function canRunCommand(
	editor: Editor,
	command: string,
	options?: Record<string, unknown>
): boolean {
	const comandos = editor.can() as unknown as Record<
		string,
		((options?: Record<string, unknown>) => boolean) | undefined
	>;
	return comandos[command]?.(options) ?? false;
}

export function runCommand(editor: Editor, command: string, options?: Record<string, unknown>): void {
	if (!command) return;
	const cadena = editor.chain().focus() as unknown as Record<
		string,
		((options?: Record<string, unknown>) => { run: () => boolean }) | undefined
	>;
	cadena[command]?.(options).run();
}

/** Label de un control: el override i18n por ID, su label declarado o el built-in. */
export function controlLabel(control: ToolbarItem | RichTextControl, labels?: Record<string, string>): string {
	if (typeof control === 'string') {
		const definition = getControlDefinition(control);
		return labels?.[control] ?? definition?.label ?? control;
	}
	if ('type' in control && control.type === 'dropdown') {
		return control.label ?? labels?.[control.id] ?? control.id;
	}
	return control.label || (labels?.[control.id] ?? control.id);
}

/** ¿Está habilitada la feature del control en el schema actual del editor? */
export function controlIsAvailable(editor: Editor, item: ToolbarItem): boolean {
	if (item.kind === 'separator') return true;
	if (!item.command) return true;
	if (!hasCommand(editor, item.command)) return false;
	return item.isAvailable ? item.isAvailable(editor) : true;
}

export type { RichTextControl, RichTextControlGroup, RichTextToolbar };
