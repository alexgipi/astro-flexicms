import { z } from 'zod';
import { defineFlexiTool, runBatchWrite } from '@flexicms/ai/server';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import {
	baseOperationArgs,
	findAllDocuments,
	idsOf,
	jsonModelOutput,
	latestReadDraft,
	relationIdOf,
	requireCollection,
	rethrowToolError,
	toolError,
} from './shared';

/**
 * `generateProductVariants` (spec `specs/ecommerce/ai-product-flows/` R2):
 * server-side cartesian product of the selected options per variant type for a
 * variable product. Creates the missing `variants` documents as drafts (D1:
 * the template configures permissive Drafts, so SKUs are completed by the user
 * on publish) with a single approval and never sends `title` (V9, the server
 * recomputes it). Existing combinations are skipped by `combinationKey` (V8).
 */

/** Cap of combinations generated in one call (aries-safe, exported constant). */
export const MAX_COMBINATIONS = 256;

const idSchema = z.union([z.string().trim().min(1), z.number()]);

const inputSchema = z.strictObject({
	product: idSchema,
	selections: z.record(
		z.string().trim().min(1),
		z.array(idSchema).min(1),
	),
});

export interface GenerateProductVariantsResult {
	created: number;
	skipped: number;
	variants: Array<{ id: string; title: string }>;
	failed?: { index: number; error: string };
}

export function combinationKeyFor(productId: string, optionIds: readonly string[]): string {
	return `v1:${productId}:${[...optionIds].sort().join(',')}`;
}

interface PendingVariant {
	options: string[];
	combinationKey: string;
}

