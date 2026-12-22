import type { z } from 'zod';

/** Versión del descriptor de UI/protocolo propio de FlexiCMS (R3.3/R3.6). */
export const AI_API_VERSION = 1 as const;
export type AiApiVersion = typeof AI_API_VERSION;

/** Superficies soportadas del asistente. */
export type AiAssistantSurface = 'admin' | 'site';
export type AiScope = AiAssistantSurface;

/**
 * Descriptor serializable que el plugin escribe en `admin.chat` (R3.3).
 * Solo datos de presentación/endpoint: nunca proveedor, modelo, tools, prompts
 * ni secretos.
 */
export interface AdminChatDescriptor {
	apiVersion: AiApiVersion;
	/** Ruta relativa al origen del Admin, p. ej. `/api/admin/ai/chat`. */
	endpoint: string;
	suggestions?: string[];
}

/** Límites por asistente (R3.1/R6.2). */
export interface AiAssistantLimits {
	maxSteps?: number;
	requestsPerMinute?: number;
	maxInputChars?: number;
}

/** Opciones de historial por asistente (R9.1); `enabled` por defecto `false`. */
export interface AiHistoryOptions {
	enabled?: boolean;
	retentionDays?: number;
	visibility?: 'own';
}

/** UI específica de la superficie `admin` (R3.1). */
export interface AiAdminUiOptions {
	suggestions?: string[];
	/** `false` desactiva el descriptor `admin.chat` y el chat del Admin. */
	enabled?: boolean;
}

/**
 * Contrato isomorfo de una tool. Las server tools (`defineTool` en
 * `@flexicms/ai/server`) y las client tools (`defineClientTool`) comparten
 * nombre, descripción, input Zod y scope.
 */
export interface AiToolDefinition<Input extends z.ZodType = z.ZodType> {
	name: string;
	description: string;
	input: Input;
	scope: AiScope;
}

/** Definición de una client tool (R4.4): no tiene `execute` en servidor. */
export interface AiClientToolDefinition<Input extends z.ZodType = z.ZodType>
	extends AiToolDefinition<Input> {
	readonly kind: 'client';
}

export interface DefineClientToolOptions<Input extends z.ZodType = z.ZodType> {
	name: string;
	description: string;
	input: Input;
	scope: AiScope;
}

/** Bloque permitido en un campo `blocks`, con sus campos editables (R13.2). */
export interface AiBlockContext {
	slug: string;
	label?: string;
	fields: AiFieldContext[];
}

/** Opción permitida de un campo `select`/`radio` (R13.2). */
export interface AiFieldOption {
	value: string;
	label?: string;
}

/** Resumen compacto de un campo editable del formulario abierto (R13.1/R13.2). */
export interface AiFieldContext {
	path: string;
	label?: string;
	type: string;
	localized?: boolean;
	hasMany?: boolean;
	/** Opciones permitidas en campos `select`/`radio`. */
	options?: AiFieldOption[];
	/** Solo en campos `blocks`: bloques permitidos y sus campos. */
	blocks?: AiBlockContext[];
}

/** Referencia a un campo del formulario con su valor resuelto al enviar (R13.2). */
export interface AiFieldReference {
	path: string;
	label?: string;
	fieldType?: string;
	value?: unknown;
}

/** Contexto de conversación permitido en el body del endpoint (R5.3). */
export interface AiChatContext {
	collection?: string;
	docId?: string;
	global?: string;
	locale?: string;
	url?: string;
	/** `true` cuando hay un DocForm/GlobalView montado en el Admin (R4.10). */
	formMounted?: boolean;
	/** Esquema compacto de campos del formulario montado (R13.2). */
	fields?: AiFieldContext[];
	/** Campo enfocado actualmente en el formulario, con su valor del draft (R13.2). */
	activeField?: AiFieldReference;
	/** Campos referenciados explícitamente en el chat, con valor del draft (R13.2). */
	fieldRefs?: AiFieldReference[];
}

/** Body del endpoint de chat (R5.3). */
export interface AiChatRequestBody {
	id?: string;
	messages: unknown[];
	context?: AiChatContext;
}

const TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TOOL_NAME_ADMIN_PREFIX = 'admin_';
const TOOL_NAME_CONTENT_PREFIX = 'content_';

/** Valida y devuelve el nombre de tool; lanza con prefijo del paquete. */
export function validateToolName(name: unknown): string {
	if (typeof name !== 'string' || !TOOL_NAME_PATTERN.test(name)) {
		throw new Error(
			`[flexicms:ai] Nombre de tool inválido: ${String(name)} (usa 1–64 caracteres [A-Za-z0-9_-])`,
		);
	}
	return name;
}

export function isReservedToolName(name: string): boolean {
	return name.startsWith(TOOL_NAME_ADMIN_PREFIX) || name.startsWith(TOOL_NAME_CONTENT_PREFIX);
}

export function validateToolDescription(description: unknown): string {
	if (typeof description !== 'string' || description.trim() === '') {
		throw new Error('[flexicms:ai] La descripción de la tool es obligatoria');
	}
	return description;
}

export function validateToolScope(scope: unknown): AiScope {
	if (scope !== 'admin' && scope !== 'site') {
		throw new Error(
			`[flexicms:ai] scope inválido: ${String(scope)} (esperado 'admin' o 'site')`,
		);
	}
	return scope;
}

export function isZodSchema(value: unknown): value is z.ZodType {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as { safeParse?: unknown }).safeParse === 'function'
	);
}

