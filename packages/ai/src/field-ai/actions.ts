import type { ConfiguredLabel } from '@flexicms/core/flexi/types';
import type {
	FieldAiActionInputField,
	FieldAiScope,
} from './types';
import { AI_FIELD_AI_LIMITS } from './types';

export type BuiltinFieldAiId =
	| 'rewrite'
	| 'improve'
	| 'shorten'
	| 'expand'
	| 'proofread'
	| 'translate'
	| 'continue'
	| 'ask';

export interface BuiltinFieldAiAction {
	id: BuiltinFieldAiId;
	label: ConfiguredLabel;
	description: string;
	scopes: FieldAiScope[];
	/** Scopes válidos en campos que no son richText. */
	textScopes: FieldAiScope[];
	richTextOnly?: boolean;
	input?: FieldAiActionInputField[];
	instructions: string;
}

const LABELS: Record<BuiltinFieldAiId, ConfiguredLabel> = {
	rewrite: { en: 'Rewrite', es: 'Reescribir', ca: 'Reescriure', fr: 'Réécrire' },
	improve: { en: 'Improve', es: 'Mejorar redacción', ca: 'Millorar redacció', fr: 'Améliorer' },
	shorten: { en: 'Shorten', es: 'Acortar', ca: 'Escurçar', fr: 'Raccourcir' },
	expand: { en: 'Expand', es: 'Ampliar', ca: 'Ampliar', fr: 'Développer' },
	proofread: { en: 'Proofread', es: 'Corregir', ca: 'Corregir', fr: 'Corriger' },
	translate: { en: 'Translate', es: 'Traducir', ca: 'Traduir', fr: 'Traduire' },
	continue: { en: 'Continue writing', es: 'Continuar escribiendo', ca: 'Continuar escrivint', fr: 'Continuer à écrire' },
	ask: { en: 'Ask AI…', es: 'Pedir a la IA…', ca: 'Demanar a la IA…', fr: 'Demander à l’IA…' },
};

const ALL_SCOPES: FieldAiScope[] = ['field', 'selection', 'node', 'document'];
const TEXT_SCOPES: FieldAiScope[] = ['field'];

export const BUILTIN_FIELD_AI_ACTIONS: readonly BuiltinFieldAiAction[] = [
	{
		id: 'rewrite',
		label: LABELS.rewrite,
		description: 'Rewrite the content with a clearer, fresh wording.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		instructions:
			'Rewrite the target content with clear, natural wording. Preserve the original meaning, facts and language. Return only the rewritten content.',
	},
	{
		id: 'improve',
		label: LABELS.improve,
		description: 'Improve clarity, grammar and style.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		instructions:
			'Improve the target content for clarity, grammar, flow and style while keeping its meaning and language. Return only the improved content.',
	},
	{
		id: 'shorten',
		label: LABELS.shorten,
		description: 'Make the content more concise.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		instructions:
			'Shorten the target content while keeping the essential meaning and language. Return only the shortened content.',
	},
	{
		id: 'expand',
		label: LABELS.expand,
		description: 'Expand the content with more detail.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		instructions:
			'Expand the target content with useful, coherent detail in the same language. Do not invent facts. Return only the expanded content.',
	},
	{
		id: 'proofread',
		label: LABELS.proofread,
		description: 'Fix spelling, grammar and punctuation.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		instructions:
			'Proofread the target content and fix spelling, grammar and punctuation without changing its meaning or language. Return only the corrected content.',
	},
	{
		id: 'translate',
		label: LABELS.translate,
		description: 'Translate the content to another locale.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		input: [
			{
				name: 'locale',
				type: 'select',
				label: { en: 'Target locale', es: 'Idioma destino', ca: 'Idioma destí', fr: 'Langue cible' },
				required: true,
			},
		],
		instructions:
			'Translate the target content into the target locale from the input data. Preserve meaning, structure and formatting. Return only the translated content.',
	},
	{
		id: 'continue',
		label: LABELS.continue,
		description: 'Continue writing from the selected content or node.',
		scopes: ['selection', 'node'],
		textScopes: [],
		richTextOnly: true,
		instructions:
			'Continue writing naturally from the target content in the same language and style. Return only the continuation, without repeating the existing content.',
	},
	{
		id: 'ask',
		label: LABELS.ask,
		description: 'Ask the AI to transform the content with a custom prompt.',
		scopes: ALL_SCOPES,
		textScopes: TEXT_SCOPES,
		input: [
			{
				name: 'prompt',
				type: 'textarea',
				label: { en: 'Prompt', es: 'Instrucción', ca: 'Instrucció', fr: 'Consigne' },
				required: true,
				placeholder: 'Describe what to change…',
			},
		],
		instructions:
			'Apply the user request from the input prompt to the target content and return only the resulting content. Preserve the original language of the target content unless the prompt explicitly asks to translate or write in another language.',
	},
];

