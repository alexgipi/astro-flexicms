import { z } from 'zod';
import { ADMIN_TOOL_LIMITS } from './content-options';

export const ADMIN_READ_FORM_FIELDS_TOOL_NAME = 'admin_read_form_fields' as const;
export const ADMIN_SET_FORM_FIELDS_TOOL_NAME = 'admin_set_form_fields' as const;
export const ADMIN_READ_VIEW_CONTEXT_TOOL_NAME = 'admin_read_view_context' as const;
export const ADMIN_NAVIGATE_TOOL_NAME = 'admin_navigate' as const;
export const ADMIN_OPEN_PREVIEW_TOOL_NAME = 'admin_open_preview' as const;
export const ADMIN_REFRESH_FORM_TOOL_NAME = 'admin_refresh_form' as const;

export const ALL_ADMIN_TOOL_NAMES = [
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	ADMIN_NAVIGATE_TOOL_NAME,
	ADMIN_OPEN_PREVIEW_TOOL_NAME,
	ADMIN_REFRESH_FORM_TOOL_NAME,
] as const;

export type AdminToolName = (typeof ALL_ADMIN_TOOL_NAMES)[number];

const pathSchema = z.string().min(1).max(ADMIN_TOOL_LIMITS.maxPathChars);

export const adminReadFormFieldsInputSchema = z.strictObject({
	paths: z
		.array(pathSchema)
		.min(1)
		.max(ADMIN_TOOL_LIMITS.maxFieldReadPaths)
		.describe('Exact field paths from the open form schema (max 10).'),
});

export type AdminReadFormFieldsInput = z.infer<typeof adminReadFormFieldsInputSchema>;

export const adminSetFormFieldsInputSchema = z.strictObject({
	changes: z
		.array(
			z.strictObject({
				path: pathSchema,
				value: z.unknown(),
			}),
		)
		.min(1)
		.max(ADMIN_TOOL_LIMITS.maxChanges)
		.describe('Field changes [{ path, value }] (max 20).'),
});

export type AdminSetFormFieldsInput = z.infer<typeof adminSetFormFieldsInputSchema>;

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
		'Read metadata and current unsaved draft values of exact field paths in the currently open Admin form (1-10 paths). Read-only: never modifies the form.',
	input: adminReadFormFieldsInputSchema,
};

export const adminSetFormFieldsTool: AdminClientToolDefinition<AdminSetFormFieldsInput> = {
	name: ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	description:
		'Apply 1-20 { path, value } changes to the local draft of the currently open Admin form without saving or publishing. Validates paths against the form bridge and reports the result.',
	input: adminSetFormFieldsInputSchema,
};

export const adminReadViewContextTool: AdminClientToolDefinition<AdminReadViewContextInput> = {
	name: ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	description:
		'Read the current Admin view context: collection/global/document, list or edit mode, locale, filters/sort if any, and whether there are unsaved changes. Read-only.',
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

export const ADMIN_CLIENT_TOOLS: Readonly<
	Record<AdminToolName, AdminClientToolDefinition<any>>
> = Object.freeze({
	[ADMIN_READ_FORM_FIELDS_TOOL_NAME]: adminReadFormFieldsTool,
	[ADMIN_SET_FORM_FIELDS_TOOL_NAME]: adminSetFormFieldsTool,
	[ADMIN_READ_VIEW_CONTEXT_TOOL_NAME]: adminReadViewContextTool,
	[ADMIN_NAVIGATE_TOOL_NAME]: adminNavigateTool,
	[ADMIN_OPEN_PREVIEW_TOOL_NAME]: adminOpenPreviewTool,
	[ADMIN_REFRESH_FORM_TOOL_NAME]: adminRefreshFormTool,
});

