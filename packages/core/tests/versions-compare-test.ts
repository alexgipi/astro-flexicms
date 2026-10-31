import assert from 'node:assert/strict';
import { MISSING, changePathKey, compareJSON, projectModifiedJSON, serializeCanonicalJSON, type JsonValue } from '@flexicms/core/versions/compare';

const before: JsonValue = {
	unchanged: 'same',
	profile: { name: 'Ada', legacy: null, tags: ['a', 'b'] },
	'key/with~escape': 'old',
};
const after: JsonValue = {
	profile: { name: 'Grace', fresh: null, tags: ['a', 'c'] },
	unchanged: 'same',
	'key/with~escape': 'new',
};
const changes = compareJSON(before, after);
assert.deepEqual(changes.map(({ path, kind }) => [path, kind]), [
	[['key/with~escape'], 'changed'],
	[['profile', 'fresh'], 'added'],
	[['profile', 'legacy'], 'removed'],
	[['profile', 'name'], 'changed'],
	[['profile', 'tags'], 'changed'],
]);
assert.equal(changes.find((change) => change.path.join('.') === 'profile.fresh')?.before, MISSING);
assert.equal(changes.find((change) => change.path.join('.') === 'profile.legacy')?.after, MISSING);
assert.deepEqual(changes.find((change) => change.path.join('.') === 'profile.tags')?.before, ['a', 'b']);
assert.equal(changePathKey(['key/with~escape']), 'key~1with~0escape');

const projectedBefore = projectModifiedJSON(before, changes);
const projectedAfter = projectModifiedJSON(after, changes);
assert.deepEqual(projectedBefore, {
	'key/with~escape': 'old',
	profile: { legacy: null, name: 'Ada', tags: ['a', 'b'] },
});
assert.deepEqual(projectedAfter, {
	'key/with~escape': 'new',
	profile: { fresh: null, name: 'Grace', tags: ['a', 'c'] },
});
assert.deepEqual(compareJSON({ value: null }, {}), [{ path: ['value'], kind: 'removed', before: null, after: MISSING }]);
assert.deepEqual(compareJSON({ value: 1 }, { value: 1 }), []);
assert.equal(
	serializeCanonicalJSON({ z: 1, a: { y: true, b: null } }),
	'{\n  "a": {\n    "b": null,\n    "y": true\n  },\n  "z": 1\n}',
);

console.log('versions compare: 10 assertions passed');
