import type { ConfiguredLabel } from '../flexi/types';

/** Tipos estructurales del descriptor saneado de acciones IA por campo (R7.1). */
export type FieldAiScopeDescriptor = 'field' | 'selection' | 'node' | 'document';

export interface FieldAiInputDescriptor {
	name: string;
	type: 'text' | 'textarea' | 'select' | 'number' | 'boolean';
	label: ConfiguredLabel;
	required?: boolean;
	placeholder?: string;
	options?: Array<{ label: ConfiguredLabel; value: string }>;
	defaultValue?: unknown;
}

export interface FieldAiActionDescriptor {
	id: string;
	label: ConfiguredLabel;
	description?: string;
	icon?: string;
	scopes: FieldAiScopeDescriptor[];
	input?: FieldAiInputDescriptor[];
}

export interface FieldAiActionDescriptorMap {
	actions: FieldAiActionDescriptor[];
}

/**
 * Clave no enumerable que el plugin de IA adjunta al objeto de campo durante
 * la composición de config. `toNestedFieldMeta` la lee para poblar
 * `FormFieldMeta.ai` sin serializar modelos, prompts, tools ni handlers.
 */
export const FIELD_AI_DESCRIPTOR_SYMBOL = Symbol.for('flexicms.fieldAiDescriptor');
