import type { Editor } from '@tiptap/core';

export type ToolbarMode = 'default' | 'minimal' | 'none';

/** `false` equivale a `'none'`. Una lista explícita manda sobre el modo (R4.2). */
export type Toolbar = ToolbarMode | false | ToolbarItem[];

export interface ToolbarItem {
	/** Nombre del mark o nodo. Es la clave estable del botón y el valor de `isActive` por defecto. */
	id: string;
	label: string;
	/** Nombre del comando de Tiptap, tal cual está en `editor.commands`. */
	command: string;
	kind?: 'toggle' | 'separator';
	/**
	 * Estado activo. Por defecto `editor.isActive(id)`, que es lo correcto para
	 * marks y nodos; se sustituye cuando el estado no depende del nombre del item
	 * (un comando, o un mark que se solapa con otro).
	 */
	isActive?: (editor: Editor) => boolean;
	/**
	 * Si el botón se puede pulsar **ahora**, y no solo si el comando existe.
	 *
	 * Por defecto `true`. No se deduce del comando porque no se puede: `editor.can()`
	 * hay que invocarlo con los atributos que cada comando espera, y llamarlo a ciegas
	 * revienta en los parametrizados (`setHeading` lee `attributes.level`). Quien
	 * declare el item sabe qué atributos necesita, así que es quien declara el predicado.
	 */
	isAvailable?: (editor: Editor) => boolean;
}

export const DEFAULT_TOOLBAR: ToolbarItem[] = [
	{ id: 'paragraph', label: 'Párrafo', command: 'setParagraph' },
	{ id: 'heading', label: 'Título', command: 'toggleHeading', isActive: (e) => e.isActive('heading') },
	{ id: 'bold', label: 'Negrita', command: 'toggleBold' },
	{ id: 'italic', label: 'Cursiva', command: 'toggleItalic' },
	{ id: 'strike', label: 'Tachado', command: 'toggleStrike' },
	{ id: 'code', label: 'Código', command: 'toggleCode' },
	{ id: 'codeBlock', label: 'Bloque de código', command: 'toggleCodeBlock' },
	{ id: 'bulletList', label: 'Lista', command: 'toggleBulletList' },
	{ id: 'orderedList', label: 'Lista numerada', command: 'toggleOrderedList' },
	{ id: 'blockquote', label: 'Cita', command: 'toggleBlockquote' },
	{ id: 'horizontalRule', label: 'Separador', command: 'setHorizontalRule' },
	{ id: 'undo', label: 'Deshacer', command: 'undo', isActive: () => false, isAvailable: (e) => canRunCommand(e, 'undo') },
	{ id: 'redo', label: 'Rehacer', command: 'redo', isActive: () => false, isAvailable: (e) => canRunCommand(e, 'redo') },
];

export const MINIMAL_TOOLBAR: ToolbarItem[] = [
	{ id: 'bold', label: 'Negrita', command: 'toggleBold' },
	{ id: 'italic', label: 'Cursiva', command: 'toggleItalic' },
	{ id: 'bulletList', label: 'Lista', command: 'toggleBulletList' },
	{ id: 'orderedList', label: 'Lista numerada', command: 'toggleOrderedList' },
	{ id: 'undo', label: 'Deshacer', command: 'undo', isActive: () => false, isAvailable: (e) => canRunCommand(e, 'undo') },
	{ id: 'redo', label: 'Rehacer', command: 'redo', isActive: () => false, isAvailable: (e) => canRunCommand(e, 'redo') },
];

/** Resuelve la prop `toolbar` a la lista de items. `undefined` es `default`, como `false` es `none`. */
export function resolveToolbar(toolbar: Toolbar | undefined): ToolbarItem[] {
	if (toolbar === undefined || toolbar === 'default') return DEFAULT_TOOLBAR;
	if (toolbar === false || toolbar === 'none') return [];
	if (toolbar === 'minimal') return MINIMAL_TOOLBAR;
	return toolbar;
}

/**
 * ¿El editor tiene ese comando registrado?
 *
 * Es una comprobación **estructural**, no de la selección: no depende de la
 * transacción, así que la lista de botones no cambia en cada pulsación y no hace
 * falta recalcularla. Si el comando no existe, el item apunta a algo que el schema
 * que recibió el editor no trae, y el botón no se pinta.
 */
export function hasCommand(editor: Editor, command: string): boolean {
	return typeof (editor.commands as unknown as Record<string, unknown>)[command] === 'function';
}

/**
 * ¿Se puede ejecutar el comando **ahora**, con la selección actual?
 *
 * En Tiptap 3 `editor.can()` no toma argumentos: devuelve un objeto con una función
 * por comando, y solo con los que están registrados. Es el predicado de
 * `ToolbarItem.isAvailable`, así que quien lo usa **sí sabe** qué atributos espera
 * el comando; aquí no se intenta adivinarlo (ver `isAvailable`).
 */
export function canRunCommand(editor: Editor, command: string): boolean {
	const comandos = editor.can() as unknown as Record<string, (() => boolean) | undefined>;
	return comandos[command]?.() ?? false;
}

/** Ejecuta un comando por nombre. El `focus()` es lo que deja el cursor donde estaba. */
export function runCommand(editor: Editor, command: string): void {
	const cadena = editor.chain().focus() as unknown as Record<
		string,
		(() => { run: () => boolean }) | undefined
	>;
	cadena[command]?.().run();
}
