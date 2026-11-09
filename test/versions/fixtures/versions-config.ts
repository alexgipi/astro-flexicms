import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';

import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * Fixtures de los checks de Versions.
 *
 * `versionsBase` reproduce la base mínima que el script legacy definía inline.
 * `consumerPages` es la fixture equivalente de la colección `pages` de la antigua
 * config de la app raíz (hoy `templates/basic/src/collections/pages.ts`, que no se
 * importa: spec T3.1/T5.1): activa Versions con Drafts y Autosave.
 */
export const versionsBase = {
	name: 'Versions test',
	collections: [{ slug: 'articles', labels: { singular: 'Article', plural: 'Articles' }, fields: [] }],
	globals: [{ slug: 'settings', label: 'Settings', fields: [] }],
	db: new MemoryDatabase(),
} satisfies FlexiCmsConfig;

export const consumerPages: Collection = {
	slug: 'pages',
	labels: { singular: 'Page', plural: 'Pages' },
	versions: { drafts: { autosave: true } },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'slug', type: 'slug', label: 'Slug', required: true },
	],
};
