/**
 * Opciones y límites compartidos de las tools predefinidas (spec
 * `specs/ai/predefined-tools`). Sin dependencias de Svelte ni del runtime.
 */

export interface ContentToolsOptions {
	/** Habilita tools de lectura. Default: true. */
	read?: boolean;
	/** Habilita create/update/updateGlobal. Default: false. Requiere aprobación. */
	write?: boolean;
	/** Habilita delete. Default: false. Requiere write: true y aprobación. */
	delete?: boolean;
	/** Colecciones permitidas. Default: todas. */
	collections?: true | '*' | string[];
	/** Globals permitidos. Default: todos. */
	globals?: true | '*' | string[];
	/**
	 * Añade instructions aditivas de flujo guiado (principios a–e) en el chat
	 * Admin con `content_*` activo. Default: true (agent-flows R5.3).
	 */
	flowInstructions?: boolean;
}

export interface AdminToolsOptions {
	readFormFields?: boolean;
	setFormFields?: boolean;
	readViewContext?: boolean;
	navigate?: boolean;
	openPreview?: boolean;
	/** Habilita `admin_refresh_form` (default `false`; agent-flows R4.4). */
	refreshForm?: boolean;
	/** Habilita `admin_richtext_propose` (default `true` en Admin; rich-text-editing R3.1). */
	proposeRichText?: boolean;
}

export const CONTENT_TOOL_LIMITS = {
	defaultLimit: 10,
	maxLimit: 25,
	defaultDepth: 0,
	maxDepth: 2,
	maxSelectKeys: 40,
	maxWhereDepth: 8,
	maxSortKeys: 5,
	maxDataKeys: 100,
	maxTotalDocsReported: 1000000,
	maxBatchDocs: 25,
} as const;

/** Tamaño máximo de un lote explícito de datos/IDs (agent-flows R6.4). */
export const MAX_BATCH_DOCS = CONTENT_TOOL_LIMITS.maxBatchDocs;

export const ADMIN_TOOL_LIMITS = {
	maxFieldReadPaths: 10,
	maxChanges: 20,
	maxPathChars: 256,
	maxContextFields: 200,
	maxFieldRefs: 10,
	maxFieldRefChars: 2000,
	maxFieldLabelChars: 300,
	maxContextOptionValueChars: 500,
	maxContextLocales: 50,
	maxLocaleChars: 64,
	maxRichTextOperations: 20,
	maxRichTextSummaryChars: 200,
	maxRichTextOperationChars: 20000,
	maxRichTextSelectionChars: 4000,
	maxRichTextBlocks: 50,
} as const;

export const RESERVED_TOOL_NAME_PREFIXES = ['content_', 'admin_'] as const;

export function isReservedToolName(name: string): boolean {
	return RESERVED_TOOL_NAME_PREFIXES.some((prefix) => name.startsWith(prefix));
}
