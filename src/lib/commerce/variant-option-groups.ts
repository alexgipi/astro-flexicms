import type { FlexiCms } from '../local-api/types';
import type { HookContext } from '../flexi/types';

export interface VariantOptionChoice {
	id: string;
	label: string;
	value: string;
	swatchColor?: string;
}

export interface VariantOptionGroup {
	id: string;
	label: string;
	name: string;
	displayAs: string;
	options: VariantOptionChoice[];
}

export interface VariantOptionGroupsData {
	productTitle: string;
	groups: VariantOptionGroup[];
}

export interface VariantOptionGroupsBootstrap extends VariantOptionGroupsData {
	productID: string;
}

export interface LoadVariantOptionGroupsArgs {
	flexicms: FlexiCms;
	productID: string;
	user?: Record<string, unknown> | null;
	context?: HookContext;
	req?: Request;
}

function record(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: null;
}

function idOf(value: unknown): string | null {
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	const ref = record(value);
	if (!ref) return null;
	return idOf(ref.id ?? ref.value);
}

/** Load the selected product's variant types and each type's reusable option values. */
export function composeVariantTitle(
	productTitle: string,
	groups: readonly VariantOptionGroup[],
	selectedOptionIDs: readonly string[],
): string {
	const selected = new Set(selectedOptionIDs);
	const labels = groups.flatMap((group) => {
		const option = group.options.find((candidate) => selected.has(candidate.id));
		return option ? [option.label] : [];
	});
	return [productTitle.trim() || 'Product', ...labels].join(' — ');
}

export async function loadVariantOptionGroups(args: LoadVariantOptionGroupsArgs): Promise<VariantOptionGroupsData> {
	const { flexicms, productID, user = null, context, req } = args;
	let product: Record<string, unknown> | null = null;
	try {
		product = await flexicms.findByID({
			collection: 'products',
			id: productID,
			depth: 0,
			joins: false,
			overrideAccess: false,
			draft: true,
			user,
			context,
			req,
		});
	} catch {
		product = await flexicms.findByID({
			collection: 'products',
			id: productID,
			depth: 0,
			joins: false,
			overrideAccess: false,
			user,
			context,
			req,
		});
	}
	if (!product) return { productTitle: '', groups: [] };

	const typeIDs = (Array.isArray(product.variantTypes) ? product.variantTypes : [])
		.map(idOf)
		.filter((id): id is string => Boolean(id));
	const uniqueTypeIDs = [...new Set(typeIDs)];

	const groups = await Promise.all(uniqueTypeIDs.map(async (variantTypeID): Promise<VariantOptionGroup | null> => {
		const variantType = await flexicms.findByID({
			collection: 'variantTypes',
			id: variantTypeID,
			depth: 0,
			joins: false,
			overrideAccess: false,
			user,
			context,
			req,
		});
		if (!variantType) return null;

		const result = await flexicms.find({
			collection: 'variantOptions',
			where: { variantType: { equals: variantTypeID } },
			sort: [{ field: 'label', direction: 'asc' }],
			limit: 1000,
			pagination: false,
			depth: 0,
			joins: false,
			overrideAccess: false,
			user,
			context,
			req,
		});

		const options = result.docs.flatMap((doc) => {
			if (typeof doc.label !== 'string' || typeof doc.value !== 'string') return [];
			const option: VariantOptionChoice = {
				id: String(doc.id),
				label: doc.label,
				value: doc.value,
			};
			if (typeof doc.swatchColor === 'string') option.swatchColor = doc.swatchColor;
			return [option];
		});

		return {
			id: variantTypeID,
			label: String(variantType.label ?? variantType.name ?? 'Variant'),
			name: String(variantType.name ?? ''),
			displayAs: String(variantType.displayAs ?? 'dropdown'),
			options,
		};
	}));
	return {
		productTitle: typeof product.title === 'string' ? product.title : '',
		groups: groups.filter((group): group is VariantOptionGroup => group !== null),
	};
}
