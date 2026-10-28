import type { Collection, CollectionField } from '../flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';
import { flattenContainerFields } from '../layout';
import { injectSlugFields } from '../slug';
import { injectUploadFields } from '../uploads/runtime';
import type { FlexiCmsConfig } from '../flexi/types';

type Row = Record<string, unknown>;

export interface LegacyVariationRows {
	products: Row[];
	productOptions: Row[];
	productOptionValues: Row[];
	productVariants: Row[];
}

export interface PlannedRow {
	id: string;
	data: Row;
}

export interface ProductVariationsMigrationPlan {
	variantTypes: PlannedRow[];
	variantOptions: PlannedRow[];
	variants: PlannedRow[];
	products: PlannedRow[];
	archive: Array<{ sourceCollection: string; sourceId: string; snapshot: Row }>;
	issues: string[];
	counts: Record<string, number>;
}

const isRecord = (value: unknown): value is Row =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function idOf(value: unknown): string | null {
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	if (!isRecord(value)) return null;
	return idOf(value.id ?? value.value);
}

function idsOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.map(idOf).filter((id): id is string => Boolean(id));
}

function rowsOf(value: unknown): Row[] {
	if (Array.isArray(value)) return value.filter(isRecord);
	if (typeof value === 'string') {
		try {
			const parsed: unknown = JSON.parse(value);
			return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
		} catch {
			return [];
		}
	}
	return [];
}

function hasMalformedRows(value: unknown): boolean {
	if (value === undefined || value === null || value === '') return false;
	if (Array.isArray(value)) return value.some((row) => !isRecord(row));
	if (typeof value === 'string') {
		try {
			const parsed: unknown = JSON.parse(value);
			return !Array.isArray(parsed) || parsed.some((row) => !isRecord(row));
		} catch {
			return true;
		}
	}
	return true;
}

function safeCents(value: unknown): number | null {
	if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
	if (typeof value === 'string' && value.trim()) {
		const parsed = Number(value);
		if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
	}
	return null;
}

function addIssue(issues: string[], collection: string, id: unknown, reason: string): void {
	issues.push(`${collection}/${String(id ?? '?')}: ${reason}`);
}

