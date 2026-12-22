import { z } from 'zod';
import { AI_DEFAULTS, defineClientTool } from './types';

/** Nombre de la única client tool built-in del Admin (R4.10). */
export const ADMIN_SET_FORM_FIELDS_TOOL_NAME = 'admin_set_form_fields' as const;

/** Cambio parcial `{ path, value }` (R4.9). */
export interface AiPathChange {
	path: string;
	value: unknown;
}

export const aiPathChangeSchema: z.ZodType<AiPathChange> = z.object({
	path: z.string().min(1),
	value: z.unknown(),
});

export const aiChangesSchema = z
	.array(aiPathChangeSchema)
	.min(1)
	.max(AI_DEFAULTS.maxChanges);

export const adminSetFormFieldsInputSchema = z.object({
	changes: aiChangesSchema,
});

export type AdminSetFormFieldsInput = z.infer<typeof adminSetFormFieldsInputSchema>;

/**
 * Definición isomorfa de `admin_set_form_fields` (R4.10): solo superficie
 * `admin`; el handler lo registra el host del Admin sobre el puente del
 * formulario y nunca persiste por sí misma.
 */
export const adminSetFormFieldsTool = defineClientTool(
	{
		name: ADMIN_SET_FORM_FIELDS_TOOL_NAME,
		description:
			'Updates fields in the currently open Admin document form without saving. Use { changes: [{ path, value }] } with dotted field paths (numeric indexes allowed for arrays, e.g. "gallery.0.url").',
		input: adminSetFormFieldsInputSchema,
		scope: 'admin',
	},
	{ allowReserved: true },
);

/** Nombre de la client tool built-in de lectura de campos del Admin (R13.6). */
export const ADMIN_READ_FORM_FIELDS_TOOL_NAME = 'admin_read_form_fields' as const;

export const adminReadFormFieldsInputSchema = z.object({
	paths: z
		.array(z.string().min(1).max(500))
		.min(1)
		.max(AI_DEFAULTS.maxFieldReadPaths),
});

export type AdminReadFormFieldsInput = z.infer<typeof adminReadFormFieldsInputSchema>;

/**
 * Definición isomorfa de `admin_read_form_fields` (R13.6): solo superficie
 * `admin` y solo con formulario montado. El handler lee del puente el valor
 * actual del draft para los paths pedidos, sin traer el documento completo.
 */
export const adminReadFormFieldsTool = defineClientTool(
	{
		name: ADMIN_READ_FORM_FIELDS_TOOL_NAME,
		description:
			'Read the metadata (label, type, options, allowed blocks) and current unsaved draft value of specific fields of the currently open Admin form. Use { paths: ["field.path", ...] } (1-10 exact paths from the form field schema). Use this instead of content_findByID/content_find when you need the value of a field that was not mentioned or referenced in the message (for example, rewrite @body using the title). Read-only: never modifies the form.',
		input: adminReadFormFieldsInputSchema,
		scope: 'admin',
	},
	{ allowReserved: true },
);

/** Definición de una server tool (evita acoplar `plugin-ai` al subpath server). */
export interface AiServerToolLike {
	readonly kind: 'server';
	name: string;
	description: string;
	input: z.ZodType;
	scope: 'admin' | 'site';
	requiresApproval?: boolean;
	execute: (context: any) => unknown;
	toSdkTool: (runtime: any) => unknown;
}

export type AiConfiguredTool = ReturnType<typeof defineClientTool> | AiServerToolLike;
