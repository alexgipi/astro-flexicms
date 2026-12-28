/**
 * Manifiesto de widgets por defecto de las tools built-in `content_*` y su
 * instrucción por defecto para el modelo (spec R9.2). Sin Svelte ni runtime:
 * las claves deben coincidir con `DEFAULT_TOOL_WIDGETS` de `@flexicms/ai-ui`
 * (test de paridad).
 *
 * Las instrucciones asumen `modelOutput: 'full'`: el modelo recibe los datos
 * de la tool, pero debe usarlos para razonar/responder sin reproducir la
 * tabla/lista completa que ya ve el usuario. La respuesta debe ser natural y
 * nunca mencionar un widget, UI o detalles internos de la tool.
 */

export interface PredefinedToolWidgetManifestEntry {
	/** Instrucción por defecto para el mensaje final del modelo. */
	responseInstructions: string;
}

const NATURAL = 'Reply naturally without mentioning a widget, UI or tool internals.';

export const PREDEFINED_TOOL_WIDGETS: Readonly<
	Record<string, PredefinedToolWidgetManifestEntry>
> = Object.freeze({
	content_describe: {
		responseInstructions:
			`The content schema (collections, globals and fields) is already shown to the user. Collections with soft delete include trash: true. Use it to reason about the available structure and fields, but do not repeat the full field list or schema; answer only what the user asked. ${NATURAL}`,
	},
	content_find: {
		responseInstructions:
			`The list of documents is already shown to the user. Use the returned documents to reason and answer the question, but do not reproduce the full list or table; mention only the relevant document(s) or conclusion. ${NATURAL}`,
	},
	content_findTrash: {
		responseInstructions:
			`The trash list is already shown to the user. Use the returned documents to reason and answer the question, but do not reproduce the full list or table; mention only the relevant document(s) or conclusion. ${NATURAL}`,
	},
	content_findByID: {
		responseInstructions:
			`The document is already shown to the user. Use its fields to reason and answer the question, but do not reproduce the whole document; quote only the values needed for the answer. ${NATURAL}`,
	},
	content_findGlobal: {
		responseInstructions:
			`The global document is already shown to the user. Use its fields to reason and answer the question, but do not reproduce the whole document; quote only the values needed for the answer. ${NATURAL}`,
	},
	content_count: {
		responseInstructions:
			`The count is already shown to the user. If the user asked for a number, answer with it directly; when the collection has trash, totalDocs counts active documents and trashedDocs counts documents in trash. Do not repeat the full tool payload. ${NATURAL}`,
	},
	content_findDistinct: {
		responseInstructions:
			`The distinct values are already shown to the user. Use them to reason (for example to propose a new unique value) but do not enumerate all values in your reply. ${NATURAL}`,
	},
	content_create: {
		responseInstructions:
			`The created document summary is shown to the user. Briefly confirm what was created; do not echo the full document data. ${NATURAL}`,
	},
	content_update: {
		responseInstructions:
			`The updated document summary is shown to the user. Briefly confirm what changed; do not echo the updated document data. ${NATURAL}`,
	},
	content_updateGlobal: {
		responseInstructions:
			`The updated global summary is shown to the user. Briefly confirm what changed; do not echo the updated global data. ${NATURAL}`,
	},
	content_delete: {
		responseInstructions:
			`The deletion summary is shown to the user. Briefly confirm whether the document was moved to trash or permanently deleted; do not repeat the tool payload. ${NATURAL}`,
	},
	content_restore: {
		responseInstructions:
			`The restore summary is shown to the user. Briefly confirm that the document was restored from trash; do not repeat the tool payload. ${NATURAL}`,
	},
	content_createMany: {
		responseInstructions:
			`The batch creation summary is shown to the user. Briefly confirm that the documents were created; do not list every created document or repeat the table. ${NATURAL}`,
	},
	content_updateMany: {
		responseInstructions:
			`The batch update summary is shown to the user. Briefly confirm which documents were updated; do not repeat the table or full payloads. ${NATURAL}`,
	},
	content_deleteMany: {
		responseInstructions:
			`The batch deletion summary is shown to the user. Briefly confirm how many documents were deleted (moved to trash or permanently deleted); do not repeat the full ID list. ${NATURAL}`,
	},
	content_restoreMany: {
		responseInstructions:
			`The batch restore summary is shown to the user. Briefly confirm how many documents were restored from trash; do not repeat the full ID list. ${NATURAL}`,
	},
	content_emptyTrash: {
		responseInstructions:
			`The empty trash summary is shown to the user. Briefly confirm how many documents were permanently deleted; do not repeat the full ID list. ${NATURAL}`,
	},
	admin_richtext_propose: {
		responseInstructions:
			`The richText proposal and its review controls are shown to the user. Report the resulting status (accepted, rejected, stale or superseded) and how many operations were applied, briefly; do not repeat the proposed content or the operation list. ${NATURAL}`,
	},
});

export const DEFAULT_TOOL_WIDGET_KEYS = Object.freeze(
	Object.keys(PREDEFINED_TOOL_WIDGETS),
);

/** Mapa plano `toolName -> responseInstructions` (alias cómodo del manifiesto). */
export const DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS: Readonly<Record<string, string>> =
	Object.freeze(
		Object.fromEntries(
			Object.entries(PREDEFINED_TOOL_WIDGETS).map(([name, entry]) => [
				name,
				entry.responseInstructions,
			]),
		),
	);

export function getDefaultWidgetResponseInstructions(toolName: string): string | undefined {
	return PREDEFINED_TOOL_WIDGETS[toolName]?.responseInstructions;
}

export function hasDefaultToolWidget(toolName: string): boolean {
	return Object.prototype.hasOwnProperty.call(PREDEFINED_TOOL_WIDGETS, toolName);
}