export function validateToolInputSchema(input: unknown): z.ZodType {
	if (!isZodSchema(input)) {
		throw new Error('[flexicms:ai] input de la tool debe ser un schema Zod');
	}
	return input;
}

/**
 * Comprueba que el scope de una tool encaja con el perfil del asistente
 * (R4.6): una tool `admin` no puede ir en `assistants.site` ni viceversa.
 */
export function assertToolScopeCompatibility(
	tool: Pick<AiToolDefinition, 'name' | 'scope'>,
	assistant: AiAssistantSurface,
): void {
	if (tool.scope !== assistant) {
		throw new Error(
			`[flexicms:ai] La tool '${tool.name}' tiene scope '${tool.scope}' y no es compatible con assistants.${assistant}`,
		);
	}
}

/**
 * Declara una client tool isomorfa (R4.4). El servidor anuncia la definición
 * al modelo; el host registra el handler en `createFlexiChat`.
 */
export function defineClientTool<Input extends z.ZodType>(
	options: DefineClientToolOptions<Input>,
	internal?: { allowReserved?: boolean },
): AiClientToolDefinition<Input> {
	if (typeof options !== 'object' || options === null) {
		throw new Error('[flexicms:ai] defineClientTool requiere un objeto de opciones');
	}
	const name = validateToolName(options.name);
	const description = validateToolDescription(options.description);
	const input = validateToolInputSchema(options.input) as Input;
	const scope = validateToolScope(options.scope);
	if (isReservedToolName(name) && internal?.allowReserved !== true) {
		throw new Error(
			`[flexicms:ai] El nombre '${name}' está reservado para tools built-in de FlexiCMS`,
		);
	}
	return Object.freeze({
		kind: 'client' as const,
		name,
		description,
		input,
		scope,
	});
}

/** Comprueba si un descriptor `admin.chat` es compatible con esta versión. */
export function isCompatibleAdminChatDescriptor(
	value: unknown,
): value is AdminChatDescriptor {
	if (typeof value !== 'object' || value === null) return false;
	const candidate = value as Partial<AdminChatDescriptor>;
	if (candidate.apiVersion !== AI_API_VERSION) return false;
	if (typeof candidate.endpoint !== 'string' || candidate.endpoint.trim() === '') {
		return false;
	}
	if (candidate.suggestions !== undefined) {
		if (
			!Array.isArray(candidate.suggestions) ||
			candidate.suggestions.some((item) => typeof item !== 'string')
		) {
			return false;
		}
	}
	return true;
}

export function assertValidAdminChatDescriptor(value: unknown): AdminChatDescriptor {
	if (!isCompatibleAdminChatDescriptor(value)) {
		throw new Error(
			'[flexicms:ai] Descriptor admin.chat inválido (requiere apiVersion: 1 y endpoint no vacío)',
		);
	}
	return value;
}

/** Normaliza un endpoint relativo al origen (`/api/...`). */
export function normalizeAiEndpoint(path: string, option = 'endpoint'): string {
	if (
		typeof path !== 'string' ||
		!path.startsWith('/') ||
		path.includes('?') ||
		path.includes('#') ||
		path.includes('\\') ||
		path.startsWith('//')
	) {
		throw new Error(
			`[flexicms:ai] ${option} debe ser una ruta relativa que empiece con '/'`,
		);
	}
	const normalized = `/${path.split('/').filter(Boolean).join('/')}`;
	if (normalized === '/') {
		throw new Error(`[flexicms:ai] ${option} no puede ser la ruta raíz`);
	}
	return normalized;
}

/** Defaults de V1 confirmados en la spec (Contexto 13/R6.2). */
export const AI_DEFAULTS = {
	maxSteps: 6,
	requestsPerMinute: 20,
	maxInputChars: 4000,
	toolResultMaxChars: 8000,
	historyRetentionDays: 90,
	contentLimit: 10,
	contentMaxLimit: 20,
	contentMaxDepth: 2,
	contentDefaultDepth: 0,
	maxChanges: 50,
	/** Límites del contexto de campo (R13.2). */
	maxContextFields: 200,
	maxFieldRefs: 10,
	maxFieldRefChars: 2000,
	maxFieldOptions: 100,
	maxFieldReadPaths: 10,
} as const;

/**
 * Serializa un valor de campo a texto compacto y acotado para el contexto del
 * modelo (R13.2). Los strings se conservan tal cual; objetos/arrays se
 * serializan a JSON; el resultado se trunca a `maxChars` con elipsis.
 */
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
	const limit = Math.max(0, maxChars - 1);
	return `${text.slice(0, limit)}…`;
}

export interface ResolvedAiLimits {
	maxSteps: number;
	requestsPerMinute: number;
	maxInputChars: number;
}

export function resolveAiLimits(limits?: AiAssistantLimits): ResolvedAiLimits {
	const resolve = (value: unknown, fallback: number, name: string): number => {
		if (value === undefined) return fallback;
		if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
			throw new Error(`[flexicms:ai] limits.${name} debe ser un número positivo`);
		}
		return value;
	};
	return {
		maxSteps: resolve(limits?.maxSteps, AI_DEFAULTS.maxSteps, 'maxSteps'),
		requestsPerMinute: resolve(
			limits?.requestsPerMinute,
			AI_DEFAULTS.requestsPerMinute,
			'requestsPerMinute',
		),
		maxInputChars: resolve(
			limits?.maxInputChars,
			AI_DEFAULTS.maxInputChars,
			'maxInputChars',
		),
	};
}
