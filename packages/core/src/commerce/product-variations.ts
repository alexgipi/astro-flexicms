import type { CollectionHookArgs } from '../flexi/types';
import type { Where } from '@flexicms/db';
import { ValidationError } from '../local-api/errors';
import { normalizeVersionsConfig } from '../versions/config';

type RecordValue = Record<string, unknown>;

const isRecord = (value: unknown): value is RecordValue =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** Accept stored IDs, populated relationship documents and draft references. */
export function relationshipID(value: unknown): string | null {
	if (typeof value === 'string' || typeof value === 'number') {
		const id = String(value).trim();
		return id || null;
	}
	if (!isRecord(value)) return null;
	return relationshipID(value.id ?? value.value);
}

export function relationshipIDs(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.map(relationshipID).filter((id): id is string => Boolean(id));
}

function fail(field: string, message: string): never {
	throw new ValidationError([{ field, message }], 'Invalid product variant');
}

function effectiveData(args: CollectionHookArgs): RecordValue {
	return { ...(args.originalDoc ?? {}), ...(args.data ?? {}) };
}

function integerValue(value: unknown): number | null {
	if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
	if (typeof value === 'string' && value.trim() !== '') {
		const parsed = Number(value);
		if (Number.isSafeInteger(parsed)) return parsed;
	}
	return null;
}

/** Shared config validator; accepts the Admin draft's numeric-string representation. */
export function validateEuroCents(value: unknown): true | string {
	if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return true;
	const parsed = integerValue(value);
	if (parsed === null) return 'El importe debe ser un entero en céntimos de EUR.';
	return parsed >= 0 ? true : 'El importe no puede ser negativo.';
}

/** Shared config validator for integer stock/inventory values. */
export function validateInventoryValue(value: unknown): true | string {
	if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return true;
	const parsed = integerValue(value);
	if (parsed === null) return 'Las existencias deben ser un número entero.';
	return parsed >= 0 ? true : 'Las existencias no pueden ser negativas.';
}

function requireFlexicms(args: CollectionHookArgs) {
	const flexicms = args.req?.flexicms;
	if (!flexicms) throw new Error('La validación de variaciones requiere req.flexicms');
	return flexicms;
}

async function findByID(
	args: CollectionHookArgs,
	collection: string,
	id: string,
	options: { draft?: boolean } = {},
): Promise<RecordValue> {
	const doc = await requireFlexicms(args).findByID({
		collection,
		id,
		depth: 0,
		joins: false,
		showHiddenFields: true,
		...(args.req ? { req: args.req } : {}),
		...(options.draft === true ? { draft: true } : {}),
	});
	if (!doc) fail(collection, `No existe el documento relacionado '${id}'.`);
	return doc;
}

function collectionHasDrafts(args: CollectionHookArgs, slug: string): boolean {
	const collection = requireFlexicms(args).config.collections.find((candidate) => candidate.slug === slug);
	return Boolean(collection && normalizeVersionsConfig(collection, 'collection').drafts.enabled);
}

async function findAll(args: CollectionHookArgs, collection: string, where?: Where): Promise<RecordValue[]> {
	const flexicms = requireFlexicms(args);
	const docs: RecordValue[] = [];
	const limit = 100;
	for (let page = 1; ; page += 1) {
		const result = await flexicms.find({
			collection,
			where,
			page,
			limit,
			depth: 0,
			joins: false,
			showHiddenFields: true,
			...(args.req ? { req: args.req } : {}),
		});
		docs.push(...result.docs);
		if (result.docs.length < limit) return docs;
	}
}

async function hasOptions(args: CollectionHookArgs, variantTypeID: string): Promise<boolean> {
	const result = await requireFlexicms(args).find({
		collection: 'variantOptions',
		where: { variantType: { equals: variantTypeID } },
		limit: 1,
		pagination: false,
		depth: 0,
		joins: false,
		...(args.req ? { req: args.req } : {}),
	});
	return result.docs.length > 0;
}

