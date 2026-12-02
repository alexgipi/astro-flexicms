import { defineConfig } from '@flexicms/core/flexi';
import type { Collection, EmailAdapter, EmailMessage, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';

import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * Fixture de la app consumidora para la suite de Local API.
 *
 * Sustituye a la antigua `flexicms.config.ts` de la raíz (hoy inexistente): copia
 * recortada de `templates/basic/src/collections/*` y del global `site_settings` de
 * `templates/basic/flexicms.config.ts`, SIN importar el template (spec T3.1/T5.1).
 *
 * Diferencias deliberadas con el consumidor: `db` en memoria, email en memoria,
 * sin plugins/stripe/messages, sin acceso por rol y sin hooks que loguean. Se
 * conserva la verificación de email (`auth.verify`) porque los casos de login la
 * usan, y `posts.hooks.afterChange` porque los casos de create/duplicate lo
 * verifican.
 */

/** Emails enviados por el adapter de test (se limpia por test). */
export const sentEmails: EmailMessage[] = [];

export const testEmailAdapter: EmailAdapter = {
	defaultFromAddress: 'test@flexicms.dev',
	defaultFromName: 'FlexiCMS test',
	sendEmail: async (message) => {
		sentEmails.push(message);
	},
};

const users: Collection = {
	slug: 'users',
	labels: { singular: 'User', plural: 'Users' },
	auth: {
		verify: {
			generateEmailHTML: ({ token }: { token: string }) => `<p>verify ${token}</p>`,
			generateEmailSubject: () => 'Verify your email',
		},
		forgotPassword: {
			generateEmailHTML: () => '<p>reset</p>',
			generateEmailSubject: () => 'Reset your password',
		},
	},
	admin: { useAsTitle: 'email', defaultColumns: ['id', 'email', 'username', 'name', 'role'] },
	fields: [
		{ name: 'name', type: 'text', label: 'Name', required: true },
		{ name: 'email', type: 'email', label: 'Email', required: true, unique: true },
		{ name: 'username', type: 'text', label: 'Username' },
		{ name: 'role', type: 'text', label: 'Role', defaultValue: 'customer' },
		{ name: 'password', type: 'text', label: 'Password', minLength: 8, hidden: true, writeProtected: true },
		{ name: 'phone', type: 'text', label: 'Teléfono' },
		{
			name: 'addresses',
			type: 'array',
			label: 'Direcciones',
			labels: { singular: 'Dirección', plural: 'Direcciones' },
			fields: [
				{ name: 'label', type: 'text', label: 'Etiqueta' },
				{ name: 'addressLine1', type: 'text', label: 'Dirección', required: true },
				{ name: 'addressLine2', type: 'text', label: 'Piso, puerta, etc.' },
				{ name: 'city', type: 'text', label: 'Ciudad', required: true },
				{ name: 'postalCode', type: 'text', label: 'Código postal', required: true },
				{ name: 'country', type: 'text', label: 'País', required: true },
			],
		},
		{ name: 'marketingOptIn', type: 'checkbox', label: 'Marketing opt-in', defaultValue: false },
		{
			name: 'user_articles',
			type: 'join',
			label: 'User Articles',
			collection: 'articles',
			on: 'author',
			defaultLimit: 5,
			maxDepth: 0,
			defaultSort: '-createdAt',
			admin: { defaultColumns: ['title', 'body', 'createdAt'] },
		},
	],
};

const posts: Collection = {
	slug: 'posts',
	labels: { singular: 'Post', plural: 'Posts' },
	access: { read: () => true },
	admin: { useAsTitle: 'title', defaultColumns: ['id', 'title', 'published', 'author'] },
	hooks: {
		afterChange: [
			({ doc, previousDoc }) => ({
				...(doc ?? {}),
				hooked_after_change: true,
				...(previousDoc?.title !== undefined ? { hooked_prev_title: previousDoc.title } : {}),
			}),
		],
	},
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'slug', type: 'slug', label: 'Slug', required: true },
		{ name: 'body', type: 'textarea', label: 'Body' },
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
			name: 'gallery',
			type: 'array',
			label: 'Galería',
			labels: { singular: 'Imagen', plural: 'Imágenes' },
			minRows: 1,
			maxRows: 5,
			admin: { addRowLabel: 'Añadir imagen', isSortable: true, rowLabel: 'alt' },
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
					fields: [
						{ name: 'text', type: 'text', label: 'Cita', required: true },
						{ name: 'author', type: 'text', label: 'Autor' },
					],
				},
				{
					slug: 'cta',
					labels: { singular: 'CTA', plural: 'CTAs' },
					fields: [
						{ name: 'title', type: 'text', label: 'Título', required: true },
						{ name: 'button_label', type: 'text', label: 'Texto del botón', defaultValue: 'Más info' },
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
		{ name: 'tags', type: 'select', label: 'Tags', hasMany: true, options: [{ label: 'Guía', value: 'guide' }] },
		{ name: 'metadata', type: 'json', label: 'Metadata', defaultValue: {} },
		{ name: 'snippet', type: 'code', label: 'Snippet', admin: { language: 'typescript' } },
		{ name: 'published', type: 'checkbox', label: 'Published' },
		{ name: 'rating', type: 'number', label: 'Rating', index: true },
		{
			name: 'attribution',
			type: 'text',
			label: 'Attribution',
			defaultValue: () => new Date().getFullYear().toString(),
		},
		{
			name: 'author',
			type: 'relationship',
			hasMany: true,
			label: 'Author',
			relationTo: 'users',
			maxDepth: 2,
		},
		{
			name: 'address',
			type: 'group',
			label: 'Dirección',
			fields: [
				{ name: 'street', type: 'text', label: 'Calle' },
				{ name: 'city', type: 'text', label: 'Ciudad', required: true },
				{ name: 'zip', type: 'text', label: 'CP' },
			],
		},
	],
};

