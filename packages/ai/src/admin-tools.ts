import { z } from 'zod';
import { ADMIN_TOOL_LIMITS } from './content-options';

export const ADMIN_READ_FORM_FIELDS_TOOL_NAME = 'admin_read_form_fields' as const;
export const ADMIN_SET_FORM_FIELDS_TOOL_NAME = 'admin_set_form_fields' as const;
export const ADMIN_READ_VIEW_CONTEXT_TOOL_NAME = 'admin_read_view_context' as const;
export const ADMIN_NAVIGATE_TOOL_NAME = 'admin_navigate' as const;
export const ADMIN_OPEN_PREVIEW_TOOL_NAME = 'admin_open_preview' as const;
export const ADMIN_REFRESH_FORM_TOOL_NAME = 'admin_refresh_form' as const;
export const ADMIN_RICHTEXT_PROPOSE_TOOL_NAME = 'admin_richtext_propose' as const;

export const ALL_ADMIN_TOOL_NAMES = [
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	ADMIN_NAVIGATE_TOOL_NAME,
	ADMIN_OPEN_PREVIEW_TOOL_NAME,
	ADMIN_REFRESH_FORM_TOOL_NAME,
	ADMIN_RICHTEXT_PROPOSE_TOOL_NAME,
] as const;

export type AdminToolName = (typeof ALL_ADMIN_TOOL_NAMES)[number];

const pathSchema = z.string().min(1).max(ADMIN_TOOL_LIMITS.maxPathChars);

const localeSchema = z.string().min(1).max(ADMIN_TOOL_LIMITS.maxLocaleChars);

export const adminReadFormFieldsInputSchema = z.strictObject({
	paths: z
		.array(pathSchema)
		.min(1)
		.max(ADMIN_TOOL_LIMITS.maxFieldReadPaths)
		.describe('Exact field paths from the open form schema (max 10).'),
	locale: localeSchema
		.optional()
		.describe(
			'For localized fields, read the draft value for this content locale (one of availableLocales) instead of the active locale.',
		),
	allLocales: z
		.boolean()
		.optional()
		.describe(
			'For localized fields, include valuesByLocale with the current draft value for every available locale.',
		),
	richTextFormat: z
		.enum(['outline', 'markdown', 'both'])
		.optional()
		.describe(
			'For richText fields: which structured representation to return in `richtext` (default `both`). `outline` is a ref-addressable node tree; `markdown` is the supported Markdown subset.',
		),
	nodeRefs: z
		.array(z.string().min(1).max(64))
		.max(50)
		.optional()
		.describe(
			'For richText fields: restrict the structured result to these node refs (and their descendants) from a previous read of the same revision.',
		),
});

export type AdminReadFormFieldsInput = z.infer<typeof adminReadFormFieldsInputSchema>;

export const adminSetFormFieldsInputSchema = z.strictObject({
	changes: z
		.array(
			z.strictObject({
				path: pathSchema,
				value: z.unknown(),
				locale: localeSchema
					.optional()
					.describe(
						'For localized fields, write this change into the draft for this content locale (one of availableLocales). Omit for non-localized fields or the active locale.',
					),
			}),
		)
		.min(1)
		.max(ADMIN_TOOL_LIMITS.maxChanges)
		.describe('Field changes [{ path, value, locale? }] (max 20).'),
	locale: localeSchema
		.optional()
		.describe(
			'Optional default content locale applied to every change that omits its own locale (one of availableLocales). Per-change locale overrides this default.',
		),
});

export type AdminSetFormFieldsInput = z.infer<typeof adminSetFormFieldsInputSchema>;

const richTextRefSchema = z
	.string()
	.min(1)
	.max(128)
	.regex(/^\d+(?:\.\d+)*$/, 'ref must be a dotted numeric node path from the outline');

const richTextBlockInputSchema = z
	.object({
		blockType: z.string().min(1).max(128),
		id: z.string().min(1).max(128).optional(),
		blockName: z.string().max(1000).optional(),
	})
	.catchall(z.unknown());

export const richTextContentSchema = z.union([
	z.strictObject({
		markdown: z.string().max(ADMIN_TOOL_LIMITS.maxRichTextOperationChars),
	}),
	z.strictObject({
		blocks: z
			.array(richTextBlockInputSchema)
			.min(1)
			.max(ADMIN_TOOL_LIMITS.maxRichTextBlocks),
	}),
	z.strictObject({
		text: z.string().max(ADMIN_TOOL_LIMITS.maxRichTextOperationChars),
		inline: z.boolean().optional(),
	}),
]);

