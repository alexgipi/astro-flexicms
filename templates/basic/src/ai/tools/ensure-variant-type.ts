import { z } from 'zod';
import { defineFlexiTool, MAX_BATCH_DOCS, runBatchWrite } from '@flexicms/ai/server';
import {
	baseOperationArgs,
	findAllDocuments,
	jsonModelOutput,
	normalizeText,
	optionValueKey,
	rethrowToolError,
	toolError,
} from './shared';

/**
 * `ensureVariantType` (spec `specs/ecommerce/ai-product-flows/` R1):
 * idempotent variant type + options batch with a single approval. Reuses an
 * existing type by `name` and existing options by `value` inside the type
 * (V2/V8 `valueKey`), creating only what is missing.
 */

const optionInputSchema = z.strictObject({
	label: z.string().trim().min(1).max(160),
	value: z.string().trim().min(1).max(160).optional(),
});

const inputSchema = z.strictObject({
	name: z.string().trim().min(1).max(120),
	label: z.string().trim().min(1).max(160).optional(),
	options: z.array(optionInputSchema).min(1).max(MAX_BATCH_DOCS),
});

export interface EnsureVariantTypeOptionResult {
	id: string;
	label: string;
	value: string;
	created: boolean;
}

export interface EnsureVariantTypeResult {
	variantType: { id: string; name: string };
	created: boolean;
	options: EnsureVariantTypeOptionResult[];
	failed?: { index: number; error: string };
}

type BatchItem =
	| { kind: 'type'; label: string; name: string }
	| { kind: 'option'; label: string; value: string };

