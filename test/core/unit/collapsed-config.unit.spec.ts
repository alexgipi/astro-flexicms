import { describe, expect, it } from 'vitest';
import type { CollectionField } from '@flexicms/core/flexi/types';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';

describe('config de plegado: init vs insert', () => {
	it('array propaga initCollapsed e insertCollapsed, incluido false explícito', async () => {
		const field = {
			name: 'gallery',
			type: 'array',
			admin: { initCollapsed: true, insertCollapsed: false },
			fields: [{ name: 'url', type: 'text' }],
		} as unknown as CollectionField;

		const client = toClientField(field);
		expect(client.admin?.initCollapsed).toBe(true);
		expect(client.admin?.insertCollapsed).toBe(false);

		const meta = await toNestedFieldMeta(field);
		expect(meta.initCollapsed).toBe(true);
		expect(meta.insertCollapsed).toBe(false);
	});

	it('blocks propaga field insertCollapsed y el override initCollapsed de cada bloque', async () => {
		const field = {
			name: 'sections',
			type: 'blocks',
			admin: { initCollapsed: true, insertCollapsed: false },
			blocks: [
				{ slug: 'open', admin: { initCollapsed: false }, fields: [{ name: 'title', type: 'text' }] },
				{ slug: 'closed', admin: { initCollapsed: true }, fields: [{ name: 'title', type: 'text' }] },
				{ slug: 'inherit', fields: [{ name: 'title', type: 'text' }] },
			],
		} as unknown as CollectionField;

		const client = toClientField(field);
		expect(client.admin?.initCollapsed).toBe(true);
		expect(client.admin?.insertCollapsed).toBe(false);
		expect(client.blocks?.[0]?.initCollapsed).toBe(false);
		expect(client.blocks?.[1]?.initCollapsed).toBe(true);
		expect(client.blocks?.[2]?.initCollapsed).toBeUndefined();

		const meta = await toNestedFieldMeta(field);
		expect(meta.initCollapsed).toBe(true);
		expect(meta.insertCollapsed).toBe(false);
		expect(meta.blocks?.[0]?.initCollapsed).toBe(false);
		expect(meta.blocks?.[1]?.initCollapsed).toBe(true);
		expect(meta.blocks?.[2]?.initCollapsed).toBeUndefined();
	});

	it('richText propaga initBlocksCollapsed/insertBlocksCollapsed y el override del bloque', async () => {
		const field = {
			name: 'body',
			type: 'richText',
			admin: { initBlocksCollapsed: true, insertBlocksCollapsed: false },
			blocks: [
				{ slug: 'quote', admin: { initCollapsed: false }, fields: [{ name: 'text', type: 'text' }] },
			],
		} as unknown as CollectionField;

		const client = toClientField(field);
		expect(client.admin?.initBlocksCollapsed).toBe(true);
		expect(client.admin?.insertBlocksCollapsed).toBe(false);

		const meta = await toNestedFieldMeta(field);
		expect(meta.initBlocksCollapsed).toBe(true);
		expect(meta.insertBlocksCollapsed).toBe(false);
		expect(meta.blocks?.[0]?.initCollapsed).toBe(false);
	});
});