export const richTextOperationSchema = z.union([
	z
		.strictObject({
			op: z.literal('replace_doc'),
			markdown: z.string().max(ADMIN_TOOL_LIMITS.maxRichTextOperationChars).optional(),
			blocks: z
				.array(richTextBlockInputSchema)
				.min(1)
				.max(ADMIN_TOOL_LIMITS.maxRichTextBlocks)
				.optional(),
		})
		.refine((value) => (value.markdown !== undefined) !== (value.blocks !== undefined), {
			message: 'replace_doc requires exactly one of markdown or blocks',
		}),
	z.strictObject({
		op: z.literal('replace_node'),
		ref: richTextRefSchema,
		content: richTextContentSchema,
	}),
	z.strictObject({
		op: z.literal('replace_nodes'),
		refs: z.array(richTextRefSchema).min(2).max(50),
		content: richTextContentSchema,
	}),
	z.strictObject({
		op: z.literal('insert_before'),
		ref: richTextRefSchema,
		content: richTextContentSchema,
	}),
	z.strictObject({
		op: z.literal('insert_after'),
		ref: richTextRefSchema,
		content: richTextContentSchema,
	}),
	z.strictObject({
		op: z.literal('delete_node'),
		ref: richTextRefSchema,
	}),
	z.strictObject({
		op: z.literal('update_block'),
		ref: richTextRefSchema,
		attrs: z.record(z.string(), z.unknown()),
	}),
]);

export const adminRichTextProposeInputSchema = z.strictObject({
	path: pathSchema,
	locale: localeSchema
		.optional()
		.describe('For localized richText fields, target content locale (defaults to the active locale).'),
	summary: z
		.string()
		.min(1)
		.max(ADMIN_TOOL_LIMITS.maxRichTextSummaryChars)
		.describe('Short human-readable summary of the proposed change (max 200 chars).'),
	baseRevision: z
		.string()
		.min(1)
		.max(128)
		.optional()
		.describe('Revision of the outline/markdown read; if omitted the current revision is used.'),
	operations: z
		.array(richTextOperationSchema)
		.min(1)
		.max(ADMIN_TOOL_LIMITS.maxRichTextOperations)
		.describe('1-20 reviewable operations over exact richText node refs.'),
});

export type AdminRichTextProposeInput = z.infer<typeof adminRichTextProposeInputSchema>;
export type RichTextOperationInput = z.infer<typeof richTextOperationSchema>;
export type RichTextContentInput = z.infer<typeof richTextContentSchema>;

export const adminReadViewContextInputSchema = z.strictObject({});
export type AdminReadViewContextInput = z.infer<typeof adminReadViewContextInputSchema>;

export const adminNavigateInputSchema = z
	.object({
		collection: z.string().min(1).max(128).optional(),
		id: z.union([z.string().min(1).max(256), z.number()]).optional(),
		global: z.string().min(1).max(128).optional(),
	})
	.refine(
		(value) =>
			(value.collection !== undefined && value.global === undefined) ||
			(value.global !== undefined && value.collection === undefined),
		{ message: 'Provide exactly one of collection or global' },
	)
	.refine((value) => value.id === undefined || value.collection !== undefined, {
		message: 'id is only valid with collection',
	});

export type AdminNavigateInput = z.infer<typeof adminNavigateInputSchema>;

export const adminOpenPreviewInputSchema = z.strictObject({});
export type AdminOpenPreviewInput = z.infer<typeof adminOpenPreviewInputSchema>;

export const adminRefreshFormInputSchema = z.strictObject({});
export type AdminRefreshFormInput = z.infer<typeof adminRefreshFormInputSchema>;

export interface AdminClientToolDefinition<Input = unknown> {
	name: AdminToolName;
	description: string;
	input: z.ZodType<Input>;
}

export const adminReadFormFieldsTool: AdminClientToolDefinition<AdminReadFormFieldsInput> = {
	name: ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	description:
		'Read metadata and current unsaved draft values of exact field paths in the currently open Admin form (1-10 paths). Read-only: never modifies the form. For localized fields pass locale to read a specific content locale and/or allLocales: true to get valuesByLocale for every available locale. For richText fields the result also includes `richtext` with a stable `revision`, a ref-addressable `outline` of nodes (type, text, marks, attrs, children, ref) and `markdown`; pass richTextFormat to choose outline/markdown/both and nodeRefs to read a subset.',
	input: adminReadFormFieldsInputSchema,
};