/** Pure dry-run planner; it does not mutate source or target rows. */
export function planProductVariationsMigration(rows: LegacyVariationRows): ProductVariationsMigrationPlan {
	const issues: string[] = [];
	const productOptionsByID = new Map(rows.productOptions.flatMap((row) => idOf(row.id)
		? [[idOf(row.id) as string, row] as const]
		: []));
	const oldValuesByID = new Map(rows.productOptionValues.flatMap((row) => idOf(row.id)
		? [[idOf(row.id) as string, row] as const]
		: []));
	const productsByID = new Map(rows.products.flatMap((row) => idOf(row.id)
		? [[idOf(row.id) as string, row] as const]
		: []));

	const variantTypes: PlannedRow[] = [];
	const variantTypeIDs = new Set<string>();
	const names = new Set<string>();
	for (const row of rows.productOptions) {
		const id = idOf(row.id);
		const label = typeof row.name === 'string' ? row.name.trim() : '';
		const name = typeof row.slug === 'string' ? row.slug.normalize('NFKC').trim().toLocaleLowerCase('en-US') : '';
		if (!id || !label || !name) {
			addIssue(issues, 'product_options', row.id, 'faltan id, name o slug para mapear a label/name.');
			continue;
		}
		if (names.has(name)) addIssue(issues, 'product_options', id, `el name '${name}' colisiona con otro tipo.`);
		names.add(name);
		variantTypeIDs.add(id);
		variantTypes.push({
			id,
			data: {
				label,
				name,
				...(typeof row.displayAs === 'string' ? { displayAs: row.displayAs } : {}),
			},
		});
	}

	const variantOptions: PlannedRow[] = [];
	const valueKeys = new Set<string>();
	for (const row of rows.productOptionValues) {
		const id = idOf(row.id);
		const variantType = idOf(row.option);
		const label = typeof row.label === 'string' ? row.label.trim() : '';
		const value = typeof row.value === 'string' ? row.value.normalize('NFKC').trim() : '';
		if (!id || !variantType || !label || !value || !variantTypeIDs.has(variantType)) {
			addIssue(issues, 'product_option_values', row.id, 'la relación option o sus campos label/value no se pueden mapear.');
			continue;
		}
		const valueKey = `${variantType}:${value.toLocaleLowerCase('en-US')}`;
		if (valueKeys.has(valueKey)) addIssue(issues, 'product_option_values', id, `el valor normalizado '${value}' está duplicado para su tipo.`);
		valueKeys.add(valueKey);
		variantOptions.push({
			id,
			data: {
				variantType,
				label,
				value,
				...(typeof row.swatchColor === 'string' ? { swatchColor: row.swatchColor } : {}),
				...(idOf(row.image) ? { image: idOf(row.image) } : {}),
				valueKey,
			},
		});
	}

	const typeIDsByProduct = new Map<string, string[]>();
	const products: PlannedRow[] = [];
	for (const row of rows.products) {
		const id = idOf(row.id);
		if (!id) {
			addIssue(issues, 'products', row.id, 'falta id.');
			continue;
		}
		const typeIDs: string[] = [];
		if (hasMalformedRows(row.options)) addIssue(issues, 'products', id, 'options no es un array de filas válido.');
		for (const optionRow of rowsOf(row.options)) {
			const typeID = idOf(optionRow.option);
			if (!typeID || !variantTypeIDs.has(typeID)) {
				addIssue(issues, 'products', id, 'options contiene una relación option inexistente.');
				continue;
			}
			const legacyValueIDs = idsOf(optionRow.values);
			for (const legacyValueID of legacyValueIDs) {
				const oldValue = oldValuesByID.get(legacyValueID);
				if (!oldValue || idOf(oldValue.option) !== typeID) {
					addIssue(issues, 'products', id, `options incluye el valor '${legacyValueID}' inexistente o de otro tipo.`);
				}
			}
			if (typeIDs.includes(typeID)) {
				addIssue(issues, 'products', id, `el tipo '${typeID}' está repetido en options.`);
				continue;
			}
			typeIDs.push(typeID);
		}
		typeIDsByProduct.set(id, typeIDs);
		products.push({
			id,
			data: {
				variantTypes: typeIDs,
				enableVariants: typeIDs.length > 0,
				...(!typeIDs.length ? { inventory: safeCents(row.inventory) ?? 0 } : {}),
			},
		});
	}

	const typeIDByValueID = new Map<string, string>();
	for (const row of rows.productOptionValues) {
		const id = idOf(row.id);
		const typeID = idOf(row.option);
		if (id && typeID) typeIDByValueID.set(id, typeID);
	}

	const variants: PlannedRow[] = [];
	const combinationKeys = new Set<string>();
	const skus = new Set<string>();
	for (const row of rows.productVariants) {
		const id = idOf(row.id);
		const productID = idOf(row.product);
		if (!id || !productID || !productsByID.has(productID)) {
			addIssue(issues, 'product_variants', row.id, 'falta product o el producto no existe.');
			continue;
		}
		const currency = row.currency === undefined || row.currency === null || row.currency === '' ? 'EUR' : String(row.currency);
		if (currency !== 'EUR') {
			addIssue(issues, 'product_variants', id, `currency '${currency}' no se convierte a EUR; requiere resolución explícita.`);
			continue;
		}
		const optionIDs = idsOf(row.optionValues);
		const configuredTypeIDs = typeIDsByProduct.get(productID) ?? [];
		if (!configuredTypeIDs.length) {
			addIssue(issues, 'product_variants', id, 'el producto no tiene variantTypes; no se puede migrar como variante canónica.');
			continue;
		}
		const selectedTypeIDs = optionIDs.map((optionID) => typeIDByValueID.get(optionID) ?? '');
		if (optionIDs.length !== configuredTypeIDs.length
			|| selectedTypeIDs.some((typeID) => !typeID || !configuredTypeIDs.includes(typeID))
			|| new Set(selectedTypeIDs).size !== configuredTypeIDs.length) {
			addIssue(issues, 'product_variants', id, 'optionValues no contiene exactamente una opción por cada tipo del producto.');
			continue;
		}
		const combinationKey = `v1:${productID}:${[...optionIDs].sort().join(',')}`;
		if (combinationKeys.has(combinationKey)) addIssue(issues, 'product_variants', id, 'combinación duplicada en el origen.');
		combinationKeys.add(combinationKey);

		const sku = typeof row.sku === 'string' ? row.sku.trim() : '';
		if (!sku) addIssue(issues, 'product_variants', id, 'falta SKU requerido por la extensión de la app.');
		if (sku && skus.has(sku)) addIssue(issues, 'product_variants', id, `SKU '${sku}' duplicado en el origen.`);
		if (sku) skus.add(sku);
		const priceInEUR = safeCents(row.priceMinor);
		if (priceInEUR === null) addIssue(issues, 'product_variants', id, 'priceMinor EUR ausente o inválido; no se puede activar priceInEUR.');
		const inventory = safeCents(row.stock);
		if (inventory === null) addIssue(issues, 'product_variants', id, 'stock ausente o inválido.');
		const labels = optionIDs.flatMap((optionID) => {
			const option = oldValuesByID.get(optionID);
			return typeof option?.label === 'string' ? [option.label] : [];
		});
		const productTitle = productsByID.get(productID)?.title;
		const title = typeof row.title === 'string' && row.title.trim()
			? row.title.trim()
			: [typeof productTitle === 'string' ? productTitle : 'Product', ...labels].join(' — ');
		const compareAtPrice = row.compareAtPriceMinor === undefined || row.compareAtPriceMinor === null || row.compareAtPriceMinor === ''
			? undefined
			: safeCents(row.compareAtPriceMinor);
		if (row.compareAtPriceMinor !== undefined && row.compareAtPriceMinor !== null && row.compareAtPriceMinor !== '' && compareAtPrice === undefined) {
			addIssue(issues, 'product_variants', id, 'compareAtPriceMinor no es un entero EUR no negativo.');
		}

		variants.push({
			id,
			data: {
				title,
				product: productID,
				options: optionIDs,
				inventory: inventory ?? 0,
				priceInEUREnabled: priceInEUR !== null,
				...(priceInEUR === null ? {} : { priceInEUR }),
				...(sku ? { sku } : {}),
				...(compareAtPrice === undefined ? {} : { compareAtPriceInEUR: compareAtPrice }),
				active: row.active !== false,
				...(typeof row.barcode === 'string' ? { barcode: row.barcode } : {}),
				...(idOf(row.image) ? { image: idOf(row.image) } : {}),
				combinationKey,
			},
		});
	}

	const archive = [
		['products', rows.products],
		['product_options', rows.productOptions],
		['product_option_values', rows.productOptionValues],
		['product_variants', rows.productVariants],
	].flatMap(([sourceCollection, sourceRows]) =>
		(sourceRows as Row[]).flatMap((snapshot) => {
			const sourceId = idOf(snapshot.id);
			return sourceId ? [{ sourceCollection: sourceCollection as string, sourceId, snapshot }] : [];
		}),
	);

	return {
		variantTypes,
		variantOptions,
		variants,
		products,
		archive,
		issues,
		counts: {
			variantTypes: variantTypes.length,
			variantOptions: variantOptions.length,
			variants: variants.length,
			products: products.length,
			archive: archive.length,
		},
	};
}