/** Validate the product's Payload-shaped `variantTypes` relationship. */
export async function validateProductVariantTypes(args: CollectionHookArgs): Promise<RecordValue> {
	const data = effectiveData(args);
	const enabled = Boolean(data.enableVariants);
	const variantTypeIDs = relationshipIDs(data.variantTypes);
	const drafts = normalizeVersionsConfig(args.collection, 'collection').drafts;
	const allowIncompleteDraft = drafts.enabled && !drafts.validate && data._status === 'draft';
	if (new Set(variantTypeIDs).size !== variantTypeIDs.length) {
		fail('variantTypes', 'No repitas el mismo tipo de variante en el producto.');
	}
	if (enabled && variantTypeIDs.length === 0 && !allowIncompleteDraft) {
		fail('variantTypes', 'Selecciona al menos un tipo de variante o desactiva las variantes.');
	}

	for (const variantTypeID of variantTypeIDs) {
		await findByID(args, 'variantTypes', variantTypeID);
		if (!allowIncompleteDraft && !(await hasOptions(args, variantTypeID))) {
			fail('variantTypes', 'Cada tipo seleccionado debe tener al menos una opción.');
		}
	}

	const productID = relationshipID(args.id ?? args.originalDoc?.id);
	if (args.operation === 'update' && productID) {
		const variants = await findAll(args, 'variants', { product: { equals: productID } });
	}

	return args.data ?? {};
}

/** Normalize and validate simple-product price and stock values server-side. */
export async function validateProductPricing(args: CollectionHookArgs): Promise<RecordValue> {
	const data = effectiveData(args);
	const patch = { ...(args.data ?? {}) };

	for (const field of ['inventory', 'priceInEUR', 'compareAtPriceInEUR'] as const) {
		if (data[field] === undefined || data[field] === null || data[field] === '') continue;
		const parsed = integerValue(data[field]);
		if (parsed === null) fail(field, field === 'inventory'
			? 'Las existencias deben ser un número entero.'
			: 'El importe debe ser un entero en céntimos de EUR.');
		if (parsed < 0) fail(field, field === 'inventory'
			? 'Las existencias no pueden ser negativas.'
			: 'El importe no puede ser negativo.');
		if (Object.hasOwn(args.data ?? {}, field)) patch[field] = parsed;
	}

	if (data.priceInEUREnabled && (data.priceInEUR === undefined || data.priceInEUR === null || data.priceInEUR === '')) {
		fail('priceInEUR', 'Introduce el precio en EUR o desactiva el precio.');
	}
	return patch;
}

/** Normalize the stable type name and report collisions before the unique index. */
export async function prepareVariantType(args: CollectionHookArgs): Promise<RecordValue> {
	const data = effectiveData(args);
	const label = typeof data.label === 'string' ? data.label.normalize('NFKC').trim() : '';
	const name = typeof data.name === 'string' ? data.name.normalize('NFKC').trim().toLowerCase() : '';
	if (!label) fail('label', 'El nombre visible del tipo es obligatorio.');
	if (!name) fail('name', 'El nombre interno del tipo es obligatorio.');
	const matches = await requireFlexicms(args).find({
		collection: 'variantTypes',
		where: { name: { equals: name } },
		limit: 2,
		pagination: false,
		depth: 0,
		showHiddenFields: true,
		...(args.req ? { req: args.req } : {}),
	});
	const currentID = String(args.id ?? args.originalDoc?.id ?? '');
	if (matches.docs.some((doc) => String(doc.id) !== currentID)) fail('name', 'Ya existe un tipo con ese name.');
	return { ...(args.data ?? {}), label, name };
}

