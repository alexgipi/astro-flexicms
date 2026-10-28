import flexicmsConfig from '../flexicms.config';
import {
	applyProductVariationsMigration,
	planProductVariationsMigration,
	type LegacyVariationRows,
} from '@flexicms/core/commerce/product-variations-migration';

const sourceCollections = [
	'products',
	'product_options',
	'product_option_values',
	'product_variants',
] as const;

async function readLegacyRows(): Promise<LegacyVariationRows> {
	const rows = new Map<string, Record<string, unknown>[]>();
	for (const collection of sourceCollections) {
		rows.set(collection, await flexicmsConfig.db.tableExists(collection)
			? await flexicmsConfig.db.list(collection)
			: []);
	}
	return {
		products: rows.get('products') ?? [],
		productOptions: rows.get('product_options') ?? [],
		productOptionValues: rows.get('product_option_values') ?? [],
		productVariants: rows.get('product_variants') ?? [],
	};
}

const apply = process.argv.includes('--apply');
const rows = await readLegacyRows();
const plan = planProductVariationsMigration(rows);
const hasLegacyProductOptions = rows.products.some((product) => {
	if (Array.isArray(product.options)) return product.options.length > 0;
	if (typeof product.options !== 'string') return false;
	try {
		const parsed: unknown = JSON.parse(product.options);
		return Array.isArray(parsed) && parsed.length > 0;
	} catch {
		return false;
	}
});

console.log(JSON.stringify({
	mode: apply ? 'apply' : 'dry-run',
	counts: plan.counts,
	issues: plan.issues,
	legacyTablesDropped: false,
}, null, 2));

if (!rows.productOptions.length && !rows.productOptionValues.length && !rows.productVariants.length && !hasLegacyProductOptions) {
	console.log('No hay registros legacy de variaciones; no se modificó la base de datos.');
	process.exit(0);
}

if (!apply) {
	if (plan.issues.length) process.exitCode = 2;
	else console.log('Dry-run correcto. Ejecuta pnpm run db:migrate-product-variations -- --apply para aplicar la migración.');
} else {
	if (plan.issues.length) {
		throw new Error(`Migración cancelada; resuelve los problemas del dry-run antes de aplicar (${plan.issues.length}).`);
	}
	const result = await applyProductVariationsMigration(flexicmsConfig.db, flexicmsConfig, rows, plan);
	console.log(JSON.stringify({ applied: result }, null, 2));
	console.log('Se conservaron las tablas legacy y su snapshot en product_variations_legacy_backup.');
}
