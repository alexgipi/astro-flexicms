import assert from 'node:assert/strict';
import { it } from 'vitest';
import { preserveDraftKeys } from '@flexicms/core/admin/field-form';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

it('preserves array and nested row keys while taking server-transformed values', () => {
	const field = {
		name: 'items',
		type: 'array',
		fields: [
			{ name: 'label', type: 'text' },
			{
				name: 'details',
				type: 'array',
				fields: [{ name: 'value', type: 'text' }],
			},
		],
	} as unknown as FormFieldMeta;
	const previous = [
		{ _key: 'row-a', label: 'before', details: [{ _key: 'detail-a', value: 'before' }] },
		{ _key: 'row-b', label: 'before', details: [] },
	];
	const fromServer = [
		{ _key: 'fresh-row-a', label: 'after hook', details: [{ _key: 'fresh-detail-a', value: 'after hook' }] },
		{ _key: 'fresh-row-b', label: 'also after hook', details: [] },
		{ _key: 'new-row', label: 'new server row', details: [] },
	];

	assert.deepEqual(preserveDraftKeys(field, previous, fromServer), [
		{ _key: 'row-a', label: 'after hook', details: [{ _key: 'detail-a', value: 'after hook' }] },
		{ _key: 'row-b', label: 'also after hook', details: [] },
		{ _key: 'new-row', label: 'new server row', details: [] },
	]);
});

it('keeps a block key only while the block type remains the same', () => {
	const field = {
		name: 'content',
		type: 'blocks',
		blocks: [
			{ slug: 'textBlock', fields: [{ name: 'text', type: 'text' }] },
			{ slug: 'imageBlock', fields: [{ name: 'url', type: 'text' }] },
		],
	} as unknown as FormFieldMeta;
	const previous = [
		{ _key: 'text-key', blockType: 'textBlock', text: 'before' },
		{ _key: 'old-image-key', blockType: 'imageBlock', url: 'before.png' },
	];
	const fromServer = [
		{ _key: 'new-text-key', blockType: 'textBlock', text: 'after hook' },
		{ _key: 'new-block-key', blockType: 'textBlock', text: 'changed type' },
	];

	assert.deepEqual(preserveDraftKeys(field, previous, fromServer), [
		{ _key: 'text-key', blockType: 'textBlock', text: 'after hook' },
		{ _key: 'new-block-key', blockType: 'textBlock', text: 'changed type' },
	]);
});
