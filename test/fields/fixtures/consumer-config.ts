import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';

import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * Fixture de config de consumidor para los checks de `pages`.
 *
 * Sustituye al fixture que estos casos tomaban de la antigua `flexicms.config.ts`
 * de la raíz (hoy inexistente). Es una copia recortada del shape del consumidor
 * (`templates/basic/src/collections/pages.ts`): el template NO se importa porque
 * un test no debe depender de la config de un template (spec T3.1, T5.1).
 */
export const consumerPages: Collection = {
	slug: 'pages',
	labels: { singular: 'Page', plural: 'Pages' },
	versions: { drafts: { autosave: true } },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{
			type: 'ui',
			label: 'Ayuda',
			admin: {
				description:
					'El <strong>slug</strong> se autogenera del título. Puedes editarlo a mano desactivando la autogeneración. <a href="https://docs.astro.build" target="_blank">Docs</a>',
				className: 'pages-slug-hint',
			},
		},
		{ name: 'slug', type: 'slug', label: 'Slug', required: true },
		{ name: 'body', type: 'textarea', label: 'Body' },
	],
};

export const consumerConfig: FlexiCmsConfig = {
	name: 'consumer-config-fixture',
	db: new MemoryDatabase(),
	collections: [consumerPages],
};

/** El único campo `ui` de `pages`, tipado para leer `admin.description`. */
export const consumerUiField = consumerPages.fields.find(
	(field) => field.type === 'ui',
) as Extract<Collection, { fields: unknown[] }>['fields'][number] & {
	admin?: { description?: string };
};
