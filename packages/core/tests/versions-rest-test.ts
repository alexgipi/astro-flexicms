import assert from 'node:assert/strict';
import { AUTOSAVE_REVISION_HEADER, parseAutosaveRevision, parseBooleanQueryParam } from '@flexicms/core/versions/rest';

assert.deepEqual(parseBooleanQueryParam(new URLSearchParams(), 'draft'), { value: undefined });
assert.deepEqual(parseBooleanQueryParam(new URLSearchParams('draft=true'), 'draft'), { value: true });
assert.deepEqual(parseBooleanQueryParam(new URLSearchParams('autosave=false'), 'autosave'), { value: false });
assert.deepEqual(parseBooleanQueryParam(new URLSearchParams('draft=1'), 'draft'), { error: 'draft debe ser boolean (true o false)' });
assert.deepEqual(parseAutosaveRevision(new Headers({ [AUTOSAVE_REVISION_HEADER]: '42' }), true), { value: 42 });
assert('error' in parseAutosaveRevision(new Headers({ [AUTOSAVE_REVISION_HEADER]: 'old' }), true));
assert('error' in parseAutosaveRevision(new Headers({ [AUTOSAVE_REVISION_HEADER]: '42' }), false));
console.log('versions REST params: 7 assertions passed');