/** Compute a stable uniqueness key for values belonging to a variant type. */
export async function prepareVariantOption(args: CollectionHookArgs): Promise<RecordValue> {
	const data = effectiveData(args);
	const variantTypeID = relationshipID(data.variantType);
	const value = typeof data.value === 'string' ? data.value.normalize('NFKC').trim() : '';
	if (!variantTypeID) fail('variantType', 'Selecciona el tipo al que pertenece esta opción.');
	if (!value) fail('value', 'El valor de la opción es obligatorio.');
	await findByID(args, 'variantTypes', variantTypeID);

	const currentID = String(args.id ?? args.originalDoc?.id ?? '');
	const previousTypeID = relationshipID(args.originalDoc?.variantType);
	if (args.operation === 'update' && previousTypeID && previousTypeID !== variantTypeID) {
		if (await isVariantOptionUsed(args, currentID)) {
			fail('variantType', 'No puedes mover una opción que ya está utilizada a otro tipo.');
		}
	}

	const valueKey = `${variantTypeID}:${value.toLocaleLowerCase('en-US')}`;
	const matches = await requireFlexicms(args).find({
		collection: 'variantOptions',
		where: { valueKey: { equals: valueKey } },
		limit: 2,
		pagination: false,
		depth: 0,
		showHiddenFields: true,
		...(args.req ? { req: args.req } : {}),
	});
	if (matches.docs.some((doc) => String(doc.id) !== currentID)) {
		fail('value', 'Ya existe ese valor para este tipo.');
	}

	return { ...(args.data ?? {}), value, valueKey };
}

async function isVariantOptionUsed(args: CollectionHookArgs, optionID: string): Promise<boolean> {
	if (!optionID) return false;
	const variants = await findAll(args, 'variants');
	return variants.some((variant) => relationshipIDs(variant.options).includes(optionID));
}

/** A type cannot be removed while products or option documents refer to it. */
export async function preventDeleteVariantType(args: CollectionHookArgs): Promise<void> {
	const variantTypeID = relationshipID(args.id ?? args.doc?.id);
	if (!variantTypeID) return;
	const [options, products] = await Promise.all([
		findAll(args, 'variantOptions', { variantType: { equals: variantTypeID } }),
		findAll(args, 'products'),
	]);
	if (options.length || products.some((product) => relationshipIDs(product.variantTypes).includes(variantTypeID))) {
		fail('id', 'No puedes eliminar un tipo que todavía usa un producto o que conserva opciones.');
	}
}

/** Preserve option documents referenced by sellable variants. */
export async function preventDeleteVariantOption(args: CollectionHookArgs): Promise<void> {
	const optionID = relationshipID(args.id ?? args.doc?.id);
	if (optionID && await isVariantOptionUsed(args, optionID)) {
		fail('id', 'No puedes eliminar una opción que todavía usa una variante.');
	}
}

/** Prevent orphaning variants only when their product is permanently removed. */
export async function preventDeleteProductWithVariants(args: CollectionHookArgs): Promise<void> {
	if (args.args?.trash === true) return;
	const productID = relationshipID(args.id ?? args.doc?.id);
	if (!productID) return;
	const variants = await findAll(args, 'variants', { product: { equals: productID } });
	if (variants.length) fail('id', 'No puedes eliminar un producto que todavía tiene variantes.');
}

