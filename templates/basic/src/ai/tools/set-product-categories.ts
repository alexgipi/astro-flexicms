import { z } from 'zod';
import { defineFlexiTool, MAX_BATCH_DOCS } from '@flexicms/ai/server';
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
 * `setProductCategories` (spec `specs/ecommerce/ai-product-flows/` R3):
 * resolves the ancestor chain of the selected `product_categories` through the
 * configured `parent` field (cycle-safe) and writes the resulting category IDs
 * to the product with a single approval. `append` defaults to false (replace);
 * `includeAncestors` defaults to true (leaf + ancestors). In Drafts-enabled
 * products the write targets the latest draft version so the Admin form sees
 * the change without publishing.
 */

const idSchema = z.union([z.string().trim().min(1), z.number()]);

const inputSchema = z.strictObject({
	product: idSchema,
	categories: z.array(idSchema).min(1).max(MAX_BATCH_DOCS),
	includeAncestors: z.boolean().optional(),
	append: z.boolean().optional(),
});

export interface SetProductCategoriesResult {
	product: string;
	categories: string[];
}

export const setProductCategories = defineFlexiTool({
	description:
		'Assign categories to a product with a single explicit approval. Input: { product: id, categories: [categoryId...] (1-25), includeAncestors?: true, append?: false }. Resolves each category ancestor chain through product_categories.parent up to the root (cycle-safe); with includeAncestors (default true) the final selection is leaf + ancestors. append defaults to false (replaces the current products.categories value); append: true unions with the existing categories. With Drafts enabled the update targets the latest draft version. Returns { product, categories } and marks products as changed.',
	inputSchema,
	needsApproval: true,
	execute: async (input, ctx): Promise<SetProductCategoriesResult> => {
		const { flexicms } = ctx;
		const productsCollection = requireCollection(flexicms, 'products');
		const categoriesCollection = requireCollection(flexicms, 'product_categories');
		const includeAncestors = input.includeAncestors !== false;
		const append = input.append === true;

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
		const productId = String(product.id);

		const requestedIds: string[] = [];
		for (const rawId of input.categories) {
			const id = String(rawId);
			if (!requestedIds.includes(id)) requestedIds.push(id);
		}
		if (requestedIds.length === 0) toolError('categories must include at least one category ID');

		const categoryDocs = await findAllDocuments(flexicms, ctx, {
			collection: 'product_categories',
			where: { id: { in: requestedIds } },
			depth: 0,
			joins: false,
		});
		const categoryCache = new Map<string, Record<string, unknown>>();
		for (const doc of categoryDocs) categoryCache.set(String(doc.id), doc);
		const unknownRequested = requestedIds.filter((id) => !categoryCache.has(id));
		if (unknownRequested.length > 0) {
			toolError(
				`Unknown product_categories IDs: ${unknownRequested.join(', ')}. Resolve existing categories with content_find first; never invent IDs.`,
			);
		}

		const finalIds: string[] = [];
		const visited = new Set<string>();
		const addCategory = (id: string): void => {
			if (!visited.has(id)) {
				visited.add(id);
				finalIds.push(id);
			}
		};
		for (const requestedId of requestedIds) {
			let current: string | null = requestedId;
			let depth = 0;
			while (current !== null) {
				if (depth > 100) {
					toolError(`Category ancestry chain is too deep at '${current}'`);
				}
				depth += 1;
				let doc: Record<string, unknown> | null | undefined = categoryCache.get(current);
				if (!doc) {
					try {
						doc = (await flexicms.findByID({
							collection: 'product_categories',
							id: current,
							depth: 0,
							joins: false,
							...baseOperationArgs(ctx),
						})) as Record<string, unknown> | null;
					} catch (error) {
						rethrowToolError(error);
					}
					if (!doc) toolError(`Parent product category '${current}' not found`);
					categoryCache.set(current, doc);
				}
				if (!visited.has(current)) addCategory(current);
				const parentId = relationIdOf(doc.parent);
				if (parentId === null || visited.has(parentId)) break;
				current = parentId;
			}
		}

		const existingIds = append ? idsOf(product.categories) : [];
		const mergedIds: string[] = [];
		for (const id of [...existingIds, ...finalIds]) {
			if (!mergedIds.includes(id)) mergedIds.push(id);
		}
		if (!includeAncestors) {
			// Sin ancestros: solo las categorías pedidas (+ las existentes si append).
			const selected = new Set(requestedIds);
			for (let i = mergedIds.length - 1; i >= 0; i -= 1) {
				const id = mergedIds[i];
				if (!append && !selected.has(id)) mergedIds.splice(i, 1);
				else if (append && !existingIds.includes(id) && !selected.has(id)) mergedIds.splice(i, 1);
			}
		}

		try {
			await flexicms.update({
				collection: 'products',
				id: productId,
				data: { categories: mergedIds },
				...latestReadDraft(flexicms, productsCollection),
				overrideLock: false,
				...baseOperationArgs(ctx),
			});
		} catch (error) {
			rethrowToolError(error);
		}
		ctx.markChanged?.({ collection: 'products' });
		return { product: productId, categories: mergedIds };
	},
	toModelOutput: ({ output }) => {
		const result = output as SetProductCategoriesResult;
		return jsonModelOutput({ product: result.product, categories: result.categories });
	},
});
