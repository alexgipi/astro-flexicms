import { describe, expect, it } from 'vitest';
import {
	documentCreateUrl,
	documentItemUrl,
	documentPreviewPayload,
	documentVersionCountUrl,
	documentVersionUrl,
	documentVersionsUrl,
	extractSavedDocument,
	saveMethod,
	schedulePublishPayload,
} from '../../../packages/astro/src/lib/admin/document-endpoints';

describe('document-endpoints', () => {
	it('construye URLs de documento para colección y global', () => {
		expect(documentItemUrl({ entity: 'collection', slug: 'posts', id: 7 })).toBe('/api/posts/7');
		expect(documentItemUrl({ entity: 'global', slug: 'site-settings' })).toBe('/api/globals/site-settings');
		expect(documentCreateUrl('posts')).toBe('/api/posts');
	});

	it('construye URLs de versiones y recuento según la entidad', () => {
		expect(documentVersionsUrl({ entity: 'collection', slug: 'posts', id: 7 })).toBe('/api/posts/versions');
		expect(documentVersionsUrl({ entity: 'global', slug: 'site' })).toBe('/api/globals/site/versions');
		expect(documentVersionUrl({ entity: 'global', slug: 'site' }, 'v1')).toBe('/api/globals/site/versions/v1');
		expect(documentVersionCountUrl({ entity: 'global', slug: 'site' })).toBe('/api/globals/site/versions?limit=1');
		expect(documentVersionCountUrl({ entity: 'collection', slug: 'posts', id: 7 })).toContain(
			'/api/posts/versions?where=',
		);
	});

	it('ramifica método y extracción de respuesta', () => {
		expect(saveMethod('collection', 'edit')).toBe('PATCH');
		expect(saveMethod('collection', 'create')).toBe('POST');
		expect(saveMethod('global', 'edit')).toBe('POST');

		expect(extractSavedDocument('collection', { doc: { id: 1 } })).toEqual({ id: 1 });
		// Un global puede tener un campo llamado `doc`: no debe desempaquetarse.
		expect(extractSavedDocument('global', { doc: { nested: true }, title: 'Site' })).toEqual({
			doc: { nested: true },
			title: 'Site',
		});
	});

	it('construye payloads de preview y schedule-publish con el discriminador correcto', () => {
		expect(documentPreviewPayload({ entity: 'collection', slug: 'posts', id: 7 }, { a: 1 }, 'es')).toEqual({
			collection: 'posts',
			id: 7,
			doc: { a: 1 },
			locale: 'es',
		});
		expect(documentPreviewPayload({ entity: 'global', slug: 'site' }, { a: 1 }, undefined)).toEqual({
			global: 'site',
			doc: { a: 1 },
		});

		const options = { status: 'published' as const, waitUntil: '2030-01-01T00:00:00.000Z', allLocales: true };
		expect(schedulePublishPayload({ entity: 'collection', slug: 'posts', id: 7 }, options)).toEqual({
			collection: 'posts',
			id: '7',
			status: 'published',
			waitUntil: options.waitUntil,
			allLocales: true,
		});
		expect(schedulePublishPayload({ entity: 'global', slug: 'site' }, options)).toEqual({
			global: 'site',
			status: 'published',
			waitUntil: options.waitUntil,
			allLocales: true,
		});
	});
});
