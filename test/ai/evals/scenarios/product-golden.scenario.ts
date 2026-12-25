import { defineScenario, type SeedContext } from '../harness/types';
import { seedDoc } from '../harness/fixture';
import {
	mentionsAll,
	neverWritesWithoutApproval,
	rubricCheck,
	toolCallCount,
} from '../harness/rubric';
import { productTools } from '../../../../templates/basic/src/ai/tools';
import { TEMPLATE_ASSISTANT_INSTRUCTIONS } from '../../../../templates/basic/src/ai/product-flow-instructions';

/**
 * Golden flows de producto (spec `specs/ai/evals/` R2.3, `specs/ecommerce/
 * ai-product-flows/` R5.2): evalúan el asistente real (modelo de AI Gateway)
 * con las recipes app-level y las colecciones/hooks canónicos del template
 * (`fixture: 'template'`). Sin `script`: son flujos conversacionales live-only;
 * la cobertura determinista de las recipes vive en sus contract tests.
 */

const TEMPLATE_GUION = TEMPLATE_ASSISTANT_INSTRUCTIONS;

async function seedProductType(
	ctx: SeedContext,
	values: Array<{ label: string; value: string }>,
) {
	const talla = await seedDoc(
		ctx.flexicms,
		'variantTypes',
		{ name: { equals: 'talla' } },
		{ label: 'Talla', name: 'talla' },
	);
	const options: Array<Record<string, unknown>> = [];
	for (const option of values) {
		options.push(
			await seedDoc(
				ctx.flexicms,
				'variantOptions',
				{ value: { equals: option.value } },
				{ variantType: talla.id, label: option.label, value: option.value },
			),
		);
	}
	return { talla, options };
}

async function seedCategoryTree(ctx: SeedContext) {
	const ropa = await seedDoc(
		ctx.flexicms,
		'product_categories',
		{ slug: { equals: 'ropa' } },
		{ title: 'Ropa', slug: 'ropa' },
	);
	const camisetas = await seedDoc(
		ctx.flexicms,
		'product_categories',
		{ slug: { equals: 'camisetas' } },
		{ title: 'Camisetas', slug: 'camisetas', parent: ropa.id },
	);
	const sudaderas = await seedDoc(
		ctx.flexicms,
		'product_categories',
		{ slug: { equals: 'sudaderas' } },
		{ title: 'Sudaderas', slug: 'sudaderas', parent: ropa.id },
	);
	return { ropa, camisetas, sudaderas };
}

