/**
 * Contrato de configuración del editor `richText` (R5.7–R5.10), sin Tiptap en
 * runtime: lo comparten el servidor (`defineConfig` / validación), la meta del
 * Admin y el paquete del navegador.
 */
import type { Editor } from '@tiptap/core';

import { RICH_TEXT_MARKS, RICH_TEXT_NODES } from './doc';

/** Features configurables: exactamente el vocabulario persistido de R2.3 menos lo estructural. */
export const RICH_TEXT_FEATURES = [
	...(RICH_TEXT_MARKS as readonly string[]),
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'blockquote',
	'bulletList',
	'orderedList',
	'codeBlock',
	'horizontalRule',
	'hardBreak',
] as const;

export type FeatureId = (typeof RICH_TEXT_FEATURES)[number];

export type RichTextFeatures = 'default' | FeatureId[];

/** Controles built-in que no son features: azúcar de UI y estructurales. */
export const RICH_TEXT_EXTRA_CONTROLS = [
	'paragraph',
	'headings',
	'lists',
	'undo',
	'redo',
] as const;

/** IDs de control built-in válidos en `toolbar`/`bubbleMenu` (los features sin botón no lo son). */
export const RICH_TEXT_CONTROL_IDS = [
	'bold',
	'italic',
	'underline',
	'strike',
	'code',
	'link',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'blockquote',
	'bulletList',
	'orderedList',
	'codeBlock',
	'horizontalRule',
	'paragraph',
	'headings',
	'lists',
	'undo',
	'redo',
] as const;

export type BuiltinControlId = (typeof RICH_TEXT_CONTROL_IDS)[number];

/** Controles admitidos en el bubble menu (R5.8). */
export const RICH_TEXT_INLINE_CONTROLS = ['bold', 'italic', 'underline', 'strike', 'code', 'link'] as const;

export type InlineControlId = (typeof RICH_TEXT_INLINE_CONTROLS)[number];

/** Comandos conocidos por el contrato de config (para rechazar typos en `defineConfig`). */
export const RICH_TEXT_KNOWN_COMMANDS = [
	'setParagraph',
	'toggleBold',
	'toggleItalic',
	'toggleUnderline',
	'toggleStrike',
	'toggleCode',
	'toggleH1',
	'toggleH2',
	'toggleH3',
	'toggleH4',
	'toggleH5',
	'toggleH6',
	'toggleBlockquote',
	'toggleBulletList',
	'toggleOrderedList',
	'toggleCodeBlock',
	'setHorizontalRule',
	'toggleLink',
	'undo',
	'redo',
] as const;

export const INLINE_COMMANDS = new Set<string>([
	'toggleBold',
	'toggleItalic',
	'toggleUnderline',
	'toggleStrike',
	'toggleCode',
	'toggleLink',
]);

export type ToolbarItemKind = 'toggle' | 'separator';

/**
 * Control declarativo. En `editor` (config) no se admite ninguna función: los
 * callbacks `isActive`/`isAvailable` solo existen en la prop `toolbar` del
 * componente, no en el JSON que viaja al Admin.
 */
export interface ToolbarItem {
	id: string;
	label: string;
	/** Nombre del comando de Tiptap, tal cual está en `editor.commands`. */
	command: string;
	options?: Record<string, unknown>;
	kind?: ToolbarItemKind;
	/** Override de icono inline (SVG string), R5.9. */
	icon?: string;
	isActive?: (editor: Editor) => boolean;
	isAvailable?: (editor: Editor) => boolean;
}

export interface RichTextDropdown {
	type: 'dropdown';
	id: string;
	label?: string;
	items: Array<string | ToolbarItem>;
	icon?: string;
}

export type RichTextControl = string | RichTextDropdown | ToolbarItem;

export type RichTextControlGroup = RichTextControl[];

export type ToolbarMode = 'default' | 'minimal' | 'none';

/** Toolbar: preset, lista plana (un grupo) o array de grupos. */
export type RichTextToolbar =
	| ToolbarMode
	| false
	| RichTextControl[]
	| RichTextControlGroup[];

/** Bubble menu: `false` no lo monta; si no, grupos de controles inline. */
export type RichTextBubbleMenu = false | RichTextControl[] | RichTextControlGroup[];

export interface RichTextEditorConfig {
	features?: RichTextFeatures;
	toolbar?: RichTextToolbar;
	bubbleMenu?: RichTextBubbleMenu;
	icons?: Record<string, string>;
	insertMenu?: boolean;
}

