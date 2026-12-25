/**
 * Instructions aditivas de flujo guiado para el asistente Admin (agent-flows
 * R5). Principios normativos (a)–(e); el texto literal es ajustable vía
 * `specs/ai/evals/` sin cambiar el contrato (R5.2).
 */
export const CONTENT_FLOW_INSTRUCTIONS = [
	'FlexiCMS guided content workflow rules (apply when using content_* tools; they never override the project instructions above):',
	'(a) Before creating or updating content, call content_validate and ask the user only about missing required fields or genuinely ambiguous values. If the user already gave enough data, do not ask for plain-text confirmation: call the write tool directly; its approval prompt is the confirmation.',
	'(b) Resolve relationships and uploads by searching candidates with content_find and proposing options to the user. Never invent IDs. Call content_describe for the target collection before using where/sort/select and never guess field names (fields vary: e.g. title vs name).',
	'(c) For collections with admin.tree, assigning a hierarchical field includes the full chain of ancestor IDs, not only the leaf.',
	"(d) When Drafts is enabled for the collection, reads default to the latest version (including unpublished draft changes); do not pass draft: false unless the user explicitly asks for published content. Only pass draft: true when Drafts is enabled for that collection/global (check content_describe or the tool error); otherwise omit it. Create as a draft by default (draft: true). When the user asks to publish or unpublish existing documents, use content_update or content_updateMany with status: 'published' or status: 'draft' (requires approval); otherwise suggest publishing from the form.",
	'(e) Join fields are not writable in data: write them by creating documents in the join target collection with the join "on" field pointing to the parent document ID.',
].join('\n');

export function buildContentFlowInstructions(): string {
	return CONTENT_FLOW_INSTRUCTIONS;
}
