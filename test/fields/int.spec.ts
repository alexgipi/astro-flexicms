/**
 * Integration-style check for the `fields` area using a fictional config.
 * Runs against the `test/fields/config.ts` fictional config only — never the
 * consumer app config. Execute with `pnpm test:fields:int`.
 */
import assert from 'node:assert/strict';

import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { fieldsTestConfig } from './config';

const checks: string[] = [];
function check(name: string, fn: () => void): void {
	fn();
	checks.push(name);
}

check('fictional fields config is valid', () => {
	assert.deepEqual(validateConfig(fieldsTestConfig), []);
});

check('fictional collection has the expected fields', () => {
	const collection = fieldsTestConfig.collections[0];
	assert.equal(collection.slug, 'pages');
	assert.equal(collection.fields.length, 2);
	assert.equal(collection.fields[0].name, 'title');
	assert.equal(collection.fields[1].name, 'slug');
});

console.log(`fields int: ${checks.length} checks passed`);
for (const c of checks) console.log(`  ✓ ${c}`);
