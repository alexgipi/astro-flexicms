import { describe, it, expect } from 'vitest';

import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { fieldsTestConfig } from './config';

describe('fields area (fictional config)', () => {
	it('fictional fields config is valid', () => {
		expect(validateConfig(fieldsTestConfig)).toEqual([]);
	});

	it('fictional collection has the expected fields', () => {
		const collection = fieldsTestConfig.collections[0];
		expect(collection.slug).toBe('pages');
		expect(collection.fields).toHaveLength(2);
		expect((collection.fields[0] as { name?: string }).name).toBe('title');
		expect((collection.fields[1] as { name?: string }).name).toBe('slug');
	});
});