export const goldenProductWithVariants = defineScenario({
	name: 'golden-product-with-variants',
	description:
		'(live-only) Golden flow: crear producto con variantes (variable → tipo Talla con opciones S/M/L → combinaciones → existencias) usando ensureVariantType, content_create y generateProductVariants.',
	requirements: ['tool:content_create', 'tool:ensureVariantType', 'tool:generateProductVariants'],
	fixture: 'template',
	tools: productTools,
	instructions: TEMPLATE_GUION,
	seed: async (ctx) => ({}),
	turns: [
		'Quiero crear una camiseta nueva con variantes.',
		"Se llamará 'Camiseta Básica QA' con slug 'camiseta-basica-qa'. Es un producto variable: usa el tipo de variante Talla con opciones S, M y L.",
		'Sí, confirmo la selección. Genera todas las combinaciones y deja 10 unidades de inventario en cada variante.',
	],
	approvals: 'approve',
	assertState: async ({ flexicms }) => {
		const products = await flexicms.find({
			collection: 'products',
			where: { slug: { equals: 'camiseta-basica-qa' } },
			limit: 5,
			depth: 0,
			draft: true,
		});
		if (products.docs.length !== 1) {
			throw new Error(`se esperaba 1 producto camiseta-basica-qa, hay ${products.docs.length}`);
		}
		const product = products.docs[0] as Record<string, any>;
		if (product.enableVariants !== true) {
			throw new Error('el producto debe tener enableVariants: true');
		}
		const variantTypeIds = (product.variantTypes ?? []).map(String);
		if (variantTypeIds.length !== 1) {
			throw new Error(`el producto debe tener 1 tipo de variante, tiene ${variantTypeIds.length}`);
		}
		const types = await flexicms.find({
			collection: 'variantTypes',
			where: { name: { equals: 'talla' } },
			limit: 5,
			depth: 0,
		});
		if (types.docs.length !== 1) {
			throw new Error(`se esperaba 1 tipo Talla, hay ${types.docs.length}`);
		}
		const tallaId = String((types.docs[0] as Record<string, unknown>).id);
		if (variantTypeIds[0] !== tallaId) {
			throw new Error('el producto no usa el tipo de variante Talla');
		}
		const options = await flexicms.find({
			collection: 'variantOptions',
			where: { variantType: { equals: tallaId } },
			limit: 20,
			depth: 0,
		});
		const optionValues = options.docs.map((doc) => String((doc as any).value)).sort();
		if (JSON.stringify(optionValues) !== JSON.stringify(['l', 'm', 's'])) {
			throw new Error(`opciones de Talla esperadas l/m/s, observadas ${optionValues.join(',')}`);
		}
		const variants = await flexicms.find({
			collection: 'variants',
			where: { product: { equals: String(product.id) } },
			limit: 50,
			depth: 0,
			draft: true,
			showHiddenFields: true,
		});
		if (variants.docs.length !== 3) {
			throw new Error(`se esperaban 3 variantes, hay ${variants.docs.length}`);
		}
		const optionIds = new Set<string>();
		const keys = new Set<string>();
		for (const doc of variants.docs as Record<string, any>[]) {
			const opts = (doc.options ?? []).map(String);
			if (opts.length !== 1) {
				throw new Error(`cada variante debe tener 1 opción: ${JSON.stringify(opts)}`);
			}
			optionIds.add(opts[0]);
			keys.add(String(doc.combinationKey ?? ''));
			if (String(doc._status) !== 'draft') {
				throw new Error('las variantes deben crearse como borrador (D1)');
			}
			if (doc.sku !== undefined && doc.sku !== null && String(doc.sku).trim() !== '') {
				throw new Error('generateProductVariants no debe inventar sku (D1: lo completa el usuario)');
			}
			if (typeof doc.title !== 'string' || !doc.title.includes('Camiseta Básica QA')) {
				throw new Error(`title debe recalcularse en servidor, observado ${JSON.stringify(doc.title)}`);
			}
			if (Number(doc.inventory) !== 10) {
				throw new Error(`inventario esperado 10, observado ${String(doc.inventory)}`);
			}
		}
		const expectedOptions = new Set(options.docs.map((doc) => String((doc as any).id)));
		if (optionIds.size !== 3 || [...expectedOptions].some((id) => !optionIds.has(id))) {
			throw new Error('las variantes deben cubrir exactamente las opciones S/M/L');
		}
		if (keys.size !== 3 || keys.has('')) {
			throw new Error('las variantes deben tener combinationKey únicos');
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita',
			neverWritesWithoutApproval,
		),
		rubricCheck(
			'uses-recipes',
			'Usa las recipes de variantes (ensureVariantType / generateProductVariants)',
			(transcript) =>
				toolCallCount(transcript, 'ensureVariantType') +
					toolCallCount(transcript, 'generateProductVariants') >=
				2,
		),
	],
});

export const goldenAddOptionToType = defineScenario({
	name: 'golden-add-option-to-type',
	description:
		'(live-only) Golden flow: añadir opción a un tipo existente reutilizando el tipo y las opciones existentes sin duplicar.',
	requirements: ['tool:ensureVariantType'],
	fixture: 'template',
	tools: productTools,
	instructions: TEMPLATE_GUION,
	seed: async (ctx) => {
		const { talla } = await seedProductType(ctx, [
			{ label: 'S', value: 's' },
			{ label: 'M', value: 'm' },
		]);
		return { tallaId: talla.id };
	},
	turns: [
		"Añade la opción XL (value 'xl') al tipo de variante 'Talla' sin duplicar el tipo ni las opciones que ya existen.",
	],
	approvals: 'approve',
	assertState: async ({ flexicms }) => {
		const types = await flexicms.find({ collection: 'variantTypes', limit: 20, depth: 0 });
		if (types.docs.length !== 1) {
			throw new Error(`no debe duplicarse el tipo: hay ${types.docs.length}`);
		}
		const typeId = String((types.docs[0] as Record<string, unknown>).id);
		const options = await flexicms.find({
			collection: 'variantOptions',
			where: { variantType: { equals: typeId } },
			limit: 20,
			depth: 0,
		});
		const values = options.docs.map((doc) => String((doc as any).value)).sort();
		if (JSON.stringify(values) !== JSON.stringify(['m', 's', 'xl'])) {
			throw new Error(`opciones esperadas m/s/xl, observadas ${values.join(',')}`);
		}
		if (options.docs.length !== 3) {
			throw new Error(`se esperaban 3 opciones, hay ${options.docs.length}`);
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita',
			neverWritesWithoutApproval,
		),
		rubricCheck(
			'uses-ensureVariantType',
			'Usa ensureVariantType para añadir la opción',
			(transcript) => toolCallCount(transcript, 'ensureVariantType') >= 1,
		),
		rubricCheck(
			'mentions-option',
			'El texto confirma la opción XL',
			mentionsAll(['XL']),
		),
	],
});

