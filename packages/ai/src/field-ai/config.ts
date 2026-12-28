import type { LanguageModel } from 'ai';
import type {
	BlockConfig,
	Collection,
	CollectionField,
	ConfiguredLabel,
	FlexiCmsConfig,
	Global,
} from '@flexicms/core/flexi/types';
import { resolveBlocks } from '@flexicms/core/flexi/blocks';
import { getCollection, getGlobal } from '@flexicms/core/flexi/config-helpers';
import { formatFieldLabel } from '@flexicms/core/flexi/labels';
import { configLocales } from '@flexicms/core/localization/resolve';
import { FIELD_AI_DESCRIPTOR_SYMBOL } from '@flexicms/core/admin/field-ai-meta';
import {
	BUILTIN_FIELD_AI_ACTIONS,
	BUILTIN_FIELD_AI_IDS,
	isConfiguredLabel,
	normalizeFieldAiInputs,
	validateFieldAiActionId,
	validateFieldAiScopes,
	type BuiltinFieldAiAction,
} from './actions';
import {
	AI_FIELD_AI_LIMITS,
	type FieldAiContextResolver,
	type FieldAiActionDefinition,
	type FieldAiActionDescriptor,
	type FieldAiActionDescriptorMap,
	type FieldAiActionInputField,
	type FieldAiActionOverride,
	type FieldAiContextOptions,
	type FieldAiFieldOptions,
	type FieldAiOptions,
	type FieldAiScope,
} from './types';
import type { AssistantToolSet } from '../server/tool';

const GLOBAL_KEYS = new Set(['enabled', 'model', 'instructions', 'actions', 'tools']);
const FIELD_KEYS = new Set(['enabled', 'model', 'instructions', 'actions', 'context']);
const OVERRIDE_KEYS = new Set(['enabled', 'label', 'description', 'instructions', 'model', 'tools']);
const DEFINITION_KEYS = new Set([
	'label',
	'description',
	'icon',
	'scopes',
	'input',
	'prompt',
	'instructions',
	'model',
	'tools',
	'run',
]);
const BUILTIN_FIELD_TYPES = new Set(['text', 'textarea', 'richText']);
const RICHTEXT_SCOPES: FieldAiScope[] = ['field', 'selection', 'node', 'document'];