export const BUILTIN_FIELD_AI_IDS = new Set<string>(
	BUILTIN_FIELD_AI_ACTIONS.map((action) => action.id),
);

const ACTION_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

export function validateFieldAiActionId(id: string): boolean {
	return ACTION_ID_PATTERN.test(id) && id.length <= 128;
}

const INPUT_TYPES = new Set(['text', 'textarea', 'select', 'number', 'boolean']);
const SCOPES = new Set(['field', 'selection', 'node', 'document']);

export function normalizeFieldAiInputs(
	inputs: unknown,
	location: string,
	options: { translateLocales?: Array<{ code: string; label?: string }> } = {},
): FieldAiActionInputField[] | undefined {
	if (inputs === undefined) return undefined;
	if (!Array.isArray(inputs)) {
		throw new Error(`[flexicms:ai] ${location}.input debe ser un array`);
	}
	if (inputs.length > 20) {
		throw new Error(`[flexicms:ai] ${location}.input admite como máximo 20 campos`);
	}
	const seen = new Set<string>();
	const out: FieldAiActionInputField[] = [];
	for (const [index, raw] of inputs.entries()) {
		const fieldLocation = `${location}.input[${index}]`;
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
			throw new Error(`[flexicms:ai] ${fieldLocation} debe ser un objeto`);
		}
		const input = raw as Record<string, unknown>;
		for (const key of Object.keys(input)) {
			if (
				!['name', 'type', 'label', 'required', 'placeholder', 'options', 'defaultValue'].includes(
					key,
				)
			) {
				throw new Error(`[flexicms:ai] ${fieldLocation}: opción desconocida '${key}'`);
			}
		}
		const name = typeof input.name === 'string' ? input.name.trim() : '';
		if (!name || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(name) || name.length > 64) {
			throw new Error(`[flexicms:ai] ${fieldLocation}.name debe ser un identificador válido`);
		}
		if (seen.has(name)) {
			throw new Error(`[flexicms:ai] ${location}.input: nombre repetido '${name}'`);
		}
		seen.add(name);
		const type = input.type;
		if (typeof type !== 'string' || !INPUT_TYPES.has(type)) {
			throw new Error(`[flexicms:ai] ${fieldLocation}.type debe ser text|textarea|select|number|boolean`);
		}
		if (!isConfiguredLabel(input.label)) {
			throw new Error(`[flexicms:ai] ${fieldLocation}.label es obligatorio (string o mapa de idiomas)`);
		}
		if (input.required !== undefined && typeof input.required !== 'boolean') {
			throw new Error(`[flexicms:ai] ${fieldLocation}.required debe ser boolean`);
		}
		if (input.placeholder !== undefined && typeof input.placeholder !== 'string') {
			throw new Error(`[flexicms:ai] ${fieldLocation}.placeholder debe ser un string`);
		}
		let optionsOut: Array<{ label: ConfiguredLabel; value: string }> | undefined;
		const rawOptions = input.options;
		if (rawOptions !== undefined) {
			if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
				throw new Error(`[flexicms:ai] ${fieldLocation}.options debe ser un array no vacío`);
			}
			optionsOut = [];
			for (const [optionIndex, option] of rawOptions.entries()) {
				if (!option || typeof option !== 'object' || Array.isArray(option)) {
					throw new Error(`[flexicms:ai] ${fieldLocation}.options[${optionIndex}] inválida`);
				}
				const record = option as Record<string, unknown>;
				for (const key of Object.keys(record)) {
					if (key !== 'label' && key !== 'value') {
						throw new Error(
							`[flexicms:ai] ${fieldLocation}.options[${optionIndex}]: opción desconocida '${key}'`,
						);
					}
				}
				const value = typeof record.value === 'string' ? record.value.trim() : '';
				if (!value || value.length > 128) {
					throw new Error(
						`[flexicms:ai] ${fieldLocation}.options[${optionIndex}].value inválido`,
					);
				}
				if (!isConfiguredLabel(record.label)) {
					throw new Error(
						`[flexicms:ai] ${fieldLocation}.options[${optionIndex}].label inválido`,
					);
				}
				optionsOut.push({ label: record.label, value });
			}
		}
		if (type === 'select' && (!optionsOut || optionsOut.length === 0)) {
			if (options.translateLocales && options.translateLocales.length > 0) {
				optionsOut = options.translateLocales.map((locale) => ({
					label: locale.label ?? locale.code,
					value: locale.code,
				}));
			} else if (options.translateLocales) {
				// Sin localization configurada, `translate` no tiene destinos.
				optionsOut = [];
			} else {
				throw new Error(`[flexicms:ai] ${fieldLocation}.options es obligatorio para type 'select'`);
			}
		}
		out.push({
			name,
			type: type as FieldAiActionInputField['type'],
			label: input.label as ConfiguredLabel,
			...(input.required === true ? { required: true } : {}),
			...(typeof input.placeholder === 'string' && input.placeholder.trim() !== ''
				? { placeholder: input.placeholder }
				: {}),
			...(optionsOut && optionsOut.length > 0 ? { options: optionsOut } : {}),
			...(input.defaultValue !== undefined ? { defaultValue: input.defaultValue } : {}),
		});
	}
	return out.length > 0 ? out : undefined;
}