/** Validate and prepare one independently sellable `variants` document. */
export async function prepareVariant(args: CollectionHookArgs): Promise<RecordValue> {
	const data = effectiveData(args);
	const productID = relationshipID(data.product);
	// Un draft se guarda tal como está, con requeridos vacíos (parity Product:
	// `validateProductVariantTypes.allowIncompleteDraft`). Sin producto o sin
	// opciones (*o con opciones parciales que aún no cubren todos los tipos*) el
	// hook no debe bloquear el guardado del draft: la validación completa corre
	// al publicar.
	const drafts = normalizeVersionsConfig(args.collection, 'collection').drafts;
	const isDraft = drafts.enabled && data._status === 'draft';
	const allowIncompleteDraft = drafts.enabled && !drafts.validate && isDraft;
	if (!productID) {
		if (allowIncompleteDraft) return args.data ?? {};
		fail('product', 'Selecciona el producto de esta variante.');
	}
	// Un draft de variante debe validarse contra el draft del producto cuando
	// existe: si el producto está publicado y sus tipos se añadieron en un draft
	// aún sin publicar, la fila base conserva la configuración publicada antigua.
	const product = await findByID(args, 'products', productID, {
		draft: isDraft && collectionHasDrafts(args, 'products'),
	});
	if (allowIncompleteDraft) {
		const fallbackOptionIDs = relationshipIDs(data.options);
		const variantTypeIDs = relationshipIDs(product.variantTypes);
		if (fallbackOptionIDs.length === 0 || fallbackOptionIDs.length < variantTypeIDs.length) {
			return args.data ?? {};
		}
	}

	const variantTypeIDs = relationshipIDs(product.variantTypes);
	if (variantTypeIDs.length === 0) fail('product', 'El producto no tiene tipos de variante configurados.');
	const optionIDs = relationshipIDs(data.options);
	if (new Set(optionIDs).size !== optionIDs.length) fail('options', 'No repitas una opción en la misma variante.');
	if (optionIDs.length !== variantTypeIDs.length) {
		fail('options', 'Selecciona exactamente una opción por cada tipo del producto.');
	}

	const selectedTypes = new Set<string>();
	const optionDocs: RecordValue[] = [];
	for (const optionID of optionIDs) {
		const option = await findByID(args, 'variantOptions', optionID);
		const typeID = relationshipID(option.variantType);
		if (!typeID || !variantTypeIDs.includes(typeID)) {
			fail('options', 'La variante contiene una opción de un tipo no habilitado en el producto.');
		}
		if (selectedTypes.has(typeID)) fail('options', 'Selecciona como máximo una opción por tipo.');
		selectedTypes.add(typeID);
		optionDocs.push(option);
	}
	if (selectedTypes.size !== variantTypeIDs.length) {
		fail('options', 'Selecciona exactamente una opción por cada tipo del producto.');
	}

	const combinationKey = `v1:${productID}:${[...optionIDs].sort().join(',')}`;
	const flexicms = requireFlexicms(args);
	const matches = await flexicms.find({
		collection: 'variants',
		where: { combinationKey: { equals: combinationKey } },
		limit: 2,
		pagination: false,
		depth: 0,
		showHiddenFields: true,
	});
	const currentID = String(args.id ?? args.originalDoc?.id ?? '');
	if (matches.docs.some((doc) => String(doc.id) !== currentID)) {
		fail('options', 'Ya existe una variante con esta combinación para el producto.');
	}

	const sku = typeof data.sku === 'string' ? data.sku.trim() : '';
	if (sku) {
		const skuMatches = await flexicms.find({
			collection: 'variants',
			where: { sku: { equals: sku } },
			limit: 2,
			pagination: false,
			depth: 0,
		});
		if (skuMatches.docs.some((doc) => String(doc.id) !== currentID)) fail('sku', 'Ya existe una variante con ese SKU.');
	}

	const patch: RecordValue = { ...(args.data ?? {}), combinationKey };
	for (const field of ['inventory', 'priceInEUR', 'compareAtPriceInEUR'] as const) {
		if (data[field] === undefined || data[field] === null || data[field] === '') continue;
		const parsed = integerValue(data[field]);
		if (parsed === null) fail(field, field === 'inventory'
			? 'Las existencias deben ser un número entero.'
			: 'El importe debe ser un entero en céntimos de EUR.');
		if (parsed < 0) fail(field, field === 'inventory'
			? 'Las existencias no pueden ser negativas.'
			: 'El importe no puede ser negativo.');
		if (Object.hasOwn(args.data ?? {}, field)) patch[field] = parsed;
	}
	if (data.priceInEUREnabled && (data.priceInEUR === undefined || data.priceInEUR === null || data.priceInEUR === '')) {
		fail('priceInEUR', 'Introduce el precio en EUR o desactiva el precio.');
	}

	const productTitle = typeof product.title === 'string' ? product.title : 'Product';
	const labels = variantTypeIDs.flatMap((typeID) => {
		const option = optionDocs.find((candidate) => relationshipID(candidate.variantType) === typeID);
		return option && typeof option.label === 'string' ? [option.label] : [];
	});
	patch.title = [productTitle, ...labels].join(' — ');
	return patch;
}