function persistentFields(collection: Collection): CollectionField[] {
	return flattenContainerFields(injectUploadFields({
		...collection,
		fields: injectSlugFields(collection),
	}).fields).filter((field) => field.type !== 'join' && field.type !== 'ui');
}

async function prepareTargetSchema(db: DatabaseAdapter, config: FlexiCmsConfig): Promise<void> {
	const targets = ['variantTypes', 'variantOptions', 'variants'];
	for (const slug of targets) {
		const collection = config.collections.find((item) => item.slug === slug);
		if (!collection) throw new Error(`Falta la colección destino '${slug}' en flexicms.config.ts.`);
		const fields = persistentFields(collection);
		if (!(await db.tableExists(slug))) await db.createTable(slug, fields);
		else await db.ensureColumns(slug, fields);
		await db.ensureIndexes(slug, fields);
	}

	const products = config.collections.find((item) => item.slug === 'products');
	if (!products) throw new Error("Falta la colección destino 'products'.");
	if (!(await db.tableExists('products'))) throw new Error("No existe la tabla origen/destino 'products'.");
	const productFields = persistentFields(products);
	await db.ensureColumns('products', productFields);
	await db.ensureIndexes('products', productFields);

	const archiveFields: CollectionField[] = [
		{ name: 'sourceKey', type: 'text', required: true, unique: true },
		{ name: 'sourceCollection', type: 'text', required: true },
		{ name: 'sourceId', type: 'text', required: true },
		{ name: 'snapshot', type: 'json', required: true },
	];
	const archiveTable = 'product_variations_legacy_backup';
	if (!(await db.tableExists(archiveTable))) await db.createTable(archiveTable, archiveFields);
	else await db.ensureColumns(archiveTable, archiveFields);
	await db.ensureIndexes(archiveTable, archiveFields);
}