export const adminSetFormFieldsTool: AdminClientToolDefinition<AdminSetFormFieldsInput> = {
	name: ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	description:
		'Apply 1-20 { path, value, locale? } changes to the local draft of the currently open Admin form without saving or publishing. Validates paths against the form bridge and reports the result. For localized fields pass locale (one of availableLocales) to write that locale draft; multiple changes for the same path with different locales are applied atomically in one call. Omit locale for non-localized fields. Do NOT use for richText fields with a mounted editor: use admin_richtext_propose instead (richText fallback without editor accepts a valid RichTextDoc or convertible Markdown).',
	input: adminSetFormFieldsInputSchema,
};

export const adminReadViewContextTool: AdminClientToolDefinition<AdminReadViewContextInput> = {
	name: ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	description:
		'Read the current Admin view context: collection/global/document, list or edit mode, active locale, availableLocales/defaultLocale, filters/sort if any, and whether there are unsaved changes. Read-only.',
	input: adminReadViewContextInputSchema,
};

export const adminNavigateTool: AdminClientToolDefinition<AdminNavigateInput> = {
	name: ADMIN_NAVIGATE_TOOL_NAME,
	description:
		'Navigate inside the Admin to a collection list (collection), a document (collection + id) or a global (global). Blocks navigation when the current form has unsaved changes.',
	input: adminNavigateInputSchema,
};

export const adminOpenPreviewTool: AdminClientToolDefinition<AdminOpenPreviewInput> = {
	name: ADMIN_OPEN_PREVIEW_TOOL_NAME,
	description:
		'Open the preview of the current document using the configured Admin preview or Live Preview URL. Fails safely when no preview is available.',
	input: adminOpenPreviewInputSchema,
};

export const adminRefreshFormTool: AdminClientToolDefinition<AdminRefreshFormInput> = {
	name: ADMIN_REFRESH_FORM_TOOL_NAME,
	description:
		'Reload relationship/join options of the currently open Admin form after content changed elsewhere. Never overwrites the draft; safe no-op when no form is mounted.',
	input: adminRefreshFormInputSchema,
};

export const adminRichTextProposeTool: AdminClientToolDefinition<AdminRichTextProposeInput> = {
	name: ADMIN_RICHTEXT_PROPOSE_TOOL_NAME,
	description:
		'Propose reviewable changes to a richText field in the currently open Admin form. The document is NOT modified until the user accepts. Use exact `path` from the form schema and node `ref`s from admin_read_form_fields `richtext.outline` (valid only for the same `revision`). Provide 1-20 operations: replace_doc (markdown or blocks), replace_node/insert_before/insert_after (content markdown/blocks/text), replace_nodes (contiguous sibling refs), delete_node, update_block (attrs validated, id preserved). Preserve the existing content language unless the user explicitly asks to translate or write in another language. Preserve existing flexiBlock nodes unless referencing them explicitly. The tool waits for the user decision (operations can be accepted/discarded individually) and returns { status: accepted|rejected|stale|superseded|error, appliedOperations, summary, revision?, message? }.',
	input: adminRichTextProposeInputSchema,
};

export const ADMIN_CLIENT_TOOLS: Readonly<
	Record<AdminToolName, AdminClientToolDefinition<any>>
> = Object.freeze({
	[ADMIN_READ_FORM_FIELDS_TOOL_NAME]: adminReadFormFieldsTool,
	[ADMIN_SET_FORM_FIELDS_TOOL_NAME]: adminSetFormFieldsTool,
	[ADMIN_READ_VIEW_CONTEXT_TOOL_NAME]: adminReadViewContextTool,
	[ADMIN_NAVIGATE_TOOL_NAME]: adminNavigateTool,
	[ADMIN_OPEN_PREVIEW_TOOL_NAME]: adminOpenPreviewTool,
	[ADMIN_REFRESH_FORM_TOOL_NAME]: adminRefreshFormTool,
	[ADMIN_RICHTEXT_PROPOSE_TOOL_NAME]: adminRichTextProposeTool,
});

