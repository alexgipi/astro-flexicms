import { describe, expect, it } from 'vitest';

import { isFieldRenderable } from '@flexicms/core/admin/field-access';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

const base = {
	name: 'field',
	type: 'text',
	label: 'Field',
	required: false,
	allowedCreate: true,
	allowedUpdate: true,
	allowedRead: true,
} satisfies FormFieldMeta;

describe('isFieldRenderable: admin.components.Field', () => {
	it('oculta el campo cuando components.Field es false', () => {
		const meta: FormFieldMeta = {
			...base,
			name: '_status',
			components: { Field: false },
		};
		expect(isFieldRenderable(meta, 'create')).toBe(false);
		expect(isFieldRenderable(meta, 'edit')).toBe(false);
	});

	it('mantiene el render normal con un componente custom o sin components', () => {
		expect(isFieldRenderable({ ...base, components: { Field: '/src/Custom.svelte' } }, 'edit')).toBe(true);
		expect(isFieldRenderable(base, 'edit')).toBe(true);
	});
});
