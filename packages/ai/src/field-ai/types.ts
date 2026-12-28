import type { LanguageModel } from 'ai';
import type {
	Collection,
	CollectionField,
	ConfiguredLabel,
	FieldHookArgs,
	FlexiCmsConfig,
	Global,
} from '@flexicms/core/flexi/types';
import type { OperationRequest } from '@flexicms/core/local-api/types';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { AssistantToolSet } from '../server/tool';

export const AI_FIELD_AI_LIMITS = {
	maxInputChars: 2000,
	maxSelectionChars: 20000,
	maxSnapshotChars: 50000,
	maxContextChars: 8000,
	maxOutputChars: 20000,
	maxSteps: 5,
	maxActionsPerField: 30,
} as const;

export type FieldAiScope = 'field' | 'selection' | 'node' | 'document';

export type FieldAiInputType = 'text' | 'textarea' | 'select' | 'number' | 'boolean';

export interface FieldAiInputOption {
	label: ConfiguredLabel;
	value: string;
}

export interface FieldAiActionInputField {
	name: string;
	type: FieldAiInputType;
	label: ConfiguredLabel;
	required?: boolean;
	placeholder?: string;
	options?: FieldAiInputOption[];
	defaultValue?: unknown;
}

/** Input declarativo saneado que viaja al cliente en `FormFieldMeta.ai`. */
export interface FieldAiActionInputDescriptor {
	name: string;
	type: FieldAiInputType;
	label: ConfiguredLabel;
	required?: boolean;
	placeholder?: string;
	options?: FieldAiInputOption[];
	defaultValue?: unknown;
}

export interface FieldAiActionDescriptor {
	id: string;
	label: ConfiguredLabel;
	description?: string;
	icon?: string;
	scopes: FieldAiScope[];
	input?: FieldAiActionInputDescriptor[];
}

export interface FieldAiActionDescriptorMap {
	actions: FieldAiActionDescriptor[];
}

export interface FieldAiActionOverride {
	enabled?: boolean;
	label?: ConfiguredLabel;
	description?: string;
	instructions?: string;
	model?: LanguageModel;
	tools?: string[] | AssistantToolSet;
}

export interface FieldAiActionDefinition {
	label: ConfiguredLabel;
	description?: string;
	icon?: string;
	scopes: FieldAiScope[];
	input?: FieldAiActionInputField[];
	prompt?: string;
	instructions?: string;
	model?: LanguageModel;
	tools?: string[] | AssistantToolSet;
	run?: (
		ctx: FieldAiActionContext,
	) => FieldAiActionResult | Promise<FieldAiActionResult>;
}

export interface FieldAiOptions {
	/** Default true cuando el objeto fieldAi está presente. */
	enabled?: boolean;
	/** Modelo por defecto; si se omite, assistants.admin.model. */
	model?: LanguageModel;
	/** Contexto/estilo común añadido a las instrucciones de todas las acciones. */
	instructions?: string;
	/** Built-ins (id reservado) o acciones custom globales. */
	actions?: Record<
		string,
		boolean | FieldAiActionOverride | FieldAiActionDefinition
	>;
	/** Catálogo de tools disponibles para las acciones que las declaren. */
	tools?: AssistantToolSet;
}

export interface FieldAiContextArgs
	extends Omit<
		FieldHookArgs,
		'field' | 'collection' | 'global' | 'req' | 'data' | 'value' | 'path'
	> {
	/** Definición del campo en la configuración de confianza del servidor. */
	field: CollectionField;
	collection?: Collection | null;
	global?: Global | null;
	config: FlexiCmsConfig;
	/** Documento/draft entero visible en el formulario. */
	document: Record<string, unknown>;
	locale?: string;
	mode: 'create' | 'edit';
	fieldPath: string;
	/** Contexto automático ya calculado (o null si `context: false`). */
	autoContext: unknown;
	/** Snapshot validado del formulario. */
	value?: unknown;
	siblingData?: Record<string, unknown>;
	data?: Record<string, unknown>;
	path?: string;
	req?: OperationRequest;
}

export type FieldAiContextResolver = (
	args: FieldAiContextArgs,
) => unknown | Promise<unknown>;

export type FieldAiContextOptions =
	| false
	| FieldAiContextResolver
	| { mode?: 'extend' | 'replace'; build: FieldAiContextResolver };

export interface FieldAiFieldOptions {
	enabled?: boolean;
	model?: LanguageModel;
	instructions?: string;
	actions?: Record<
		string,
		boolean | FieldAiActionOverride | FieldAiActionDefinition
	>;
	/** Solo a nivel de campo (R5). */
	context?: FieldAiContextOptions;
}

export interface FieldAiTarget {
	kind: FieldAiScope;
	value?: unknown;
	text?: string;
	nodeRef?: string;
	markdown?: string;
	outline?: unknown;
}

export interface FieldAiActionContext {
	input: Record<string, unknown>;
	target: FieldAiTarget;
	field: {
		path: string;
		name: string;
		type: string;
		label?: ConfiguredLabel;
		localized?: boolean;
	};
	collection?: string;
	global?: string;
	docId?: string;
	locale?: string;
	mode: 'create' | 'edit';
	runtime: {
		flexicms: FlexiCms;
		req: OperationRequest;
		user: Record<string, unknown> | null;
	};
	/** Modelo resuelto (si hay) y helper para generar con tools de la acción. */
	model?: LanguageModel;
	generate?: (options: {
		prompt: string;
		instructions?: string;
	}) => Promise<string>;
	context: unknown;
}

export type FieldAiActionResult =
	| {
			kind: 'replace';
			text?: string;
			markdown?: string;
			value?: unknown;
			message?: string;
	  }
	| { kind: 'insert_after'; markdown: string; message?: string }
	| { kind: 'operations'; operations: unknown[]; message?: string }
	| { kind: 'message'; message: string };

/** Snapshot de formulario enviado por el cliente (dato no confiable validado). */
export interface FieldAiSnapshot {
	revision: string;
	fieldValue?: unknown;
	selectionText?: string;
	nodeRef?: string;
	outline?: unknown;
	markdown?: string;
	document?: Record<string, unknown>;
	siblingData?: Record<string, unknown>;
	id?: string | number;
	formMode?: 'create' | 'edit';
}

export interface FieldAiRequest {
	target: {
		collection?: string;
		global?: string;
		docId?: string | number;
		locale?: string;
	};
	fieldPath: string;
	actionId: string;
	mode: FieldAiScope;
	snapshot: FieldAiSnapshot;
	input?: Record<string, unknown>;
}

export interface FieldAiActionSuccessEvent {
	type: 'delta' | 'result';
	text?: string;
	result?: FieldAiActionResult;
}

export interface FieldAiErrorEvent {
	type: 'error';
	message: string;
}

export type FieldAiStreamEvent =
	| { type: 'delta'; text: string }
	| { type: 'result'; result: FieldAiActionResult }
	| FieldAiErrorEvent;

export const ADMIN_FIELD_AI_ENDPOINT = '/api/admin/ai/field';
