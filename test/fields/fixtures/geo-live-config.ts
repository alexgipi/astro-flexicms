import { defineConfig } from '@flexicms/core/flexi';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { postgresAdapter } from '@flexicms/db/postgres';

/**
 * Fixture LIVE para los operadores geo de la Local API.
 *
 * `near`/`within`/`intersects` se resuelven en la base de datos, así que este
 * escenario necesita PostgreSQL real (`DATABASE_URL`): no se puede imitar con la
 * DB en memoria sin dejar de probar el adapter. Copia mínima de `posts` del
 * consumidor (`templates/basic/src/collections/posts.ts`), sin importar el
 * template (spec T3.1/T5.1).
 */
const geoPosts: Collection = {
	slug: 'posts',
	labels: { singular: 'Post', plural: 'Posts' },
	access: { read: () => true },
	fields: [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ name: 'slug', type: 'slug', label: 'Slug', required: true },
		{
			type: 'row',
			label: 'Datos de la fila',
			fields: [
				{ name: 'zone', type: 'text', label: 'Zona', required: true },
				{ name: 'zone_2', type: 'text', label: 'Zona 2', required: true },
			],
		},
		{
			name: 'status',
			type: 'select',
			label: 'Status',
			defaultValue: 'draft',
			options: [
				{ label: 'Borrador', value: 'draft' },
				{ label: 'Publicado', value: 'published' },
			],
		},
		{
			name: 'address',
			type: 'group',
			label: 'Dirección',
			fields: [{ name: 'city', type: 'text', label: 'Ciudad' }],
		},
		{
			name: 'gallery',
			type: 'array',
			label: 'Galería',
			labels: { singular: 'Imagen', plural: 'Imágenes' },
			minRows: 1,
			maxRows: 5,
			fields: [{ name: 'url', type: 'text', label: 'URL', required: true }],
		},
		{
			name: 'layout',
			type: 'blocks',
			label: 'Layout',
			labels: { singular: 'Bloque', plural: 'Bloques' },
			minRows: 1,
			blocks: [
				{
					slug: 'quote',
					labels: { singular: 'Cita', plural: 'Citas' },
					fields: [{ name: 'text', type: 'text', label: 'Cita', required: true }],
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

/** Config live: el `db` se crea en `beforeAll` para no abrir conexiones al importar. */
export const createGeoLiveConfig = (connectionString: string): FlexiCmsConfig =>
	defineConfig({
		name: 'geo-live-test',
		secret: 'geo-live-test-secret',
		db: postgresAdapter({ pool: { connectionString }, idType: 'uuid' }),
		collections: [geoPosts],
	});
