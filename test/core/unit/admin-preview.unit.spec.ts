import { describe, expect, expectTypeOf, it } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type {
	Collection,
	FlexiCmsConfig,
	PreviewFunction,
} from '@flexicms/core/flexi/types';

function config(overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'preview-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [{ slug: 'pages', fields: [] }],
		...overrides,
	};
}

const preview: PreviewFunction = (doc, { locale, req, token }) => {
	// R1.3/R1.4: la función recibe el doc, locale, req.flexicms y token de sesión.
	void req.flexicms.find;
	void locale;
	void token;
	return `/preview/${String(doc.id)}`;
};

describe('Admin preview config (R1)', () => {
	it('acepta preview como función en colecciones y globals', () => {
		const globalPreview: PreviewFunction = async () => null;
		expect(validateConfig(config({
			collections: [{ slug: 'pages', fields: [], admin: { preview } }],
			globals: [{ slug: 'site', label: 'Site', fields: [], admin: { preview: globalPreview } }],
		}))).toEqual([]);
	});

	it('rechaza preview declarado y no-función con el slug del recurso', () => {
		const errors = validateConfig(config({
			collections: [{ slug: 'pages', fields: [], admin: { preview: '/preview' } as any }],
			globals: [{ slug: 'site', label: 'Site', fields: [], admin: { preview: 42 } as any }],
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringMatching(/collection 'pages'\.admin\.preview debe ser una función/),
			expect.stringMatching(/global 'site'\.admin\.preview debe ser una función/),
		]));
	});

	it('tipa la firma (doc, options) y admite retorno síncrono y async', () => {
		const collection: Collection = { slug: 'pages', fields: [], admin: { preview } };
		expectTypeOf(collection.admin?.preview).toEqualTypeOf<PreviewFunction | undefined>();
		expectTypeOf(preview).returns.toEqualTypeOf<
			string | null | undefined | Promise<string | null | undefined>
		>();
	});
});
