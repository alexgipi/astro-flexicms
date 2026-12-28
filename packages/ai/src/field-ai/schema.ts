import { z } from 'zod';
import { AI_FIELD_AI_LIMITS, type FieldAiRequest } from './types';

const localeSchema = z.string().min(1).max(64);

const targetSchema = z
	.strictObject({
		collection: z.string().min(1).max(128).optional(),
		global: z.string().min(1).max(128).optional(),
		docId: z.union([z.string().min(1).max(256), z.number()]).optional(),
		locale: localeSchema.optional(),
	})
	.refine(
		(value) =>
			(value.collection !== undefined && value.global === undefined) ||
			(value.global !== undefined && value.collection === undefined),
		{ message: 'Provide exactly one of collection or global' },
	)
	.refine((value) => value.docId === undefined || value.collection !== undefined, {
		message: 'docId is only valid with collection',
	});

export const fieldAiSnapshotSchema = z.strictObject({
	revision: z.string().min(1).max(128),
	fieldValue: z.unknown().optional(),
	selectionText: z.string().max(AI_FIELD_AI_LIMITS.maxSelectionChars).optional(),
	nodeRef: z
		.string()
		.min(1)
		.max(128)
		.regex(/^\d+(?:\.\d+)*$/, 'nodeRef must be a dotted numeric node path')
		.optional(),
	outline: z.unknown().optional(),
	markdown: z.string().max(AI_FIELD_AI_LIMITS.maxSnapshotChars).optional(),
	document: z.record(z.string(), z.unknown()).optional(),
	siblingData: z.record(z.string(), z.unknown()).optional(),
	id: z.union([z.string().min(1).max(256), z.number()]).optional(),
	formMode: z.enum(['create', 'edit']).optional(),
});

export const fieldAiRequestSchema = z.strictObject({
	target: targetSchema,
	fieldPath: z.string().min(1).max(256),
	actionId: z.string().min(1).max(128),
	mode: z.enum(['field', 'selection', 'node', 'document']),
	snapshot: fieldAiSnapshotSchema,
	input: z.record(z.string(), z.unknown()).optional(),
});

export type ParsedFieldAiRequest = z.infer<typeof fieldAiRequestSchema> & {
	input?: Record<string, unknown>;
};

export function parseFieldAiRequest(raw: unknown): FieldAiRequest {
	const parsed = fieldAiRequestSchema.safeParse(raw);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		const path = issue?.path?.join('.') || 'body';
		throw new FieldAiValidationError(`Invalid field AI request at ${path}: ${issue?.message ?? 'invalid value'}`);
	}
	return parsed.data as FieldAiRequest;
}

export class FieldAiValidationError extends Error {
	readonly safe = true;
	constructor(message: string) {
		super(message);
		this.name = 'FieldAiValidationError';
	}
}

export function validateFieldAiSnapshotSize(snapshot: unknown): void {
	let serialized: string;
	try {
		serialized = JSON.stringify(snapshot ?? null);
	} catch {
		throw new FieldAiValidationError('Field AI snapshot is not serializable.');
	}
	if (serialized.length > AI_FIELD_AI_LIMITS.maxSnapshotChars) {
		throw new FieldAiValidationError(
			`Field AI snapshot exceeds ${AI_FIELD_AI_LIMITS.maxSnapshotChars} characters.`,
		);
	}
}

export function validateFieldAiInputSize(input: Record<string, unknown> | undefined): void {
	if (!input) return;
	let serialized: string;
	try {
		serialized = JSON.stringify(input);
	} catch {
		throw new FieldAiValidationError('Field AI input is not serializable.');
	}
	if (serialized.length > AI_FIELD_AI_LIMITS.maxInputChars) {
		throw new FieldAiValidationError(
			`Field AI input exceeds ${AI_FIELD_AI_LIMITS.maxInputChars} characters.`,
		);
	}
}