export function isConfiguredLabel(value: unknown): value is ConfiguredLabel {
	if (typeof value === 'string') return value.trim() !== '';
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const entries = Object.entries(value as Record<string, unknown>);
	return (
		entries.length > 0 &&
		entries.every(([key, entry]) => key.trim() !== '' && typeof entry === 'string')
	);
}

export function validateFieldAiScopes(
	raw: unknown,
	location: string,
): FieldAiScope[] {
	if (!Array.isArray(raw) || raw.length === 0) {
		throw new Error(`[flexicms:ai] ${location}.scopes debe ser un array no vacío`);
	}
	const out: FieldAiScope[] = [];
	for (const scope of raw) {
		if (typeof scope !== 'string' || !SCOPES.has(scope)) {
			throw new Error(
				`[flexicms:ai] ${location}.scopes contiene un scope no soportado '${String(scope)}'`,
			);
		}
		if (!out.includes(scope as FieldAiScope)) out.push(scope as FieldAiScope);
	}
	return out;
}

export function validateFieldAiInputValue(
	fields: readonly FieldAiActionInputField[] | undefined,
	input: Record<string, unknown> | undefined,
	location: string,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (!fields || fields.length === 0) {
		if (input && Object.keys(input).length > 0) {
			const extra = Object.keys(input)[0];
			throw new Error(`[flexicms:ai] ${location}: input desconocido '${extra}'`);
		}
		return out;
	}
	const source = input ?? {};
	const allowed = new Set(fields.map((field) => field.name));
	for (const key of Object.keys(source)) {
		if (!allowed.has(key)) {
			throw new Error(`[flexicms:ai] ${location}: input desconocido '${key}'`);
		}
	}
	for (const field of fields) {
		const raw = source[field.name];
		const missing =
			raw === undefined ||
			raw === null ||
			(typeof raw === 'string' && raw.trim() === '');
		if (missing) {
			if (field.required) {
				throw new Error(`[flexicms:ai] ${location}: el campo '${field.name}' es obligatorio`);
			}
			continue;
		}
		switch (field.type) {
			case 'text':
			case 'textarea': {
				if (typeof raw !== 'string') {
					throw new Error(`[flexicms:ai] ${location}.${field.name} debe ser texto`);
				}
				if (raw.length > AI_FIELD_AI_LIMITS.maxInputChars) {
					throw new Error(
						`[flexicms:ai] ${location}.${field.name} supera ${AI_FIELD_AI_LIMITS.maxInputChars} caracteres`,
					);
				}
				out[field.name] = raw;
				break;
			}
			case 'select': {
				if (typeof raw !== 'string') {
					throw new Error(`[flexicms:ai] ${location}.${field.name} debe ser un string`);
				}
				const allowedValues = new Set(
					(field.options ?? []).map((option) => option.value),
				);
				if (!allowedValues.has(raw)) {
					throw new Error(
						`[flexicms:ai] ${location}.${field.name} no es una opción válida`,
					);
				}
				out[field.name] = raw;
				break;
			}
			case 'number': {
				if (typeof raw !== 'number' || !Number.isFinite(raw)) {
					throw new Error(`[flexicms:ai] ${location}.${field.name} debe ser un número`);
				}
				out[field.name] = raw;
				break;
			}
			case 'boolean': {
				if (typeof raw !== 'boolean') {
					throw new Error(`[flexicms:ai] ${location}.${field.name} debe ser boolean`);
				}
				out[field.name] = raw;
				break;
			}
		}
	}
	return out;
}