export const generateProductVariants = defineFlexiTool({
	description: `Generate all variant combinations for an existing variable product from explicit option selections per variant type, with a single explicit approval. Input: { product: id, selections: { [variantTypeId]: [variantOptionId...] } } where selections covers every variantType configured on the product and each option belongs to its type. Computes the cartesian product server-side (cap ${MAX_COMBINATIONS} combinations), skips existing combinations by hidden combinationKey (V8) reporting them as skipped, and creates the missing variants as drafts (product + options only: title is never sent because the server recomputes it, and sku is completed by the user when publishing). Returns { created, skipped, variants: [{ id, title }] }. Marks variants as changed.`,
	inputSchema,
	needsApproval: true,
	execute: async (input, ctx): Promise<GenerateProductVariantsResult> => {
		const { flexicms } = ctx;
		const productsCollection = requireCollection(flexicms, 'products');
		const variantsCollection = requireCollection(flexicms, 'variants');

		let product: Record<string, unknown> | null;
		try {
			product = (await flexicms.findByID({
				collection: 'products',
				id: input.product,
				depth: 0,
				joins: false,
				...latestReadDraft(flexicms, productsCollection),
				...baseOperationArgs(ctx),
			})) as Record<string, unknown> | null;
		} catch (error) {
			rethrowToolError(error);
		}
		if (!product) toolError(`Product '${String(input.product)}' not found`);
		if (product.enableVariants !== true) {
			toolError(
				`Product '${String(input.product)}' does not have enableVariants enabled; enable variants and assign variant types first.`,
			);
		}

		const variantTypeIds = idsOf(product.variantTypes);
		if (variantTypeIds.length === 0) {
			toolError(
				`Product '${String(input.product)}' has no variant types configured; assign at least one variant type to the product first.`,
			);
		}
		if (new Set(variantTypeIds).size !== variantTypeIds.length) {
			toolError('The product has duplicate variant type references; fix the product variantTypes first.');
		}
		const rawSelections = input.selections as Record<string, unknown[]>;
		const selectionKeys = Object.keys(rawSelections);
		if (selectionKeys.length === 0) {
			toolError('selections must include at least one variant type');
		}
		const unknownKeys = selectionKeys.filter((key) => !variantTypeIds.includes(key));
		if (unknownKeys.length > 0) {
			toolError(
				`selections contains variant types not configured on this product: ${unknownKeys.join(', ')}. Product variant types: ${variantTypeIds.join(', ')}.`,
			);
		}
		const missingTypes = variantTypeIds.filter((typeId) => {
			const list = rawSelections[typeId];
			return !Array.isArray(list) || list.length === 0;
		});
		if (missingTypes.length > 0) {
			toolError(
				`selections must include at least one option for every variant type of the product. Missing: ${missingTypes.join(', ')}.`,
			);
		}

		const selectionIds = new Map<string, string[]>();
		const seenOptionIds = new Set<string>();
		for (const typeId of variantTypeIds) {
			const list = (rawSelections[typeId] as unknown[]).map((value) => String(value));
			for (const optionId of list) {
				if (seenOptionIds.has(optionId)) {
					toolError(`Option '${optionId}' is repeated in selections; select each option once.`);
				}
				seenOptionIds.add(optionId);
			}
			selectionIds.set(typeId, list);
		}
		const allOptionIds = [...seenOptionIds];

		const optionDocs = await findAllDocuments(flexicms, ctx, {
			collection: 'variantOptions',
			where: { id: { in: allOptionIds } },
			depth: 0,
			joins: false,
		});
		const optionById = new Map<string, Record<string, unknown>>();
		for (const doc of optionDocs) optionById.set(String(doc.id), doc);
		for (const typeId of variantTypeIds) {
			for (const optionId of selectionIds.get(typeId) ?? []) {
				const option = optionById.get(optionId);
				if (!option) toolError(`Variant option '${optionId}' not found`);
				const optionTypeId = relationIdOf(option.variantType);
				if (optionTypeId !== typeId) {
					toolError(
						`Option '${optionId}' does not belong to variant type '${typeId}' (it belongs to '${optionTypeId ?? 'unknown'}').`,
					);
				}
			}
		}

		let combinationCount = 1;
		for (const typeId of variantTypeIds) {
			combinationCount *= (selectionIds.get(typeId) ?? []).length;
		}
		if (combinationCount > MAX_COMBINATIONS) {
			toolError(
				`Too many variant combinations: ${combinationCount} exceeds the maximum of ${MAX_COMBINATIONS} per call. Select fewer options.`,
			);
		}

		let combinations: string[][] = [[]];
		for (const typeId of variantTypeIds) {
			const next: string[][] = [];
			for (const combination of combinations) {
				for (const optionId of selectionIds.get(typeId) ?? []) {
					next.push([...combination, optionId]);
				}
			}
			combinations = next;
		}

		const productId = String(product.id);
		const variantsDrafts = normalizeVersionsConfig(variantsCollection, 'collection').drafts;
		if (!variantsDrafts.enabled || variantsDrafts.validate) {
			toolError(
				'generateProductVariants requires variants Drafts with permissive validation (drafts.validate: false) so new variants can be saved as drafts and SKUs completed on publish.',
			);
		}

		const latestVariants = await findAllDocuments(flexicms, ctx, {
			collection: 'variants',
			where: { product: { equals: productId } },
			depth: 0,
			joins: false,
			showHiddenFields: true,
			...(latestReadDraft(flexicms, variantsCollection) as { draft?: boolean }),
		});
		const existingKeys = new Set<string>();
		for (const variant of latestVariants) {
			if (variant.combinationKey !== undefined && variant.combinationKey !== null) {
				existingKeys.add(String(variant.combinationKey));
			}
		}

		const pending: PendingVariant[] = [];
		let skipped = 0;
		for (const optionIds of combinations) {
			const combinationKey = combinationKeyFor(productId, optionIds);
			if (existingKeys.has(combinationKey)) {
				skipped += 1;
				continue;
			}
			pending.push({ options: optionIds, combinationKey });
		}
		if (pending.length === 0) {
			return { created: 0, skipped, variants: [] };
		}

		let outcome;
		try {
			outcome = await runBatchWrite({
				flexicms,
				req: ctx.req as never,
				items: pending,
				run: async (item, _index, req) =>
					(await flexicms.create({
						collection: 'variants',
						data: {
							product: productId,
							options: item.options,
						},
						draft: true,
						...baseOperationArgs(ctx, req),
					})) as unknown as Record<string, unknown>,
			});
		} catch (error) {
			rethrowToolError(error);
		}

		if (outcome.results.length > 0) {
			ctx.markChanged?.({ collection: 'variants' });
		}
		const variants = outcome.results.map((doc) => ({
			id: String(doc.id),
			title: typeof doc.title === 'string' ? doc.title : '',
		}));
		const result: GenerateProductVariantsResult = {
			created: variants.length,
			skipped,
			variants,
		};
		if (!outcome.ok && outcome.failed) result.failed = outcome.failed;
		return result;
	},
	toModelOutput: ({ output }) => {
		const result = output as GenerateProductVariantsResult;
		return jsonModelOutput({
			created: result.created,
			skipped: result.skipped,
			variants: result.variants,
			...(result.failed ? { failed: result.failed } : {}),
		});
	},
});