export const ensureVariantType = defineFlexiTool({
	description:
		'Create (or reuse) a variant type and its options in one idempotent batch with a single explicit approval. Finds the type by normalized name (variantTypes.name, unique); reuses existing options of that type by value (case-insensitive within the type, V2/V8) and creates only the missing ones. Input options require label and accept value (defaults to the lowercased label). Returns { variantType: { id, name }, created, options: [{ id, label, value, created }] }. Marks variantTypes and variantOptions as changed when it writes.',
	inputSchema,
	needsApproval: true,
	execute: async (input, ctx): Promise<EnsureVariantTypeResult> => {
		const { flexicms } = ctx;
		const name = normalizeText(input.name).toLocaleLowerCase('en-US');
		if (!name) toolError('Variant type name is required');
		const label = input.label ? normalizeText(input.label) : normalizeText(input.name);
		if (!label) toolError('Variant type label is required');

		const preparedOptions: Array<{ label: string; value: string; key: string }> = [];
		const seenKeys = new Map<string, string>();
		for (const option of input.options) {
			const optionLabel = normalizeText(option.label);
			if (!optionLabel) toolError('Each option requires a non-empty label');
			const rawValue =
				option.value !== undefined
					? normalizeText(option.value)
					: optionLabel.toLocaleLowerCase('en-US');
			if (!rawValue) toolError(`Option '${optionLabel}' requires a non-empty value`);
			const key = optionValueKey(rawValue);
			const previousLabel = seenKeys.get(key);
			if (previousLabel !== undefined) {
				toolError(
					`Ambiguous option value '${rawValue}' in the request (labels: '${previousLabel}', '${optionLabel}'). Use one distinct value per option.`,
				);
			}
			seenKeys.set(key, optionLabel);
			preparedOptions.push({ label: optionLabel, value: rawValue, key });
		}

		let existingType: Record<string, unknown> | undefined;
		try {
			const found = await flexicms.find({
				collection: 'variantTypes',
				where: { name: { equals: name } },
				limit: 2,
				pagination: false,
				depth: 0,
				joins: false,
				showHiddenFields: true,
				...baseOperationArgs(ctx),
			});
			const docs = ((found as { docs?: unknown[] } | undefined)?.docs ?? []) as Record<
				string,
				unknown
			>[];
			if (docs.length > 1) {
				const candidates = docs
					.map((doc) => `${String(doc.id)} (${String(doc.label ?? doc.name ?? '')})`)
					.join(', ');
				toolError(
					`Multiple variant types match name '${name}': ${candidates}. Refusing to choose; ask the user which one they mean.`,
				);
			}
			existingType = docs[0];
		} catch (error) {
			rethrowToolError(error);
		}

		const existingOptionsByKey = new Map<string, Record<string, unknown>>();
		if (existingType) {
			const options = await findAllDocuments(flexicms, ctx, {
				collection: 'variantOptions',
				where: { variantType: { equals: String(existingType.id) } },
				depth: 0,
				joins: false,
				showHiddenFields: true,
			});
			for (const option of options) {
				const rawValue =
					typeof option.value === 'string' ? option.value : String(option.value ?? '');
				existingOptionsByKey.set(optionValueKey(rawValue), option);
			}
		}

		const outputOptions: Array<EnsureVariantTypeOptionResult | undefined> = [];
		const missingOptions: Array<{ index: number; label: string; value: string }> = [];
		for (const [index, option] of preparedOptions.entries()) {
			const existing = existingOptionsByKey.get(option.key);
			if (existing) {
				outputOptions[index] = {
					id: String(existing.id),
					label: typeof existing.label === 'string' ? existing.label : option.label,
					value: typeof existing.value === 'string' ? existing.value : option.value,
					created: false,
				};
			} else {
				missingOptions.push({ index, label: option.label, value: option.value });
			}
		}

		const items: BatchItem[] = [];
		if (!existingType) {
			items.push({ kind: 'type', label, name });
		}
		for (const option of missingOptions) {
			items.push({ kind: 'option', label: option.label, value: option.value });
		}

		if (items.length === 0) {
			return {
				variantType: { id: String(existingType!.id), name: String(existingType!.name ?? name) },
				created: false,
				options: outputOptions as EnsureVariantTypeOptionResult[],
			};
		}

		let typeId = existingType ? String(existingType.id) : '';
		let createdOptionsCount = 0;
		const createdOptionResults: EnsureVariantTypeOptionResult[] = [];
		let outcome;
		try {
			outcome = await runBatchWrite({
				flexicms,
				req: ctx.req as never,
				items,
				run: async (item, _index, req) => {
					if (item.kind === 'type') {
						const created = (await flexicms.create({
							collection: 'variantTypes',
							data: { label: item.label, name: item.name },
							...baseOperationArgs(ctx, req),
						})) as unknown as Record<string, unknown>;
						typeId = String(created.id);
						return { kind: 'type' as const, doc: created };
					}
					const created = (await flexicms.create({
						collection: 'variantOptions',
						data: {
							variantType: typeId,
							label: item.label,
							value: item.value,
						},
						...baseOperationArgs(ctx, req),
					})) as unknown as Record<string, unknown>;
					createdOptionsCount += 1;
					return { kind: 'option' as const, doc: created };
				},
			});
		} catch (error) {
			rethrowToolError(error);
		}

		let typeCreated = false;
		for (const result of outcome.results) {
			if (result.kind === 'type') {
				typeCreated = true;
			} else {
				const doc = result.doc;
				createdOptionResults.push({
					id: String(doc.id),
					label: typeof doc.label === 'string' ? doc.label : '',
					value: typeof doc.value === 'string' ? doc.value : '',
					created: true,
				});
			}
		}
		let createdIndex = 0;
		for (const missing of missingOptions) {
			const created = createdOptionResults[createdIndex];
			if (created) {
				outputOptions[missing.index] = created;
				createdIndex += 1;
			}
		}

		if (typeCreated) ctx.markChanged?.({ collection: 'variantTypes' });
		if (createdOptionsCount > 0 || createdOptionResults.length > 0) {
			ctx.markChanged?.({ collection: 'variantOptions' });
		}

		const result: EnsureVariantTypeResult = {
			variantType: { id: typeId, name },
			created: typeCreated,
			options: outputOptions.filter(
				(option): option is EnsureVariantTypeOptionResult => option !== undefined,
			),
		};
		if (!outcome.ok && outcome.failed) result.failed = outcome.failed;
		return result;
	},
	toModelOutput: ({ output }) => {
		const result = output as EnsureVariantTypeResult;
		return jsonModelOutput({
			variantType: result.variantType,
			created: result.created,
			options: result.options.map((option) => ({
				id: option.id,
				label: option.label,
				value: option.value,
				created: option.created,
			})),
			...(result.failed ? { failed: result.failed } : {}),
		});
	},
});
