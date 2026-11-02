import { describe, it, expect } from 'vitest';
import { MISSING, changePathKey, compareJSON, projectModifiedJSON, serializeCanonicalJSON, type JsonValue } from '@flexicms/core/versions/compare';

describe('versions compare', () => {
	it('compares JSON and serializes canonical output', () => {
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
		expect(changes.map(({ path, kind }) => [path, kind])).toEqual([
			[['key/with~escape'], 'changed'],
			[['profile', 'fresh'], 'added'],
			[['profile', 'legacy'], 'removed'],
			[['profile', 'name'], 'changed'],
			[['profile', 'tags'], 'changed'],
		]);
		expect(changes.find((change) => change.path.join('.') === 'profile.fresh')?.before).toBe(MISSING);
		expect(changes.find((change) => change.path.join('.') === 'profile.legacy')?.after).toBe(MISSING);
		expect(changes.find((change) => change.path.join('.') === 'profile.tags')?.before).toEqual(['a', 'b']);
		expect(changePathKey(['key/with~escape'])).toBe('key~1with~0escape');

		const projectedBefore = projectModifiedJSON(before, changes);
		const projectedAfter = projectModifiedJSON(after, changes);
		expect(projectedBefore).toEqual({
			'key/with~escape': 'old',
			profile: { legacy: null, name: 'Ada', tags: ['a', 'b'] },
		});
		expect(projectedAfter).toEqual({
			'key/with~escape': 'new',
			profile: { fresh: null, name: 'Grace', tags: ['a', 'c'] },
		});
		expect(compareJSON({ value: null }, {})).toEqual([{ path: ['value'], kind: 'removed', before: null, after: MISSING }]);
		expect(compareJSON({ value: 1 }, { value: 1 })).toEqual([]);
		expect(
			serializeCanonicalJSON({ z: 1, a: { y: true, b: null } }),
		).toBe('{\n  "a": {\n    "b": null,\n    "y": true\n  },\n  "z": 1\n}');
	});
});
