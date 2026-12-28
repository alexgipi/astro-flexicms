/** Versión del descriptor de UI del chat de Admin. */
export const AI_API_VERSION = 1 as const;
export type AiApiVersion = typeof AI_API_VERSION;

/** Mapa `nombre de tool -> referencia de componente` para widgets de tools. */
export type AdminChatToolWidgets = Record<string, string>;

/** Capacidades anunciadas por el host/servidor para `admin.chat`. */
export interface AdminChatCapabilities {
	/** El host Admin soporta client tools (`onToolCall`/`addToolOutput`). */
	clientTools?: boolean;
	/** El host Admin envía contexto validado de formulario/vista. */
	adminContext?: boolean;
}

/** Descriptor serializable que el plugin escribe en `admin.chat`. */
export interface AdminChatDescriptor {
	apiVersion: AiApiVersion;
	/** Ruta relativa al origen del Admin, p. ej. `/api/admin/ai/chat`. */
	endpoint: string;
	/** Widgets opcionales por tool; las claves son el nombre de la tool. */
	toolWidgets?: AdminChatToolWidgets;
	/** Widgets por defecto desactivados con `toolWidgets.<tool>: false`. */
	disabledToolWidgets?: string[];
	/** Capacidades del protocolo cliente/contexto Admin. */
	capabilities?: AdminChatCapabilities;
}

function isValidToolWidgets(value: unknown): value is AdminChatToolWidgets {
	if (value === undefined) return true;
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	return Object.entries(value).every(
		([toolName, ref]) =>
			toolName.trim() !== '' && typeof ref === 'string' && ref.trim() !== '',
	);
}

function isValidDisabledToolWidgets(value: unknown): value is string[] {
	if (value === undefined) return true;
	if (!Array.isArray(value)) return false;
	const seen = new Set<string>();
	for (const item of value) {
		if (typeof item !== 'string' || item.trim() === '' || seen.has(item)) return false;
		seen.add(item);
	}
	return true;
}

function isValidCapabilities(value: unknown): value is AdminChatCapabilities {
	if (value === undefined) return true;
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	for (const [key, flag] of Object.entries(value as Record<string, unknown>)) {
		if (key !== 'clientTools' && key !== 'adminContext') return false;
		if (typeof flag !== 'boolean') return false;
	}
	return true;
}

export function isCompatibleAdminChatDescriptor(
	value: unknown,
): value is AdminChatDescriptor {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const record = value as Record<string, unknown>;
	return (
		record.apiVersion === AI_API_VERSION &&
		typeof record.endpoint === 'string' &&
		record.endpoint.trim() !== '' &&
		isValidToolWidgets(record.toolWidgets) &&
		isValidDisabledToolWidgets(record.disabledToolWidgets) &&
		isValidCapabilities(record.capabilities)
	);
}

/** Opción permitida de un campo `select`/`radio` (contexto de formulario Admin). */
export interface AiFieldOption {
	value: string;
	label?: string;
}

/** Contexto compacto de un campo editable del formulario abierto. */
export interface AiFieldContext {
	/** Nombre/ruta punteada del campo (p. ej. `title` o `seo.title`). */
	name: string;
	label?: string;
	type: string;
	localized?: boolean;
	hasMany?: boolean;
	/** Colección(s) destino de campos `relationship`/`upload`. */
	relationTo?: string | string[];
	options?: AiFieldOption[];
	blocks?: AiBlockContext[];
}

export interface AiBlockContext {
	slug: string;
	label?: string;
	fields: AiFieldContext[];
}

export interface AiFieldReference {
	path: string;
	label?: string;
	fieldType?: string;
	value?: unknown;
}

/** Contexto de vista/chat Admin (validado en servidor como dato no confiable). */
export interface AiChatContext {
	collection?: string;
	docId?: string;
	global?: string;
	locale?: string;
	/** Códigos de locale de contenido disponibles en el Admin (p. ej. `['en', 'es']`). */
	locales?: string[];
	defaultLocale?: string;
	url?: string;
	formMounted?: boolean;
	viewContext?: boolean;
	previewAvailable?: boolean;
	navigation?: boolean;
	mode?: 'create' | 'edit' | 'list';
	filters?: string;
	sort?: string;
	dirty?: boolean;
	fields?: AiFieldContext[];
	activeField?: AiFieldReference;
	fieldRefs?: AiFieldReference[];
}

/** Defaults/limits compartidos de contexto de formulario Admin. */
export const AI_DEFAULTS = {
	maxContextFields: 200,
	maxFieldRefs: 10,
	maxFieldRefChars: 2000,
	maxFieldOptions: 100,
	maxFieldReadPaths: 10,
	maxChanges: 20,
} as const;

/** Serializa un valor de campo a texto compacto y acotado para el modelo. */
export function serializeAiFieldValue(
	value: unknown,
	maxChars: number = AI_DEFAULTS.maxFieldRefChars,
): string | undefined {
	if (value === undefined) return undefined;
	let text: string;
	if (typeof value === 'string') text = value;
	else if (value === null) text = 'null';
	else if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
	else {
		try {
			text = JSON.stringify(value) ?? String(value);
		} catch {
			text = String(value);
		}
	}
	if (text.length <= maxChars) return text;
	return `${text.slice(0, Math.max(0, maxChars - 1))}…`;
}