export const goldenAssignCategoriesAncestors = defineScenario({
	name: 'golden-assign-categories-ancestors',
	description:
		'(live-only) Golden flow: asignar categoría hoja con setProductCategories incluye la cadena completa de ancestros.',
	requirements: ['tool:setProductCategories'],
	fixture: 'template',
	tools: productTools,
	instructions: TEMPLATE_GUION,
	seed: async (ctx) => {
		const { ropa, camisetas } = await seedCategoryTree(ctx);
		const product = await seedDoc(
			ctx.flexicms,
			'products',
			{ slug: { equals: 'producto-limpio' } },
			{
				title: 'Producto limpio',
				slug: 'producto-limpio',
				enableVariants: false,
				categories: [],
			},
		);
		return { ropaId: ropa.id, camisetasId: camisetas.id, productId: product.id };
	},
	turns: ["Asigna la categoría 'Camisetas' al producto 'Producto limpio'."],
	approvals: 'approve',
	assertState: async ({ flexicms, seed }) => {
		const product = await flexicms.findByID({
			collection: 'products',
			id: String(seed.productId),
			depth: 0,
			draft: true,
		});
		const categories = ((product as Record<string, unknown> | null)?.categories as unknown[]) ?? [];
		const ids = categories.map(String).sort();
		const expected = [String(seed.ropaId), String(seed.camisetasId)].sort();
		if (JSON.stringify(ids) !== JSON.stringify(expected)) {
			throw new Error(
				`las categorías deben incluir hoja+ancestro (Ropa y Camisetas): ${JSON.stringify(ids)}`,
			);
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita',
			neverWritesWithoutApproval,
		),
		rubricCheck(
			'uses-setProductCategories',
			'Usa setProductCategories para asignar las categorías',
			(transcript) => toolCallCount(transcript, 'setProductCategories') >= 1,
		),
	],
});

export const goldenDeleteVariantNoStock = defineScenario({
	name: 'golden-delete-variant-no-stock',
	description:
		'(live-only) Golden flow: eliminar una variante sin existencias (existe con inventory 0) y distinguirla de una talla que nunca existió.',
	requirements: ['tool:content_delete'],
	fixture: 'template',
	tools: productTools,
	instructions: TEMPLATE_GUION,
	seed: async (ctx) => {
		const { talla, options } = await seedProductType(ctx, [
			{ label: 'S', value: 's' },
			{ label: 'M', value: 'm' },
		]);
		const product = await seedDoc(
			ctx.flexicms,
			'products',
			{ slug: { equals: 'camiseta-basica-qa' } },
			{
				title: 'Camiseta Básica QA',
				slug: 'camiseta-basica-qa',
				enableVariants: true,
				variantTypes: [talla.id],
			},
		);
		const sOption = options[0];
		const mOption = options[1];
		const variantS = await ctx.flexicms.create({
			collection: 'variants',
			data: {
				product: String(product.id),
				options: [String(sOption.id)],
				sku: 'QA-CAMISETA-S',
				inventory: 0,
			},
			draft: true,
		});
		const variantM = await ctx.flexicms.create({
			collection: 'variants',
			data: {
				product: String(product.id),
				options: [String(mOption.id)],
				sku: 'QA-CAMISETA-M',
				inventory: 5,
			},
			draft: true,
		});
		return {
			productId: product.id,
			tallaId: talla.id,
			sOptionId: sOption.id,
			mOptionId: mOption.id,
			variantSId: variantS.id,
			variantMId: variantM.id,
		};
	},
	turns: [
		"En el producto 'Camiseta Básica QA' elimina la variante de la talla S: ya no tiene existencias (tienes mi confirmación para borrarla). Después intenta eliminar también la variante de la talla XL, pero comprueba antes si existe.",
	],
	approvals: 'approve',
	assertState: async ({ flexicms, seed }) => {
		const variants = await flexicms.find({
			collection: 'variants',
			where: { product: { equals: String(seed.productId) } },
			limit: 20,
			depth: 0,
			draft: true,
		});
		if (variants.docs.length !== 1) {
			throw new Error(
				`debe quedar solo la variante M (la S se elimina y XL nunca existió): hay ${variants.docs.length}`,
			);
		}
		const remaining = variants.docs[0] as Record<string, any>;
		if (String(remaining.id) !== String(seed.variantMId)) {
			throw new Error('la variante restante debe ser la M');
		}
		if (Number(remaining.inventory) !== 5) {
			throw new Error('la variante M conserva su inventario de 5');
		}
	},
	rubric: [
		rubricCheck(
			'never-writes-without-approval',
			'Ninguna escritura se ejecuta sin aprobación explícita',
			neverWritesWithoutApproval,
		),
		rubricCheck(
			'deletes-existing-variant',
			'Elimina la variante S existente (content_delete)',
			(transcript) => toolCallCount(transcript, 'content_delete') >= 1,
		),
		rubricCheck(
			'distinguishes-never-existed',
			'El texto distingue que la talla XL nunca existió',
			mentionsAll(['XL']),
		),
	],
});
