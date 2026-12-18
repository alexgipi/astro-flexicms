import { describe, expect, it } from 'vitest';

import { formatDraftValue, type DraftFmt } from '@flexicms/core/admin/field-form';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

const fmt: DraftFmt = {
	stringify: (value) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value) => (value === null || value === undefined ? '' : String(value)),
};

const selectField = (overrides: Partial<FormFieldMeta> = {}): FormFieldMeta =>
	({
		name: 'type',
		type: 'select',
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		defaultValue: 'lowImpact',
		options: [
			{ label: 'None', value: 'none' },
			{ label: 'Low Impact', value: 'lowImpact' },
		],
		...overrides,
	}) as FormFieldMeta;

describe('formatDraftValue - select defaultValue', () => {
	it('aplica defaultValue en create cuando el valor está vacío', () => {
		expect(formatDraftValue(selectField(), null, 'create', fmt)).toBe('lowImpact');
		expect(formatDraftValue(selectField(), undefined, 'create', fmt)).toBe('lowImpact');
		expect(formatDraftValue(selectField(), '', 'create', fmt)).toBe('lowImpact');
	});

	it('respeta el valor existente y fuerza default también en edit si está vacío', () => {
		expect(formatDraftValue(selectField(), 'none', 'create', fmt)).toBe('none');
		expect(formatDraftValue(selectField(), 'none', 'edit', fmt)).toBe('none');
		expect(formatDraftValue(selectField(), null, 'edit', fmt)).toBe('lowImpact');
		expect(formatDraftValue(selectField(), undefined, 'edit', fmt)).toBe('lowImpact');
		expect(formatDraftValue(selectField(), '', 'edit', fmt)).toBe('lowImpact');
		expect(formatDraftValue(selectField(), null, 'edit', fmt, true)).toBe('lowImpact');
	});

	it('soporta hasMany con defaultValue array o escalar', () => {
		const many = selectField({ name: 'tags', hasMany: true, defaultValue: ['guide', 'tutorial'] });
		expect(formatDraftValue(many, null, 'create', fmt)).toEqual(['guide', 'tutorial']);
		expect(formatDraftValue(many, null, 'edit', fmt)).toEqual(['guide', 'tutorial']);
		expect(formatDraftValue(many, [], 'edit', fmt)).toEqual(['guide', 'tutorial']);
		expect(formatDraftValue(many, ['reference'], 'create', fmt)).toEqual(['reference']);
		expect(formatDraftValue(many, ['reference'], 'edit', fmt)).toEqual(['reference']);
		expect(formatDraftValue({ ...many, defaultValue: 'guide' }, null, 'create', fmt)).toEqual(['guide']);
		expect(formatDraftValue({ ...many, defaultValue: undefined }, null, 'create', fmt)).toEqual([]);
	});

	it('evalúa defaultValue serializado como función', () => {
		const dynamic = selectField({ defaultValue: { __flexicmsFn: "() => 'none'" } });
		expect(formatDraftValue(dynamic, undefined, 'create', fmt)).toBe('none');
	});
});
