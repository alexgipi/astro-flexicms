import type { FlexiCms } from '../local-api/types';
import type { Document } from '../local-api/types';
import type { Where } from '@flexicms/db';

const PRICE_EUR_CENTS = 1890;

type SeedProduct = { title: string; slug: string; body: string; skuPrefix: string };

const seedProducts: SeedProduct[] = [
	{ title: 'Collar de peces', slug: 'collar-de-peces', body: 'Collar de acero inoxidable con diseño de peces.', skuPrefix: 'COL-PECES' },
	{ title: 'Collar estrella de mar', slug: 'collar-estrella-de-mar', body: 'Collar de acero inoxidable con diseño de estrella de mar.', skuPrefix: 'COL-ESTRELLA' },
	{ title: 'Collar de mariposas', slug: 'collar-de-mariposas', body: 'Collar de acero inoxidable con diseño de mariposas.', skuPrefix: 'COL-MARIPOSAS' },
];

export interface JewelrySeedSummary {
	productsCreated: number;
	variantsCreated: number;
	variantsUpdated: number;
	variantsUnchanged: number;
}

function record(value: unknown): Document | null {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Document : null;
}

function idOf(value: unknown): string | null {
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	return record(value)?.id !== undefined ? String(record(value)?.id) : null;
}

async function findOne(flexicms: FlexiCms, collection: string, where: Where): Promise<Document | null> {
	const result = await flexicms.find({ collection, where, limit: 2, depth: 0, joins: false, showHiddenFields: true });
	if (result.docs.length > 1) throw new Error(`Más de un documento coincide en '${collection}': ${JSON.stringify(where)}`);
	return result.docs[0] ?? null;
}

async function ensureVariantType(flexicms: FlexiCms): Promise<Document> {
	const existing = await findOne(flexicms, 'variantTypes', { name: { equals: 'finish' } });
	if (existing) {
		if (existing.label !== 'Acabado') throw new Error("El variantType 'finish' ya existe con otro label; no se modificó.");
		return existing;
	}
	return flexicms.create({ collection: 'variantTypes', data: { label: 'Acabado', name: 'finish', displayAs: 'buttons' } });
}

async function ensureVariantOption(flexicms: FlexiCms, variantTypeID: string, value: string, label: string): Promise<Document> {
	const existing = await findOne(flexicms, 'variantOptions', {
		and: [{ variantType: { equals: variantTypeID } }, { value: { equals: value } }],
	});
	if (existing) {
		if (existing.label !== label) throw new Error(`La opción '${value}' ya existe con otro label; no se modificó.`);
		return existing;
	}
	return flexicms.create({ collection: 'variantOptions', data: { variantType: variantTypeID, label, value } });
}

async function ensureProduct(flexicms: FlexiCms, product: SeedProduct, variantTypeID: string): Promise<{ doc: Document; created: boolean }> {
	const existing = await findOne(flexicms, 'products', { slug: { equals: product.slug } });
	if (!existing) {
		const doc = await flexicms.create({
			collection: 'products',
			data: {
				title: product.title,
				slug: product.slug,
				body: product.body,
				enableVariants: true,
				variantTypes: [variantTypeID],
			},
		});
		return { doc, created: true };
	}
	if (existing.title !== product.title) {
		throw new Error(`El slug '${product.slug}' ya pertenece a '${String(existing.title)}'; no se modificó.`);
	}
	const existingTypeIDs = Array.isArray(existing.variantTypes) ? existing.variantTypes.map(idOf).filter(Boolean) : [];
	if (existing.enableVariants === true && existingTypeIDs.length === 1 && existingTypeIDs[0] === variantTypeID) {
		return { doc: existing, created: false };
	}
	if (existingTypeIDs.some((id) => id !== variantTypeID)) {
		throw new Error(`El producto '${product.slug}' usa otros variantTypes; no se modificó.`);
	}
	const linked = await flexicms.find({ collection: 'variants', where: { product: { equals: String(existing.id) } }, limit: 1, pagination: false, depth: 0 });
	if (linked.docs.length) throw new Error(`El producto '${product.slug}' ya tiene variantes con otra configuración; no se modificó.`);
	const doc = await flexicms.update({
		collection: 'products',
		id: String(existing.id),
		data: { enableVariants: true, variantTypes: [variantTypeID] },
	}) as Document;
	return { doc, created: false };
}

async function ensureVariant(
	flexicms: FlexiCms,
	product: SeedProduct,
	productID: string,
	optionID: string,
	finish: 'DORADO' | 'PLATEADO',
): Promise<'created' | 'updated' | 'unchanged'> {
	const sku = `${product.skuPrefix}-${finish}`;
	const existing = await findOne(flexicms, 'variants', { sku: { equals: sku } });
	if (existing) {
		const existingOptions = Array.isArray(existing.options) ? existing.options.map(idOf) : [];
		if (idOf(existing.product) !== productID || existingOptions.length !== 1 || existingOptions[0] !== optionID) {
			throw new Error(`El SKU '${sku}' ya existe con otros datos; no se modificó.`);
		}
		if (existing.priceInEUR === PRICE_EUR_CENTS && existing.priceInEUREnabled === true) return 'unchanged';
		await flexicms.update({
			collection: 'variants',
			id: String(existing.id),
			data: { priceInEUREnabled: true, priceInEUR: PRICE_EUR_CENTS },
		});
		return 'updated';
	}
	await flexicms.create({
		collection: 'variants',
		data: {
			product: productID,
			options: [optionID],
			sku,
			priceInEUREnabled: true,
			priceInEUR: PRICE_EUR_CENTS,
			inventory: 0,
			active: true,
		},
	});
	return 'created';
}

/** Idempotent demo data; never overwrites product identities or existing inventory. */
export async function seedJewelryProducts(flexicms: FlexiCms): Promise<JewelrySeedSummary> {
	const variantType = await ensureVariantType(flexicms);
	const [gold, silver] = await Promise.all([
		ensureVariantOption(flexicms, String(variantType.id), 'dorado', 'Dorado'),
		ensureVariantOption(flexicms, String(variantType.id), 'plateado', 'Plateado'),
	]);
	const summary: JewelrySeedSummary = { productsCreated: 0, variantsCreated: 0, variantsUpdated: 0, variantsUnchanged: 0 };

	for (const productData of seedProducts) {
		const { doc: product, created } = await ensureProduct(flexicms, productData, String(variantType.id));
		summary.productsCreated += Number(created);
		for (const [finish, optionID] of [['DORADO', String(gold.id)], ['PLATEADO', String(silver.id)]] as const) {
			const result = await ensureVariant(flexicms, productData, String(product.id), optionID, finish);
			summary.variantsCreated += Number(result === 'created');
			summary.variantsUpdated += Number(result === 'updated');
			summary.variantsUnchanged += Number(result === 'unchanged');
		}
	}
	return summary;
}
