import { defineConfig } from '@flexicms/core/flexi';
import type { Block, Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';

import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * Fixture de la config de consumidor para los checks de campos (`oleada-*`).
 *
 * Sustituye a la antigua `flexicms.config.ts` de la raíz (hoy inexistente). Es
 * una copia recortada de `templates/basic/src/collections/{posts,pages}.ts` y de
 * los bloques globales de `templates/basic/flexicms.config.ts`: el template no se
 * importa porque un test no debe depender de la config de un template (T3.1, T5.1).
 *
 * Diferencias deliberadas con la config del consumidor: sin hooks/endpoints/plugins
 * (loguean en consola y no los usan estos casos) y sin los campos que referencian
 * colecciones ausentes (`post_image`, `post_hero` → `media`; `author` → `users`),
 * para que `validateConfig` valide una config coherente y mínima.
 */
export const globalBlocks: Block[] = [
	{
		slug: 'richContent',
		labels: { singular: 'Contenido enriquecido', plural: 'Contenido enriquecido' },
		fields: [
			{ name: 'content', type: 'textarea', label: 'Contenido', required: true },
			{
				name: 'style',
				type: 'select',
				label: 'Estilo',
				defaultValue: 'body',
				options: [
					{ label: 'Cuerpo', value: 'body' },
					{ label: 'Destacado', value: 'highlight' },
				],
			},
		],
	},
	{
		slug: 'imageBlock',
		labels: { singular: 'Imagen', plural: 'Imágenes' },
		fields: [
			{ name: 'url', type: 'text', label: 'URL', required: true },
			{ name: 'alt', type: 'text', label: 'Alt' },
			{ name: 'caption', type: 'text', label: 'Caption' },
		],
	},
];

export const fixturePosts: Collection = {
	slug: 'posts',
	labels: { singular: 'Post', plural: 'Posts' },
	access: { read: () => true },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'slug', type: 'slug', label: 'Slug', required: true },
		{
			name: 'subtitle',
			type: 'text',
			label: 'Subtitle',
			minLength: 3,
			maxLength: 120,
			admin: {
				placeholder: 'Un breve subtitulo',
				description: "Se muestra solo si 'Mostrar subtitulo' esta activo.",
				condition: (data) => data.show_subtitle === true,
			},
		},
		{ name: 'show_subtitle', type: 'checkbox', label: 'Mostrar subtitulo' },
		{
			name: 'attribution',
			type: 'text',
			label: 'Attribution',
			defaultValue: () => new Date().getFullYear().toString(),
			validate: (value) => /^[a-z0-9\s]+$/i.test(String(value ?? '')) || 'Solo letras y números',
		},
		{
			name: 'body',
			type: 'textarea',
			label: 'Body',
			admin: { placeholder: 'Escribe el contenido', rows: 6 },
		},
		{
			type: 'row',
			label: 'Datos de la fila',
			fields: [
				{ name: 'zone', type: 'text', label: 'Zona', required: true },
				{ name: 'zone_2', type: 'text', label: 'Zona 2', required: true },
				{ name: 'row_note', type: 'textarea', label: 'Nota de fila' },
			],
		},
		{
			type: 'collapsible',
			label: 'Sección auxiliar',
			admin: { initCollapsed: true },
			fields: [
				{ name: 'aux_title', type: 'text', label: 'Título auxiliar' },
				{ name: 'aux_note', type: 'textarea', label: 'Nota auxiliar' },
			],
		},
		{
			name: 'gallery',
			type: 'array',
			label: 'Galería',
			labels: { singular: 'Imagen', plural: 'Imágenes' },
			minRows: 1,
			maxRows: 5,
			admin: {
				addRowLabel: 'Añadir imagen',
				isSortable: true,
				initCollapsed: false,
				rowLabel: 'alt',
			},
			fields: [
				{ name: 'url', type: 'text', label: 'URL', required: true },
				{ name: 'alt', type: 'text', label: 'Alt' },
				{ name: 'caption', type: 'textarea', label: 'Caption', admin: { rows: 2 } },
			],
		},
		{
			name: 'layout',
			type: 'blocks',
			label: 'Layout',
			labels: { singular: 'Bloque', plural: 'Bloques' },
			minRows: 1,
			maxRows: 8,
			admin: { isSortable: true, initCollapsed: true },
			blocks: [
				{
					slug: 'quote',
					labels: { singular: 'Cita', plural: 'Citas' },
					admin: { group: 'Contenido', disableBlockName: true },
					fields: [
						{ name: 'text', type: 'text', label: 'Cita', required: true },
						{ name: 'author', type: 'text', label: 'Autor' },
					],
				},
				{
					slug: 'cta',
					labels: { singular: 'CTA', plural: 'CTAs' },
					admin: { group: 'Conversión' },
					fields: [
						{ name: 'title', type: 'text', label: 'Título', required: true },
						{
							name: 'button_label',
							type: 'text',
							label: 'Texto del botón',
							defaultValue: 'Más info',
						},
						{ name: 'url', type: 'text', label: 'URL' },
					],
				},
			],
		},
		{
			name: 'status',
			type: 'select',
			label: 'Status',
			required: true,
			defaultValue: 'draft',
			options: [
				{ label: 'Borrador', value: 'draft' },
				{ label: 'Publicado', value: 'published' },
				{ label: 'Archivado', value: 'archived' },
			],
		},
		{
			name: 'category',
			type: 'radio',
			label: 'Category',
			options: [
				{ label: 'Noticias', value: 'news' },
				{ label: 'Guías', value: 'guides' },
				{ label: 'Reseñas', value: 'reviews' },
			],
			admin: { layout: 'vertical' },
		},
		{
			name: 'tags',
			type: 'select',
			label: 'Tags',
			hasMany: true,
			options: [
				{ label: 'Guía', value: 'guide' },
				{ label: 'Tutorial', value: 'tutorial' },
				{ label: 'Referencia', value: 'reference' },
			],
		},
		{ name: 'metadata', type: 'json', label: 'Metadata', defaultValue: {} },
		{ name: 'snippet', type: 'code', label: 'Snippet', admin: { language: 'typescript' } },
		{ name: 'published', type: 'checkbox', label: 'Published' },
		{ name: 'rating', type: 'number', label: 'Rating', index: true },
		{
			name: 'address',
			type: 'group',
			label: 'Dirección',
			fields: [
				{ name: 'street', type: 'text', label: 'Calle' },
				{ name: 'city', type: 'text', label: 'Ciudad', required: true },
				{ name: 'zip', type: 'text', label: 'CP' },
				{
					type: 'group',
					label: 'Otros datos de dirección',
					fields: [{ name: 'nested_field', type: 'text', label: 'Nested field', required: true }],
				},
			],
		},
		{
			name: 'location',
			type: 'point',
			label: 'Ubicación',
			admin: { description: 'Coordenadas [longitud, latitud]' },
		},
	],
};

export const fixturePages: Collection = {
	slug: 'pages',
	labels: { singular: 'Page', plural: 'Pages' },
	access: { read: () => true },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{
			type: 'ui',
			label: 'Ayuda',
			admin: {
				description:
					'El <strong>slug</strong> se autogenera del título. <a href="https://docs.astro.build" target="_blank">Docs</a>',
			},
		},
		{ name: 'slug', type: 'slug', label: 'Slug', required: true },
		{ name: 'body', type: 'textarea', label: 'Body' },
		{ name: 'compact', type: 'checkbox', label: 'Diseño compacto' },
		{
			name: 'sections',
			type: 'blocks',
			label: 'Secciones',
			labels: { singular: 'Sección', plural: 'Secciones' },
			blockReferences: ['richContent', 'imageBlock'],
		},
	],
};

// La fixture se define con `defineConfig`, igual que la config de un consumidor:
// eso registra los bloques globales que `blockReferences` resuelve.
export const fieldsAppConfig: FlexiCmsConfig = defineConfig({
	name: 'fields-app-fixture',
	db: new MemoryDatabase(),
	blocks: globalBlocks,
	collections: [fixturePosts, fixturePages],
});
