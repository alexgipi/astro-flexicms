import { describe, expect, it } from 'vitest';
import {
	batchDisplayRows,
	documentAdminHref,
	pickDocumentColumns,
} from '../src/document-display';

describe('document-display', () => {
	it('prioriza useAsTitle y defaultColumns y evita id si hay columnas legibles', () => {
		const docs = [
			{
				id: 'p1',
				title: 'Producto de prueba',
				slug: 'producto-de-prueba',
				priceInEUR: 12,
				body: '…',
			},
		];
		const meta = {
			slug: 'products',
			useAsTitle: 'title',
			defaultColumns: ['id', 'title', 'slug', 'priceInEUR'],
			slugField: 'slug',
		};
		expect(pickDocumentColumns(docs, meta)).toEqual(['title', 'slug', 'priceInEUR']);
		// Sin defaultColumns: useAsTitle + slug (sin volcar campos largos como body).
		expect(pickDocumentColumns(docs, { useAsTitle: 'title', slugField: 'slug' })).toEqual([
			'title',
			'slug',
		]);
		// Sin metadata: ignora id y usa las claves de datos disponibles.
		expect(pickDocumentColumns(docs)).toEqual(['title', 'slug', 'priceInEUR', 'body']);
		// Si solo hay id, se usa como último recurso.
		expect(pickDocumentColumns([{ id: 'only' }], { slug: 'media' })).toEqual(['id']);
	});

	it('batchDisplayRows resuelve etiquetas por id y conserva el id interno para enlazar', () => {
		const rows = batchDisplayRows(
			['p1', 'p2'],
			{ p1: { title: 'Producto de prueba', slug: 'producto-de-prueba' } },
			{ slug: 'products', useAsTitle: 'title', slugField: 'slug' },
		);
		expect(rows).toEqual([
			{ id: 'p1', title: 'Producto de prueba', slug: 'producto-de-prueba' },
			{ id: 'p2' },
		]);
		expect(
			pickDocumentColumns(rows, {
				slug: 'products',
				useAsTitle: 'title',
				defaultColumns: ['title', 'slug', 'priceInEUR'],
				slugField: 'slug',
			}),
		).toEqual(['title', 'slug']);
	});

	it('documentAdminHref genera la ruta normal o de papelera y escapa segmentos', () => {
		expect(documentAdminHref('products', 'p1')).toBe('/admin/c/products/p1');
		expect(documentAdminHref('products', 'p/1', { trash: true })).toBe(
			'/admin/c/products/trash/p%2F1',
		);
		expect(documentAdminHref(undefined, 'p1')).toBeUndefined();
		expect(documentAdminHref('products', '')).toBeUndefined();
	});
});