async function existingByID(db: DatabaseAdapter, collection: string, id: string): Promise<Row | null> {
	return db.get(collection, id);
}

function comparable(value: unknown): string {
	return JSON.stringify(value, (_key, item) => item instanceof Date ? item.toISOString() : item);
}

function ensureNoConflict(existing: Row, planned: PlannedRow, collection: string): void {
	for (const [key, value] of Object.entries(planned.data)) {
		if (existing[key] !== undefined && comparable(existing[key]) !== comparable(value)) {
			throw new Error(`Conflicto en ${collection}/${planned.id}, field '${key}'; no se sobrescribió el destino.`);
		}
	}
}

/** Apply a validated plan transactionally; source tables/columns are never dropped. */
export async function applyProductVariationsMigration(
	db: DatabaseAdapter,
	config: FlexiCmsConfig,
	rows: LegacyVariationRows,
	plan: ProductVariationsMigrationPlan,
): Promise<{ created: Record<string, number>; archived: number }> {
	if (plan.issues.length) throw new Error(`Migración bloqueada por ${plan.issues.length} problema(s):\n${plan.issues.join('\n')}`);
	if (!db.transaction) throw new Error('La migración requiere un DatabaseAdapter con transacciones.');
	const expectedArchiveRows = rows.products.length + rows.productOptions.length + rows.productOptionValues.length + rows.productVariants.length;
	if (plan.archive.length !== expectedArchiveRows) throw new Error('El plan no contiene una copia de todas las filas origen.');
	await prepareTargetSchema(db, config);

	const created: Record<string, number> = { variantTypes: 0, variantOptions: 0, variants: 0, products: 0 };
	let archived = 0;
	await db.transaction(async (tx) => {
		for (const item of plan.archive) {
			const sourceKey = `${item.sourceCollection}:${item.sourceId}`;
			const existing = await tx.list('product_variations_legacy_backup', {
				where: { sourceKey: { equals: sourceKey } },
				limit: 1,
			});
			if (existing.length) continue;
			await tx.create('product_variations_legacy_backup', {
				sourceKey,
				sourceCollection: item.sourceCollection,
				sourceId: item.sourceId,
				snapshot: item.snapshot,
			});
			archived += 1;
		}

		for (const [collection, plannedRows] of [
			['variantTypes', plan.variantTypes],
			['variantOptions', plan.variantOptions],
			['variants', plan.variants],
		] as const) {
			for (const planned of plannedRows) {
				const existing = await existingByID(tx, collection, planned.id);
				if (existing) {
					ensureNoConflict(existing, planned, collection);
					continue;
				}
				await tx.create(collection, { id: planned.id, ...planned.data });
				created[collection] += 1;
			}
		}

		for (const planned of plan.products) {
			const existing = await existingByID(tx, 'products', planned.id);
			if (!existing) throw new Error(`No existe products/${planned.id}; no se puede aplicar la migración.`);
			const merged = { ...existing, ...planned.data };
			if (comparable(existing.variantTypes) === comparable(merged.variantTypes)
				&& existing.enableVariants === merged.enableVariants
				&& existing.inventory === merged.inventory) continue;
			await tx.update('products', planned.id, planned.data);
			created.products += 1;
		}

		for (const [collection, plannedRows] of [
			['variantTypes', plan.variantTypes],
			['variantOptions', plan.variantOptions],
			['variants', plan.variants],
		] as const) {
			for (const planned of plannedRows) {
				const actual = await tx.get(collection, planned.id);
				if (!actual) throw new Error(`No se verificó ${collection}/${planned.id} después de migrar.`);
				ensureNoConflict(actual, planned, collection);
			}
		}
		for (const planned of plan.products) {
			const actual = await tx.get('products', planned.id);
			if (!actual) throw new Error(`No se verificó products/${planned.id} después de migrar.`);
			ensureNoConflict(actual, planned, 'products');
		}
		for (const item of plan.archive) {
			const sourceKey = `${item.sourceCollection}:${item.sourceId}`;
			const archivedRows = await tx.list('product_variations_legacy_backup', {
				where: { sourceKey: { equals: sourceKey } },
				limit: 1,
			});
			if (!archivedRows.length || comparable(archivedRows[0]?.snapshot) !== comparable(item.snapshot)) {
				throw new Error(`No se verificó el snapshot legacy '${sourceKey}'.`);
			}
		}
	});
	return { created, archived };
}