const articles: Collection = {
	slug: 'articles',
	labels: { singular: 'Article', plural: 'Articles' },
	access: { read: () => true },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'body', type: 'textarea', label: 'Body' },
		{ name: 'author', type: 'relationship', label: 'Author', relationTo: 'users', maxDepth: 1 },
	],
};

const pages: Collection = {
	slug: 'pages',
	labels: { singular: 'Page', plural: 'Pages' },
	access: { read: () => true },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'slug', type: 'slug', label: 'Slug', useAsSlug: 'title', required: true },
		{ name: 'body', type: 'textarea', label: 'Body' },
		{ name: 'compact', type: 'checkbox', label: 'Diseño compacto' },
	],
};

export const localApiCollections: Collection[] = [posts, users, articles, pages];

export const siteSettingsGlobal: Global = {
	slug: 'site_settings',
	label: 'Site Settings',
	access: { read: () => true },
	fields: [
		{ name: 'company_name', type: 'text', label: 'Company Name', required: true, defaultValue: 'FlexiCMS' },
		{ name: 'tagline', type: 'text', label: 'Tagline', maxLength: 60, defaultValue: 'Hecho con FlexiCMS' },
		{ name: 'featured_user', type: 'relationship', label: 'Featured User', relationTo: 'users' },
	],
};

/**
 * Compone la config de la app para un `db` dado: la suite determinista usa la
 * memoria y la suite live (paridad con REST) usa PostgreSQL contra el mismo
 * servidor de desarrollo.
 */
export const createLocalApiAppConfig = (db: DatabaseAdapter): FlexiCmsConfig =>
	defineConfig({
		name: 'Local API test',
		admin: { user: 'users' },
		secret: 'local-api-test-secret',
		email: testEmailAdapter,
		db,
		collections: localApiCollections,
		globals: [siteSettingsGlobal],
	});

export const localApiAppConfig: FlexiCmsConfig = createLocalApiAppConfig(new MemoryDatabase());

/**
 * `posts` del consumidor exige `zone`/`zone_2` (row) y un mínimo de una fila en
 * `gallery` y un bloque en `layout`: el helper aporta el mínimo válido y cada
 * caso sobrescribe lo que necesita.
 */
export const postData = (data: Record<string, unknown>): Record<string, unknown> => {
	const title = String(data.title ?? 'test');
	const slug = String(data.slug ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
	return {
		zone: 'Zona test',
		zone_2: 'Zona 2 test',
		gallery: [{ url: 'https://example.test/default.jpg', alt: 'default' }],
		layout: [{ blockType: 'quote', text: 'default' }],
		slug,
		...data,
	};
};

/** Page fixture supplies a slug explicitly; Local API no longer autogenerates it. */
export const pageData = (data: Record<string, unknown>): Record<string, unknown> => {
	const title = String(data.title ?? 'test');
	return {
		...data,
		slug: data.slug ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
	};
};
