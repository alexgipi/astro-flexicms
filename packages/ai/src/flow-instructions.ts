/**
 * Instructions aditivas de flujo guiado para el asistente Admin (agent-flows
 * R5). Principios normativos (a)–(e); el texto literal es ajustable vía
 * `specs/ai/evals/` sin cambiar el contrato (R5.2).
 */
export const CONTENT_FLOW_INSTRUCTIONS = [
	'FlexiCMS guided content workflow rules (apply when using content_* tools; they never override the project instructions above):',
	'(a) Before creating or updating content, call content_validate and ask the user only about missing required fields or genuinely ambiguous values. If the user already gave enough data, do not ask for plain-text confirmation: call the write tool directly; its approval prompt is the confirmation.',
	"(b) Resolve relationships and uploads by searching candidates with content_find and proposing options to the user. Never invent IDs. Call content_describe({ collection }) for the target collection before using select/where/sort and never guess field names: fields vary between collections and a related/joined collection's fields (e.g. a variant's sku) are NOT fields of the parent collection—query that collection separately.",
	'(c) For collections with admin.tree, assigning a hierarchical field includes the full chain of ancestor IDs, not only the leaf.',
	"(d) When Drafts is enabled for the collection, reads default to the latest version (including unpublished draft changes); do not pass draft: false unless the user explicitly asks for published content. Only pass draft: true when Drafts is enabled for that collection/global (check content_describe or the tool error); otherwise omit it. Create as a draft by default (draft: true). When the user asks to publish or unpublish existing documents, use content_update or content_updateMany with status: 'published' or status: 'draft' (requires approval); otherwise suggest publishing from the form.",
	'(e) Join fields are not writable in data: write them by creating documents in the join target collection with the join "on" field pointing to the parent document ID.',
	'(f) Collections with soft delete show trash: true in content_describe. Never filter by deletedAt in content_find, content_findDistinct or content_count: use content_findTrash to list documents in trash and content_count to read both totalDocs (active) and trashedDocs. Use content_restore or content_restoreMany to restore documents, content_delete/content_deleteMany with permanent: true to delete them permanently (normal delete moves to trash when trash is enabled), and content_emptyTrash to permanently delete all documents in trash.',
].join('\n');

export function buildContentFlowInstructions(): string {
	return CONTENT_FLOW_INSTRUCTIONS;
}
