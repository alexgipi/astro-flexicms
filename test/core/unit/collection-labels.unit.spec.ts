import { describe, expect, it } from 'vitest';
import { getCollection } from '@flexicms/core/flexi/config-helpers';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { getDefaultCollectionLabels, resolveCollectionLabels } from '@flexicms/core/flexi/labels';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

describe('configured collection and field labels', () => {
	it('accepts string and per-language collection labels and field labels', () => {
		const config: FlexiCmsConfig = {
			name: 'labels-test',
			db: {} as FlexiCmsConfig['db'],
			collections: [{
				slug: 'articles',
				labels: {
					singular: { en: 'Article', es: 'Artículo' },
					plural: { en: 'Articles', es: 'Artículos' },
				},
				fields: [
					{ name: 'subtitle', type: 'text', label: { en: 'Subtitle', es: 'Subtítulo' } },
					{ name: 'summary', type: 'text', label: 'Summary' },
				],
			}, {
				slug: 'pages',
				labels: { singular: 'Page', plural: 'Pages' },
				fields: [],
			}],
		};

		expect(validateConfig(config)).toEqual([]);
		expect(toClientField(config.collections[0].fields[0]).label).toEqual({ en: 'Subtitle', es: 'Subtítulo' });
		expect(config.collections[0].fields[1].label).toBe('Summary');
	});

	it('prefers the active language, then the configured fallback, then slug defaults', () => {
		const labels = {
			singular: { en: 'Article', es: 'Artículo' },
			plural: { en: 'Articles' },
		};

		expect(resolveCollectionLabels('articles', labels, 'es', 'en')).toEqual({
			singular: 'Artículo',
			plural: 'Articles',
		});
		expect(resolveCollectionLabels('articles', labels, 'fr', 'de')).toEqual({
			singular: 'Article',
			plural: 'Articles',
		});
		expect(resolveCollectionLabels('articles', undefined, 'es', 'en')).toEqual({
			singular: 'Article',
			plural: 'Articles',
		});
		expect(resolveCollectionLabels('articles', { singular: 'Article', plural: 'Articles' }, 'es', 'en')).toEqual({
			singular: 'Article',
			plural: 'Articles',
		});
	});

	it('materializes labels generated from the slug when a collection omits them', () => {
		const config: FlexiCmsConfig = {
			name: 'defaults-test',
			db: {} as FlexiCmsConfig['db'],
			collections: [{ slug: 'product-categories', fields: [] }],
		};

		expect(getDefaultCollectionLabels('product-categories')).toEqual({
			singular: 'Product Category',
			plural: 'Product Categories',
		});
		expect(getCollection(config, 'product-categories')?.labels).toEqual({
			singular: 'Product Category',
			plural: 'Product Categories',
		});
	});
});
