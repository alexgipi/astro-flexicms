import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

const source = readFileSync('./src/components/admin/CollectionView.svelte', 'utf8');
compile(source, { filename: 'CollectionView.svelte', generate: 'server' });

assert.ok(!source.includes('hideRemoveFile'), 'CollectionView document deletion must not depend on hideRemoveFile');
assert.equal(
  [...source.matchAll(/class="admin-collection-action admin-collection-action-danger"/g)].length,
  2,
  'Expected document-delete actions in both table and card views',
);
assert.ok(source.includes('admin-collection-delete-batch'), 'Bulk document deletion should remain available');
console.log('CollectionView SSR compilation keeps document deletion visible');