/** Preset del bubble menu por defecto (R2.6/R5.4). */
export const DEFAULT_BUBBLE_MENU: RichTextControlGroup[] = [['bold', 'italic', 'underline', 'link']];

export function resolveFeatures(features: RichTextFeatures | undefined): Set<FeatureId> {
	if (features === undefined || features === 'default') {
		return new Set(RICH_TEXT_FEATURES);
	}
	return new Set(features);
}

/** ¿El ID es una feature del vocabulario? */
export function isFeatureId(id: string): id is FeatureId {
	return (RICH_TEXT_FEATURES as readonly string[]).includes(id);
}

/** ¿El ID es un control built-in con botón/selector? */
export function isControlId(id: string): id is BuiltinControlId {
	return (RICH_TEXT_CONTROL_IDS as readonly string[]).includes(id);
}

export function isInlineControlId(id: string): id is InlineControlId {
	return (RICH_TEXT_INLINE_CONTROLS as readonly string[]).includes(id);
}

/** Un control es grupo si el array contiene arrays (grupos); un array plano es un único grupo. */
export function normalizeControlGroups(controls: unknown): unknown[][] {
	if (!Array.isArray(controls)) return [];
	if (controls.some((entry) => Array.isArray(entry))) {
		return controls.map((entry) => (Array.isArray(entry) ? entry : [entry]));
	}
	return controls.length > 0 ? [controls] : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasFunction(value: unknown): boolean {
	if (typeof value === 'function') return true;
	if (Array.isArray(value)) return value.some(hasFunction);
	if (isRecord(value)) return Object.values(value).some(hasFunction);
	return false;
}

/**
 * Valida `editor` de un campo `richText` en `defineConfig()` (R5.7–R5.10).
 * Devuelve mensajes sin el prefijo de owner; vacío si es válido.
 */
export function validateRichTextEditorConfig(editor: unknown, path: string): string[] {
	if (editor === undefined) return [];
	if (!isRecord(editor)) return [`${path}: 'editor' debe ser un objeto`];
	const errors: string[] = [];

	if (editor.features !== undefined) {
		const features = editor.features;
		if (features !== 'default') {
			if (!Array.isArray(features)) {
				errors.push(`${path}.features: debe ser 'default' o un array de FeatureId`);
			} else {
				for (const feature of features) {
					if (typeof feature !== 'string') {
						errors.push(`${path}.features: cada feature debe ser un string`);
					} else if (!isFeatureId(feature)) {
						errors.push(
							`${path}.features: '${feature}' no es una feature válida (doc, paragraph, text y flexiBlock son estructurales)`,
						);
					}
				}
			}
		}
	}

	const customIconIds = new Set<string>();

	const validateItem = (item: unknown, where: string, inlineOnly: boolean, inDropdown: boolean): void => {
		if (typeof item === 'string') {
			if (!isControlId(item)) {
				errors.push(`${where}: '${item}' no es un control built-in válido`);
				return;
			}
			if (inlineOnly && !isInlineControlId(item)) {
				errors.push(`${where}: '${item}' no es un control inline válido para el bubble menu`);
			}
			if (inDropdown && !isFeatureId(item) && item !== 'paragraph') {
				errors.push(`${where}: '${item}' no es un item válido de dropdown (usa FeatureId o 'paragraph')`);
			}
			return;
		}
		if (!isRecord(item)) {
			errors.push(`${where}: control mal formado`);
			return;
		}
		if (hasFunction(item)) {
			errors.push(`${where}: los controles de config deben ser JSON-serializables (sin funciones)`);
			return;
		}
		if (item.type === 'dropdown') {
			if (inDropdown) {
				errors.push(`${where}: un dropdown no puede contener otro dropdown`);
				return;
			}
			const id = item.id;
			if (typeof id !== 'string' || id.trim() === '') {
				errors.push(`${where}: dropdown requiere un 'id' string no vacío`);
			} else {
				customIconIds.add(id);
			}
			if (item.label !== undefined && typeof item.label !== 'string') {
				errors.push(`${where}: 'label' del dropdown debe ser string`);
			}
			if (item.icon !== undefined && typeof item.icon !== 'string') {
				errors.push(`${where}: 'icon' del dropdown debe ser string (SVG)`);
			}
			if (!Array.isArray(item.items) || item.items.length === 0) {
				errors.push(`${where}: dropdown requiere 'items' (array no vacío)`);
			} else {
				for (let i = 0; i < item.items.length; i += 1) {
					validateItem(item.items[i], `${where}.items[${i}]`, inlineOnly, true);
				}
			}
			return;
		}
		// ToolbarItem declarativo.
		const id = item.id;
		const command = item.command;
		if (typeof id !== 'string' || id.trim() === '') {
			errors.push(`${where}: ToolbarItem requiere 'id' string no vacío`);
		} else {
			customIconIds.add(id);
		}
		if (typeof item.label !== 'string' || item.label.trim() === '') {
			errors.push(`${where}: ToolbarItem requiere 'label' string`);
		}
		if (typeof command !== 'string' || command.trim() === '') {
			errors.push(`${where}: ToolbarItem requiere 'command' string`);
		} else if (!(RICH_TEXT_KNOWN_COMMANDS as readonly string[]).includes(command)) {
			errors.push(`${where}: comando desconocido '${command}'`);
		} else if (inlineOnly && !INLINE_COMMANDS.has(command)) {
			errors.push(`${where}: el comando '${command}' no es inline (no válido en bubbleMenu)`);
		}
		if (item.icon !== undefined && typeof item.icon !== 'string') {
			errors.push(`${where}: 'icon' del control debe ser string (SVG)`);
		}
		if (item.kind !== undefined && item.kind !== 'toggle' && item.kind !== 'separator') {
			errors.push(`${where}: 'kind' debe ser 'toggle' o 'separator'`);
		}
	};

	const validateGroups = (value: unknown, where: string, inlineOnly: boolean): void => {
		if (!Array.isArray(value)) {
			errors.push(`${where}: debe ser un array de controles o grupos`);
			return;
		}
		for (let g = 0; g < value.length; g += 1) {
			const group = value[g];
			if (Array.isArray(group)) {
				for (let i = 0; i < group.length; i += 1) {
					validateItem(group[i], `${where}[${g}][${i}]`, inlineOnly, false);
				}
			} else {
				validateItem(group, `${where}[${g}]`, inlineOnly, false);
			}
		}
	};

	if (editor.toolbar !== undefined) {
		const toolbar = editor.toolbar;
		if (toolbar !== 'default' && toolbar !== 'minimal' && toolbar !== 'none' && toolbar !== false) {
			validateGroups(toolbar, `${path}.toolbar`, false);
		}
	}

	if (editor.bubbleMenu !== undefined && editor.bubbleMenu !== false) {
		validateGroups(editor.bubbleMenu, `${path}.bubbleMenu`, true);
	}

	if (editor.insertMenu !== undefined && typeof editor.insertMenu !== 'boolean') {
		errors.push(`${path}.insertMenu: debe ser boolean`);
	}

	if (editor.icons !== undefined) {
		if (!isRecord(editor.icons)) {
			errors.push(`${path}.icons: debe ser un objeto Record<string, string>`);
		} else {
			// Las claves de icons pueden referirse a controles de cualquier toolbar/bubble,
			// aunque el preset no los liste? No: built-in o ids presentes en `editor`.
			const allowedBuiltin = new Set<string>([
				...(RICH_TEXT_CONTROL_IDS as readonly string[]),
				'addBlock',
				'block',
				'blocks',
			]);
			const allowedCustom = new Set<string>(customIconIds);
			for (const key of collectCustomIds(editor)) allowedCustom.add(key);
			for (const [key, value] of Object.entries(editor.icons)) {
				if (typeof value !== 'string') {
					errors.push(`${path}.icons.${key}: debe ser un string con SVG`);
				}
				if (!allowedBuiltin.has(key) && !allowedCustom.has(key)) {
					errors.push(`${path}.icons.${key}: no corresponde a un control built-in ni a un id de control/dropdown`);
				}
			}
		}
	}

	return errors;
}

/** IDs custom (dropdowns/ToolbarItem) presentes en toolbar/bubbleMenu de un editor. */
function collectCustomIds(editor: Record<string, unknown>): string[] {
	const ids: string[] = [];
	const seen = new Set<unknown>();
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) {
			value.forEach(visit);
			return;
		}
		if (!isRecord(value) || seen.has(value)) return;
		seen.add(value);
		if (value.type === 'dropdown' && typeof value.id === 'string') ids.push(value.id);
		else if (typeof value.id === 'string' && typeof value.command === 'string') ids.push(value.id);
		if (Array.isArray(value.items)) visit(value.items);
	};
	visit(editor.toolbar);
	visit(editor.bubbleMenu);
	return ids;
}

export { RICH_TEXT_NODES, RICH_TEXT_MARKS };