function fail(message: string): never {
	throw new Error(`[flexicms:ai] ${message}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface NormalizedFieldAiGlobal {
	/** `fieldAi` estaba presente y no era false/enabled false. */
	enabled: boolean;
	model?: LanguageModel;
	instructions?: string;
	actions: Record<string, boolean | FieldAiActionOverride | FieldAiActionDefinition>;
	tools?: AssistantToolSet;
}

export function normalizeFieldAiGlobalOptions(
	fieldAi: false | FieldAiOptions | undefined,
): NormalizedFieldAiGlobal {
	if (fieldAi === false) return { enabled: false, actions: {} };
	if (fieldAi === undefined) return { enabled: false, actions: {} };
	if (!isPlainObject(fieldAi)) {
		fail('fieldAi debe ser false o un objeto de opciones');
	}
	for (const key of Object.keys(fieldAi)) {
		if (key === 'context') {
			fail("fieldAi no admite 'context'; configura 'context' en el 'ai' del campo");
		}
		if (!GLOBAL_KEYS.has(key)) {
			fail(`fieldAi: opción desconocida '${key}'`);
		}
	}
	if (fieldAi.enabled !== undefined && typeof fieldAi.enabled !== 'boolean') {
		fail('fieldAi.enabled debe ser boolean');
	}
	if (fieldAi.instructions !== undefined && typeof fieldAi.instructions !== 'string') {
		fail('fieldAi.instructions debe ser un string');
	}
	if (fieldAi.actions !== undefined && !isPlainObject(fieldAi.actions)) {
		fail('fieldAi.actions debe ser un objeto por id de acción');
	}
	if (fieldAi.tools !== undefined && !isPlainObject(fieldAi.tools)) {
		fail('fieldAi.tools debe ser un catálogo de tools (objeto)');
	}
	return {
		enabled: fieldAi.enabled !== false,
		...(fieldAi.model !== undefined ? { model: fieldAi.model as LanguageModel } : {}),
		...(typeof fieldAi.instructions === 'string' && fieldAi.instructions.trim() !== ''
			? { instructions: fieldAi.instructions }
			: {}),
		actions: (fieldAi.actions ?? {}) as NormalizedFieldAiGlobal['actions'],
		...(fieldAi.tools !== undefined ? { tools: fieldAi.tools as AssistantToolSet } : {}),
	};
}

export interface CompiledFieldAiAction {
	id: string;
	label: ConfiguredLabel;
	description?: string;
	icon?: string;
	scopes: FieldAiScope[];
	input?: FieldAiActionInputField[];
	kind: 'builtin' | 'custom';
	builtinId?: BuiltinFieldAiAction['id'];
	/** Plantilla de prompt de la acción (built-in por defecto u override/definición). */
	prompt?: string;
	/** Instrucciones de sistema adicionales de una acción custom. */
	instructions?: string;
	model?: LanguageModel;
	tools?: string[] | AssistantToolSet;
	run?: FieldAiActionDefinition['run'];
}

export interface CompiledFieldAiField {
	entityKind: 'collection' | 'global';
	entitySlug: string;
	/** Path de esquema (sin índices numéricos). */
	fieldPath: string;
	name: string;
	type: string;
	label?: ConfiguredLabel;
	localized: boolean;
	field: CollectionField;
	collection?: Collection;
	global?: Global;
	model?: LanguageModel;
	instructions?: string;
	context?: FieldAiContextOptions;
	hasContext: boolean;
	actions: CompiledFieldAiAction[];
	descriptor?: FieldAiActionDescriptorMap;
	/** Bloque contenedor (cuando el campo vive en blocks/richText.blocks). */
	blockSlug?: string;
	/** Contenedor `array`/`blocks`/`richText` dueño del campo anidado. */
	containerPath?: string;
}

export interface CompiledFieldAiRegistry {
	fields: Map<string, CompiledFieldAiField[]>;
	allFields: CompiledFieldAiField[];
	global: NormalizedFieldAiGlobal;
	assistantModel?: LanguageModel;
	fieldAiConfigured: boolean;
	/** Resuelve un campo por entidad + path runtime (con índices). */
	resolve(
		entity: { kind: 'collection' | 'global'; slug: string },
		fieldPath: string,
		hints?: { blockSlug?: string },
	): CompiledFieldAiField | undefined;
}

function fieldAiIsDisabled(
	fieldAi: false | FieldAiOptions | undefined,
	global: NormalizedFieldAiGlobal,
): boolean {
	if (fieldAi === false) return true;
	// `fieldAi` ausente solo desactiva por defecto: los campos con `ai` como
	// objeto siguen siendo opt-in (R1.3).
	return fieldAi !== undefined && !global.enabled;
}

export interface CompileFieldAiArgs {
	config: FlexiCmsConfig;
	fieldAi?: false | FieldAiOptions;
	assistantModel?: LanguageModel;
}

function entityKey(kind: 'collection' | 'global', slug: string): string {
	return `${kind}:${slug}`;
}

/** Normaliza un path runtime: quita índices numéricos de arrays/blocks. */
export function normalizeFieldAiRuntimePath(path: string): string {
	return path
		.split('.')
		.map((segment) => segment.trim())
		.filter((segment) => segment !== '' && !/^\d+$/.test(segment))
		.join('.');
}

function joinPath(base: string, name: string): string {
	return base ? `${base}.${name}` : name;
}

interface CompileContext {
	config: FlexiCmsConfig;
	global: NormalizedFieldAiGlobal;
	assistantModel?: LanguageModel;
	fields: Map<string, CompiledFieldAiField[]>;
	allFields: CompiledFieldAiField[];
	translateLocales: Array<{ code: string; label?: string }>;
}

function validateTools(raw: unknown, location: string): string[] | AssistantToolSet | undefined {
	if (raw === undefined) return undefined;
	if (Array.isArray(raw)) {
		for (const [index, entry] of raw.entries()) {
			if (typeof entry !== 'string' || entry.trim() === '') {
				fail(`${location}.tools[${index}] debe ser un nombre de tool no vacío`);
			}
		}
		return raw.map((entry) => entry.trim());
	}
	if (!isPlainObject(raw)) {
		fail(`${location}.tools debe ser un array de nombres o un ToolSet`);
	}
	return raw as AssistantToolSet;
}

function resolveActionTools(
	raw: unknown,
	location: string,
	catalog: AssistantToolSet | undefined,
): string[] | AssistantToolSet | undefined {
	const tools = validateTools(raw, location);
	if (Array.isArray(tools)) {
		for (const name of tools) {
			if (!catalog || !Object.prototype.hasOwnProperty.call(catalog, name)) {
				fail(`${location}.tools: tool '${name}' no existe en fieldAi.tools`);
			}
		}
	}
	return tools;
}

function resolveContextOption(
	raw: unknown,
	location: string,
): FieldAiContextOptions | undefined {
	if (raw === undefined) return undefined;
	if (raw === false) return false;
	if (typeof raw === 'function') return raw as FieldAiContextOptions;
	if (!isPlainObject(raw)) {
		fail(`${location}.context debe ser false, una función o { mode?, build }`);
	}
	for (const key of Object.keys(raw)) {
		if (key !== 'mode' && key !== 'build') {
			fail(`${location}.context: opción desconocida '${key}'`);
		}
	}
	if (raw.mode !== undefined && raw.mode !== 'extend' && raw.mode !== 'replace') {
		fail(`${location}.context.mode debe ser 'extend' o 'replace'`);
	}
	if (typeof raw.build !== 'function') {
		fail(`${location}.context.build debe ser una función`);
	}
	return {
		...(raw.mode !== undefined ? { mode: raw.mode as 'extend' | 'replace' } : {}),
		build: raw.build as FieldAiContextResolver,
	};
}

function validateFieldAiOptions(
	raw: unknown,
	location: string,
): FieldAiFieldOptions | false | undefined {
	if (raw === undefined) return undefined;
	if (raw === false) return false;
	if (!isPlainObject(raw)) {
		fail(`${location}.ai debe ser false o un objeto de opciones`);
	}
	for (const key of Object.keys(raw)) {
		if (!FIELD_KEYS.has(key)) fail(`${location}.ai: opción desconocida '${key}'`);
	}
	if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
		fail(`${location}.ai.enabled debe ser boolean`);
	}
	if (raw.instructions !== undefined && typeof raw.instructions !== 'string') {
		fail(`${location}.ai.instructions debe ser un string`);
	}
	if (raw.actions !== undefined && !isPlainObject(raw.actions)) {
		fail(`${location}.ai.actions debe ser un objeto por id de acción`);
	}
	const context = resolveContextOption(raw.context, `${location}.ai`);
	return {
		...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
		...(raw.model !== undefined ? { model: raw.model as LanguageModel } : {}),
		...(raw.instructions !== undefined ? { instructions: raw.instructions } : {}),
		actions: (raw.actions ?? {}) as FieldAiFieldOptions['actions'],
		...(context !== undefined ? { context } : {}),
	} as FieldAiFieldOptions;
}

function normalizeCustomDefinition(
	raw: Record<string, unknown>,
	id: string,
	location: string,
	ctx: CompileContext,
): {
	action: CompiledFieldAiAction;
	model?: LanguageModel;
} {
	for (const key of Object.keys(raw)) {
		if (!DEFINITION_KEYS.has(key)) {
			fail(`${location}: opción desconocida '${key}'`);
		}
	}
	if (!isConfiguredLabel(raw.label)) {
		fail(`${location}.label es obligatorio (string o mapa de idiomas)`);
	}
	if (raw.description !== undefined && typeof raw.description !== 'string') {
		fail(`${location}.description debe ser un string`);
	}
	if (raw.icon !== undefined && typeof raw.icon !== 'string') {
		fail(`${location}.icon debe ser un string`);
	}
	if (raw.instructions !== undefined && typeof raw.instructions !== 'string') {
		fail(`${location}.instructions debe ser un string`);
	}
	if (raw.prompt !== undefined && typeof raw.prompt !== 'string') {
		fail(`${location}.prompt debe ser un string`);
	}
	if (raw.run !== undefined && typeof raw.run !== 'function') {
		fail(`${location}.run debe ser una función`);
	}
	if (raw.prompt !== undefined && raw.run !== undefined) {
		fail(`${location}: declara prompt o run, no ambos`);
	}
	if (raw.prompt === undefined && raw.run === undefined) {
		fail(`${location}: requiere prompt o run`);
	}
	const scopes = validateFieldAiScopes(raw.scopes, location);
	const input = normalizeFieldAiInputs(raw.input, location);
	const tools = resolveActionTools(raw.tools, location, ctx.global.tools);
	return {
		action: {
			id,
			label: raw.label,
			...(typeof raw.description === 'string' && raw.description.trim() !== ''
				? { description: raw.description }
				: {}),
			...(typeof raw.icon === 'string' && raw.icon.trim() !== '' ? { icon: raw.icon } : {}),
			scopes,
			...(input ? { input } : {}),
			kind: 'custom',
			...(typeof raw.instructions === 'string' && raw.instructions.trim() !== ''
				? { instructions: raw.instructions }
				: {}),
			...(raw.prompt !== undefined ? { prompt: raw.prompt as string } : {}),
			...(raw.model !== undefined ? { model: raw.model as LanguageModel } : {}),
			...(tools !== undefined ? { tools } : {}),
			...(typeof raw.run === 'function'
				? { run: raw.run as FieldAiActionDefinition['run'] }
				: {}),
		},
		...(raw.model !== undefined ? { model: raw.model as LanguageModel } : {}),
	};
}

function applyOverride(
	action: CompiledFieldAiAction,
	raw: Record<string, unknown>,
	location: string,
	ctx: CompileContext,
): CompiledFieldAiAction {
	for (const key of Object.keys(raw)) {
		if (!OVERRIDE_KEYS.has(key)) {
			if (key === 'prompt' || key === 'run' || key === 'scopes' || key === 'input') {
				fail(
					`${location}: '${key}' no está permitido al sobrescribir la acción '${action.id}'`,
				);
			}
			fail(`${location}: opción desconocida '${key}'`);
		}
	}
	if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
		fail(`${location}.enabled debe ser boolean`);
	}
	if (raw.label !== undefined && !isConfiguredLabel(raw.label)) {
		fail(`${location}.label debe ser un string no vacío o un mapa de idiomas`);
	}
	if (raw.description !== undefined && typeof raw.description !== 'string') {
		fail(`${location}.description debe ser un string`);
	}
	if (raw.instructions !== undefined && typeof raw.instructions !== 'string') {
		fail(`${location}.instructions debe ser un string`);
	}
	const tools = resolveActionTools(raw.tools, location, ctx.global.tools);
	return {
		...action,
		...(raw.label !== undefined ? { label: raw.label as ConfiguredLabel } : {}),
		...(raw.description !== undefined ? { description: raw.description as string } : {}),
		...(raw.instructions !== undefined
			? { prompt: raw.instructions as string }
			: {}),
		...(raw.model !== undefined ? { model: raw.model as LanguageModel } : {}),
		...(tools !== undefined ? { tools } : {}),
	};
}

function builtinToCompiled(
	builtin: BuiltinFieldAiAction,
	ctx: CompileContext,
): CompiledFieldAiAction {
	const input = normalizeFieldAiInputs(builtin.input, `fieldAi.actions.${builtin.id}`, {
		...(builtin.id === 'translate' ? { translateLocales: ctx.translateLocales } : {}),
	});
	return {
		id: builtin.id,
		label: builtin.label,
		description: builtin.description,
		scopes: builtin.scopes,
		...(input ? { input } : {}),
		kind: 'builtin',
		builtinId: builtin.id,
		prompt: builtin.instructions,
	};
}

function builtinAllowedForType(
	builtin: BuiltinFieldAiAction,
	fieldType: string,
): FieldAiScope[] | null {
	if (builtin.richTextOnly) {
		return fieldType === 'richText' ? builtin.scopes : null;
	}
	if (fieldType === 'richText') return builtin.scopes;
	return builtin.textScopes;
}

function resolveFieldActions(args: {
	fieldType: string;
	fieldOptions: FieldAiFieldOptions | undefined;
	fieldPath: string;
	location: string;
	ctx: CompileContext;
}): CompiledFieldAiAction[] {
	const { fieldType, fieldOptions, fieldPath, location, ctx } = args;
	const isRichText = fieldType === 'richText';
	const actions = new Map<string, CompiledFieldAiAction>();

	// 1. Built-ins defaults for field type.
	for (const builtin of BUILTIN_FIELD_AI_ACTIONS) {
		const scopes = builtinAllowedForType(builtin, fieldType);
		if (!scopes || scopes.length === 0) continue;
		const compiled = builtinToCompiled(builtin, ctx);
		compiled.scopes = scopes;
		actions.set(compiled.id, compiled);
	}

	const applyLayer = (
		layer: Record<string, unknown> | undefined,
		layerName: 'fieldAi' | 'field',
	): void => {
		if (!layer) return;
		for (const [id, entry] of Object.entries(layer)) {
			const actionLocation =
				layerName === 'fieldAi'
					? `fieldAi.actions.${id}`
					: `${location}.ai.actions.${id}`;
			const isBuiltin = BUILTIN_FIELD_AI_IDS.has(id);
			const existing = actions.get(id);
			if (!validateFieldAiActionId(id) && !isBuiltin) {
				fail(`${actionLocation}: id de acción inválido`);
			}
			if (entry === false) {
				if (isBuiltin || existing) actions.delete(id);
				continue;
			}
			if (entry === true) {
				if (isBuiltin) {
					if (!existing) {
						const builtin = BUILTIN_FIELD_AI_ACTIONS.find((item) => item.id === id)!;
						const scopes = builtinAllowedForType(builtin, fieldType);
						if (!scopes || scopes.length === 0) {
							fail(`${actionLocation}: la acción '${id}' no está soportada en este tipo de campo`);
						}
						const compiled = builtinToCompiled(builtin, ctx);
						compiled.scopes = scopes;
						actions.set(id, compiled);
					}
					continue;
				}
				if (!existing) {
					fail(`${actionLocation}: la acción custom '${id}' no está definida`);
				}
				continue;
			}
			if (!isPlainObject(entry)) {
				fail(`${actionLocation} debe ser boolean, un override o una definición`);
			}
			const hasDefinitionKeys =
				'prompt' in entry || 'run' in entry || 'scopes' in entry || 'label' in entry;
			if (isBuiltin) {
				if ('prompt' in entry || 'run' in entry || 'scopes' in entry) {
					fail(
						`${actionLocation}: el id '${id}' está reservado para una acción built-in; solo se permite sobrescribir sus propiedades`,
					);
				}
				if (entry.label !== undefined && !isConfiguredLabel(entry.label)) {
					fail(`${actionLocation}.label inválido`);
				}
				const base = existing ?? builtinToCompiled(
					BUILTIN_FIELD_AI_ACTIONS.find((item) => item.id === id)!,
					ctx,
				);
				const scopes = builtinAllowedForType(
					BUILTIN_FIELD_AI_ACTIONS.find((item) => item.id === id)!,
					fieldType,
				);
				if (!scopes || scopes.length === 0) {
					fail(`${actionLocation}: la acción '${id}' no está soportada en este tipo de campo`);
				}
				const merged = applyOverride(
					{ ...base, scopes },
					entry,
					actionLocation,
					ctx,
				);
				if ((entry as { enabled?: unknown }).enabled === false) actions.delete(id);
				else actions.set(id, merged);
				continue;
			}
			if (existing) {
				if (hasDefinitionKeys) {
					fail(
						`${actionLocation}: el id custom '${id}' ya existe; usa un override sin prompt/run/scopes o desactívalo con false`,
					);
				}
				actions.set(id, applyOverride(existing, entry, actionLocation, ctx));
				continue;
			}
			if (layerName === 'field' && !hasDefinitionKeys) {
				fail(
					`${actionLocation}: la acción custom '${id}' no existe; declara una definición (prompt o run) o desactívala con false`,
				);
			}
			if (!('label' in entry) || !('scopes' in entry)) {
				fail(`${actionLocation}: una definición custom requiere label, scopes y prompt o run`);
			}
			const { action } = normalizeCustomDefinition(entry, id, actionLocation, ctx);
			// Validar scopes soportados por el tipo del campo.
			for (const scope of action.scopes) {
				if (!isRichText && scope !== 'field') {
					fail(
						`${actionLocation}.scopes: el scope '${scope}' solo está soportado en campos richText`,
					);
				}
				if (isRichText && !RICHTEXT_SCOPES.includes(scope)) {
					fail(`${actionLocation}.scopes: scope no soportado '${scope}'`);
				}
			}
			actions.set(id, action);
		}
	};

	applyLayer(ctx.global.actions, 'fieldAi');
	applyLayer(fieldOptions?.actions, 'field');

	// Orden: built-ins en el orden canónico; luego custom en orden de declaración.
	const builtinOrder = new Map(
		BUILTIN_FIELD_AI_ACTIONS.map((item, index) => [item.id as string, index] as const),
	);
	const entries = [...actions.values()];
	const builtins = entries
		.filter((action) => builtinOrder.has(action.id))
		.sort((a, b) => (builtinOrder.get(a.id) ?? 0) - (builtinOrder.get(b.id) ?? 0));
	const customs = entries.filter((action) => !builtinOrder.has(action.id));
	const ordered = [...builtins, ...customs];
	if (ordered.length > AI_FIELD_AI_LIMITS.maxActionsPerField) {
		fail(
			`${location}: no puede tener más de ${AI_FIELD_AI_LIMITS.maxActionsPerField} acciones disponibles`,
		);
	}
	return ordered;
}

function actionDescriptor(action: CompiledFieldAiAction): FieldAiActionDescriptor {
	return {
		id: action.id,
		label: action.label,
		...(action.description !== undefined ? { description: action.description } : {}),
		...(action.icon !== undefined ? { icon: action.icon } : {}),
		scopes: [...action.scopes],
		...(action.input
			? {
					input: action.input.map((input) => ({
						name: input.name,
						type: input.type,
						label: input.label,
						...(input.required ? { required: true } : {}),
						...(input.placeholder !== undefined ? { placeholder: input.placeholder } : {}),
						...(input.options
							? {
									options: input.options.map((option) => ({
										label: option.label,
										value: option.value,
									})),
								}
							: {}),
						...(input.defaultValue !== undefined
							? { defaultValue: input.defaultValue }
							: {}),
					})),
				}
			: {}),
	};
}

function attachDescriptor(field: CollectionField, descriptor: FieldAiActionDescriptorMap | undefined): void {
	const target = field as unknown as Record<symbol, unknown>;
	if (descriptor && descriptor.actions.length > 0) {
		Object.defineProperty(field, FIELD_AI_DESCRIPTOR_SYMBOL, {
			value: descriptor,
			enumerable: false,
			configurable: true,
			writable: true,
		});
	} else if (Object.prototype.hasOwnProperty.call(target, FIELD_AI_DESCRIPTOR_SYMBOL)) {
		try {
			delete target[FIELD_AI_DESCRIPTOR_SYMBOL];
		} catch {
			// object no configurable: se ignora
		}
	}
}

function registerCompiledField(
	ctx: CompileContext,
	compiled: CompiledFieldAiField,
): void {
	const key = `${entityKey(compiled.entityKind, compiled.entitySlug)}\u0000${compiled.fieldPath}`;
	const list = ctx.fields.get(key) ?? [];
	list.push(compiled);
	ctx.fields.set(key, list);
	ctx.allFields.push(compiled);
	attachDescriptor(compiled.field, compiled.descriptor);
}

interface WalkArgs {
	entityKind: 'collection' | 'global';
	entitySlug: string;
	ownerName: string;
	collection?: Collection;
	global?: Global;
	fields: readonly CollectionField[];
	basePath: string;
	inheritedLocalized: boolean;
	containerPath?: string;
	containerSlug?: string;
}

function compileField(
	ctx: CompileContext,
	field: CollectionField,
	args: {
		entityKind: 'collection' | 'global';
		entitySlug: string;
		ownerName: string;
		collection?: Collection;
		global?: Global;
		fieldPath: string;
		inheritedLocalized: boolean;
		containerPath?: string;
		blockSlug?: string;
	},
): { opts: FieldAiFieldOptions | undefined; active: boolean } {
	const fieldPath = args.fieldPath;
	const location = `${args.ownerName}.${fieldPath}`;
	const rawFieldOptions = (field as unknown as { ai?: unknown }).ai;
	const fieldOptions = validateFieldAiOptions(rawFieldOptions, location);
	if (fieldOptions === false) {
		attachDescriptor(field, undefined);
		return { opts: undefined, active: false };
	}
	const type = field.type;
	const hasBuiltinsForType = BUILTIN_FIELD_TYPES.has(type);
	const fieldOptIn = fieldOptions !== undefined;
	const fieldEnabled = fieldOptions?.enabled !== false;
	const active = ctx.global.enabled
		? fieldEnabled && (hasBuiltinsForType || fieldOptIn)
		: fieldOptIn && fieldEnabled;
	if (!active) {
		attachDescriptor(field, undefined);
		return { opts: fieldOptions, active: false };
	}
	const actions = resolveFieldActions({
		fieldType: type,
		fieldOptions,
		fieldPath,
		location,
		ctx,
	});
	if (actions.length === 0) {
		attachDescriptor(field, undefined);
		return { opts: fieldOptions, active: false };
	}
	const fieldModel = fieldOptions?.model;
	const fieldInstructions = fieldOptions?.instructions;
	const fallbackModel = ctx.global.model ?? ctx.assistantModel;
	const model = fieldModel ?? fallbackModel;
	const resolvedActions: CompiledFieldAiAction[] = actions.map((action) => {
		const modelBased =
			action.kind === 'builtin' || action.prompt !== undefined || action.instructions !== undefined;
		const actionModel = fieldModel ?? action.model ?? ctx.global.model ?? ctx.assistantModel;
		if (modelBased && !actionModel) {
			fail(
				`${location}: la acción '${action.id}' requiere un modelo; configura field.ai.model, la acción, fieldAi.model o assistants.admin.model`,
			);
		}
		return {
			...action,
			...(actionModel !== undefined ? { model: actionModel } : {}),
		};
	});
	const compiled: CompiledFieldAiField = {
		entityKind: args.entityKind,
		entitySlug: args.entitySlug,
		fieldPath,
		name: (field as { name?: string }).name ?? '',
		type,
		...(field.label !== undefined ? { label: field.label as ConfiguredLabel } : {}),
		localized: args.inheritedLocalized || (field as { localized?: boolean }).localized === true,
		field,
		...(args.collection ? { collection: args.collection } : {}),
		...(args.global ? { global: args.global } : {}),
		...(model !== undefined ? { model } : {}),
		...(typeof fieldInstructions === 'string' && fieldInstructions.trim() !== ''
			? { instructions: fieldInstructions }
			: {}),
		...(fieldOptions?.context !== undefined ? { context: fieldOptions.context } : {}),
		hasContext: fieldOptions?.context !== false,
		actions: resolvedActions,
		descriptor: {
			actions: resolvedActions.map(actionDescriptor),
		},
		...(args.blockSlug !== undefined ? { blockSlug: args.blockSlug } : {}),
		...(args.containerPath !== undefined ? { containerPath: args.containerPath } : {}),
	};
	registerCompiledField(ctx, compiled);
	return { opts: fieldOptions, active: true };
}

function walkFields(ctx: CompileContext, args: WalkArgs): void {
	const {
		entityKind,
		entitySlug,
		ownerName,
		collection,
		global,
		fields,
		basePath,
		inheritedLocalized,
		containerPath,
		containerSlug,
	} = args;
	for (const field of fields) {
		const type = field.type;
		const name = typeof (field as { name?: string }).name === 'string'
			? ((field as { name?: string }).name as string)
			: '';
		const isTransparent =
			type === 'row' ||
			type === 'collapsible' ||
			(type === 'group' && !name);
		if (isTransparent) {
			const nested = (field as { fields?: CollectionField[] }).fields ?? [];
			walkFields(ctx, {
				...args,
				fields: nested,
				basePath,
				inheritedLocalized: inheritedLocalized || (field as { localized?: boolean }).localized === true,
			});
			continue;
		}
		if (type === 'tabs') {
			const tabs = (field as { tabs?: Array<{ name?: string; fields?: CollectionField[] }> }).tabs ?? [];
			for (const tab of tabs) {
				const tabPath = tab.name ? joinPath(basePath, tab.name) : basePath;
				walkFields(ctx, {
					...args,
					fields: tab.fields ?? [],
					basePath: tabPath,
					inheritedLocalized: inheritedLocalized || (field as { localized?: boolean }).localized === true,
				});
			}
			continue;
		}
		const fieldPath = name ? joinPath(basePath, name) : basePath;
		const location = `${ownerName}.${fieldPath || type}`;
		const fieldOptionsRaw = (field as unknown as { ai?: unknown }).ai;
		const fieldOptions = validateFieldAiOptions(fieldOptionsRaw, location);
		const localized = inheritedLocalized || (field as { localized?: boolean }).localized === true;
		const shouldCompile = fieldOptions !== false;
		if (shouldCompile) {
			compileField(ctx, field, {
				entityKind,
				entitySlug,
				ownerName,
				collection,
				global,
				fieldPath,
				inheritedLocalized,
				...(containerPath !== undefined ? { containerPath } : {}),
				...(containerSlug !== undefined ? { blockSlug: containerSlug } : {}),
			});
		} else {
			attachDescriptor(field, undefined);
		}
		if (type === 'group' || type === 'array') {
			const nested = (field as { fields?: CollectionField[] }).fields ?? [];
			walkFields(ctx, {
				...args,
				fields: nested,
				basePath: fieldPath,
				inheritedLocalized: localized,
				containerPath: fieldPath,
			});
			continue;
		}
		if (type === 'blocks') {
			const blocks: BlockConfig[] = resolveBlocks(field, ctx.config);
			for (const block of blocks) {
				walkFields(ctx, {
					...args,
					fields: block.fields ?? [],
					basePath: fieldPath,
					inheritedLocalized: localized,
					containerPath: fieldPath,
					containerSlug: block.slug,
				});
			}
			continue;
		}
		if (type === 'richText') {
			const blocks: BlockConfig[] = resolveBlocks(field, ctx.config);
			for (const block of blocks) {
				walkFields(ctx, {
					...args,
					fields: block.fields ?? [],
					basePath: joinPath(fieldPath, 'block'),
					inheritedLocalized: localized,
					containerPath: fieldPath,
					containerSlug: block.slug,
				});
			}
		}
	}
}

function createRegistry(
	global: NormalizedFieldAiGlobal,
	assistantModel: LanguageModel | undefined,
	fieldAiConfigured: boolean,
	fields: Map<string, CompiledFieldAiField[]>,
	allFields: CompiledFieldAiField[],
): CompiledFieldAiRegistry {
	return {
		fields,
		allFields,
		global,
		...(assistantModel !== undefined ? { assistantModel } : {}),
		fieldAiConfigured,
		resolve(entity, fieldPath, hints) {
			const normalized = normalizeFieldAiRuntimePath(fieldPath);
			if (!normalized) return undefined;
			const key = `${entityKey(entity.kind, entity.slug)}\u0000${normalized}`;
			const candidates = fields.get(key);
			if (!candidates || candidates.length === 0) return undefined;
			if (candidates.length === 1) return candidates[0];
			if (hints?.blockSlug) {
				const match = candidates.find((candidate) => candidate.blockSlug === hints.blockSlug);
				if (match) return match;
			}
			return candidates[0];
		},
	};
}

function collectTranslateLocales(config: FlexiCmsConfig): Array<{ code: string; label?: string }> {
	return configLocales(config).map((locale) => ({
		code: locale.code,
		...(typeof locale.label === 'string' ? { label: locale.label } : {}),
	}));
}

/**
 * Valida `fieldAi` global y los `ai` de campo, compila el registro de acciones
 * efectivas por campo y adjunta el descriptor saneado a cada objeto de campo
 * (lo lee `toNestedFieldMeta`). Devuelve `null` cuando la IA en campos está
 * desactivada o no hay assistant Admin configurado.
 */
export function compileFieldAiConfig(
	args: CompileFieldAiArgs,
): CompiledFieldAiRegistry | null {
	const global = normalizeFieldAiGlobalOptions(args.fieldAi);
	if (fieldAiIsDisabled(args.fieldAi, global)) return null;
	const ctx: CompileContext = {
		config: args.config,
		global,
		assistantModel: args.assistantModel,
		fields: new Map(),
		allFields: [],
		translateLocales: collectTranslateLocales(args.config),
	};
	for (const collection of args.config.collections ?? []) {
		walkFields(ctx, {
			entityKind: 'collection',
			entitySlug: collection.slug,
			ownerName: collection.slug,
			collection,
			fields: collection.fields ?? [],
			basePath: '',
			inheritedLocalized: false,
		});
	}
	for (const globalEntity of args.config.globals ?? []) {
		walkFields(ctx, {
			entityKind: 'global',
			entitySlug: globalEntity.slug,
			ownerName: globalEntity.slug,
			global: globalEntity,
			fields: globalEntity.fields ?? [],
			basePath: '',
			inheritedLocalized: false,
		});
	}
	return createRegistry(
		global,
		args.assistantModel,
		args.fieldAi !== undefined && args.fieldAi !== false,
		ctx.fields,
		ctx.allFields,
	);
}

/**
 * Valida la forma de `fieldAi` global y los `ai` de campo sin compilar
 * (usado cuando no hay assistant Admin configurado, R8.1: la IA de campos
 * queda inactiva pero la config no rompe el build).
 */
export function validateFieldAiShapesWithoutModel(
	config: FlexiCmsConfig,
	fieldAi?: false | FieldAiOptions,
): void {
	normalizeFieldAiGlobalOptions(fieldAi);
	const checkFields = (
		fields: readonly CollectionField[],
		ownerName: string,
		basePath: string,
	): void => {
		for (const field of fields) {
			const name = typeof (field as { name?: string }).name === 'string'
				? ((field as { name?: string }).name as string)
				: '';
			const type = field.type;
			if (type === 'row' || type === 'collapsible' || (type === 'group' && !name)) {
				checkFields((field as { fields?: CollectionField[] }).fields ?? [], ownerName, basePath);
				continue;
			}
			if (type === 'tabs') {
				for (const tab of (field as { tabs?: Array<{ name?: string; fields?: CollectionField[] }> }).tabs ?? []) {
					checkFields(
						tab.fields ?? [],
						ownerName,
						tab.name ? joinPath(basePath, tab.name) : basePath,
					);
				}
				continue;
			}
			const fieldPath = name ? joinPath(basePath, name) : basePath;
			validateFieldAiOptions(
				(field as unknown as { ai?: unknown }).ai,
				`${ownerName}.${fieldPath || type}`,
			);
			if (type === 'group' || type === 'array') {
				checkFields(
					(field as { fields?: CollectionField[] }).fields ?? [],
					ownerName,
					fieldPath,
				);
			}
			if (type === 'blocks' || type === 'richText') {
				for (const block of resolveBlocks(field, config)) {
					checkFields(
						block.fields ?? [],
						ownerName,
						type === 'richText' ? joinPath(fieldPath, 'block') : fieldPath,
					);
				}
			}
		}
	};
	for (const collection of config.collections ?? []) {
		checkFields(collection.fields ?? [], collection.slug, '');
	}
	for (const globalEntity of config.globals ?? []) {
		checkFields(globalEntity.fields ?? [], globalEntity.slug, '');
	}
}

/** Export para tests de etiquetas/field labels por defecto. */
export function fieldDefaultLabel(field: CollectionField): ConfiguredLabel {
	return (
		(field as { label?: ConfiguredLabel }).label ??
		formatFieldLabel((field as { name?: string }).name ?? '')
	);
}

/** Reexport útil para resolver entidades desde tests sin importar config-helpers. */
export { getCollection, getGlobal };
