import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import {
	parseChangedContentSignal,
	planChangedRefresh,
} from '../../packages/astro/src/lib/admin-changed-refresh';

describe('señal flexicms-changed: refresco selectivo y dirty protegido', () => {
	it('parsea collections/globals como listas únicas de strings no vacíos', () => {
		assert.deepEqual(
			parseChangedContentSignal({
				collections: ['tags', 'tags', '', 42, 'posts'],
				globals: ['settings'],
			}),
			{ collections: ['tags', 'posts'], globals: ['settings'] },
		);
		assert.deepEqual(parseChangedContentSignal({ collections: 'tags' }), {
			collections: [],
			globals: [],
		});
		assert.deepEqual(parseChangedContentSignal(null), { collections: [], globals: [] });
	});

	it('ignora la señal cuando la vista no referencia la colección afectada', () => {
		const payload = { collections: ['tags'], globals: [] };
		assert.equal(
			planChangedRefresh({
				payload,
				view: { collection: 'posts', mode: 'edit' },
				referencedCollections: ['categories', 'users'],
			}),
			'ignore',
		);
		assert.equal(
			planChangedRefresh({
				payload,
				view: { collection: 'categories', mode: 'edit' },
				referencedCollections: [],
			}),
			'ignore',
		);
	});

	it('recarga en silencio la vista propia (form/lista/global) sin dirty', () => {
		const payload = { collections: ['tags'], globals: ['settings'] };
		assert.equal(
			planChangedRefresh({
				payload,
				view: { collection: 'tags', mode: 'list' },
				referencedCollections: [],
				dirty: false,
			}),
			'reload',
		);
		assert.equal(
			planChangedRefresh({
				payload,
				view: { collection: 'tags', mode: 'edit' },
				referencedCollections: [],
			}),
			'reload',
		);
		assert.equal(
			planChangedRefresh({
				payload,
				view: { global: 'settings', mode: 'edit' },
				referencedCollections: [],
			}),
			'reload',
		);
	});

	it('solo refresca options de relationship/join si la referencia cambió y no es la vista propia', () => {
		assert.equal(
			planChangedRefresh({
				payload: { collections: ['categories'], globals: [] },
				view: { collection: 'posts', mode: 'edit' },
				referencedCollections: ['categories', 'tags'],
				dirty: false,
			}),
			'refresh-form',
		);
	});

	it('con dirty nunca machaca: pide toast con acción de recargar', () => {
		assert.equal(
			planChangedRefresh({
				payload: { collections: ['tags'], globals: [] },
				view: { collection: 'tags', mode: 'edit' },
				referencedCollections: [],
				dirty: true,
			}),
			'toast-reload',
		);
		assert.equal(
			planChangedRefresh({
				payload: { collections: ['categories'], globals: [] },
				view: { collection: 'posts', mode: 'edit' },
				referencedCollections: ['categories'],
				dirty: true,
			}),
			'toast-reload',
		);
	});

	it('AdminChat escucha el part, usa el plan y registra admin_refresh_form', () => {
		const source = readFileSync(
			new URL('../../packages/astro/src/components/admin/AI/AdminChat.svelte', import.meta.url),
			'utf8',
		);
		assert.ok(source.includes('CHANGED_DATA_PART_TYPE'));
		assert.ok(source.includes('planChangedRefresh'));
		assert.ok(source.includes('onData'));
		assert.ok(source.includes('refreshForm'));
		assert.ok(source.includes('getReferencedCollections'));
		assert.ok(source.includes('adminRefreshFormTool'));
		assert.ok(source.includes('window.location.reload'));
	});
});
