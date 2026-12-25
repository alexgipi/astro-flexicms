import { ensureVariantType } from './ensure-variant-type';
import { generateProductVariants, MAX_COMBINATIONS } from './generate-product-variants';
import { setProductCategories } from './set-product-categories';

/**
 * Recipes de dominio ecommerce del asistente Admin (app-level, spec
 * `specs/ecommerce/ai-product-flows/`). Se registran en `assistants.admin.tools`
 * del template; el core del CMS no las conoce.
 */
export const productTools = {
	ensureVariantType,
	generateProductVariants,
	setProductCategories,
};

export {
	ensureVariantType,
	generateProductVariants,
	setProductCategories,
	MAX_COMBINATIONS,
};
export type {
	EnsureVariantTypeOptionResult,
	EnsureVariantTypeResult,
} from './ensure-variant-type';
export type { GenerateProductVariantsResult } from './generate-product-variants';
export type { SetProductCategoriesResult } from './set-product-categories';
