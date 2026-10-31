import assert from 'node:assert/strict';
import { compareJSON, projectModifiedJSON, type JsonValue } from '@flexicms/core/versions/compare';
import { buildVersionLineDiff, modifiedOnlyRows } from '@flexicms/core/versions/line-diff';

const before: JsonValue = { unchanged: true, nested: { old: 'remove', text: 'before' }, list: [1, 2] };
const after: JsonValue = { list: [1, 3], nested: { fresh: 'insert', text: 'after' }, unchanged: true };
const changes = compareJSON(before, after);
const diff = buildVersionLineDiff(before, after, changes);

assert.equal(diff.before.text, '{\n  "list": [\n    1,\n    2\n  ],\n  "nested": {\n    "old": "remove",\n    "text": "before"\n  },\n  "unchanged": true\n}');
assert.equal(diff.after.text, '{\n  "list": [\n    1,\n    3\n  ],\n  "nested": {\n    "fresh": "insert",\n    "text": "after"\n  },\n  "unchanged": true\n}');
assert(diff.rows.some((row) => row.kind === 'equal' && row.beforeLine === row.afterLine));
assert(diff.rows.some((row) => row.beforeLine?.includes('"old"')));
assert(diff.rows.some((row) => row.afterLine?.includes('"fresh"')));
assert(diff.rows.some((row) => row.kind === 'modified' && row.beforeLine?.includes('2') && row.afterLine?.includes('3')));
assert(diff.rows.some((row) => row.kind === 'modified' && row.beforeLine?.includes('before') && row.afterLine?.includes('after')));
assert(diff.before.pathLineRanges.some((range) => range.path === 'nested/text' && range.startLine === range.endLine));
assert(diff.before.pathLineRanges.some((range) => range.path === 'list' && range.endLine - range.startLine === 3));
assert(modifiedOnlyRows(diff.rows).every((row) => row.kind !== 'equal' || row.isModified || row.isContext));

const projectedBefore = projectModifiedJSON(before, changes) as JsonValue;
const projectedAfter = projectModifiedJSON(after, changes) as JsonValue;
const projectedDiff = buildVersionLineDiff(projectedBefore, projectedAfter, changes);
assert(!projectedDiff.before.text.includes('unchanged'));
assert(projectedDiff.before.text.includes('"nested"'));

const pageBefore: JsonValue = {
	_status: 'published',
	body: '',
	compact: false,
	createdAt: '2026-10-16T20:26:38.435566+02',
	id: 'eb045d3b-6a5c-4162-9ead-da0a581a9e54',
	rich_body: null,
	sections: [],
	slug: 'new-page-edited-published-edited-anothertime',
	slug_generateSlug: true,
	title: 'New page edited published edited anothertime',
	updatedAt: '2026-10-17T02:09:20.561694+02',
};
const pageAfter: JsonValue = {
	...pageBefore,
	_status: 'draft',
	slug: 'new-page-edited-published-edited-anothertime-yeah',
	title: 'New page edited published edited anothertime yeah',
	updatedAt: '2026-10-17T00:26:14.902Z',
};
const pageDiff = buildVersionLineDiff(pageBefore, pageAfter, compareJSON(pageBefore, pageAfter));
for (const row of pageDiff.rows) {
	if (row.beforeLine !== undefined) {
		assert.equal(pageDiff.before.lines[row.beforeLineNumber! - 1], row.beforeLine, 'previous rows must contain whole JSON lines');
	}
	if (row.afterLine !== undefined) {
		assert.equal(pageDiff.after.lines[row.afterLineNumber! - 1], row.afterLine, 'selected rows must contain whole JSON lines');
	}
}
const statusRow = pageDiff.rows.find((row) => row.beforeLine?.includes('"_status"'));
assert.ok(statusRow);
assert.ok(statusRow.afterLine?.includes('"_status"'));
assert.equal(statusRow.kind, 'modified');
assert.equal(statusRow.isModified, true);
const slugRow = pageDiff.rows.find((row) => row.beforeLine?.includes('"slug"'));
assert.ok(slugRow);
assert.ok(slugRow.afterLine?.includes('"slug"'));
assert.equal(slugRow.kind, 'modified');
assert.equal(slugRow.isModified, true);
const richBodyRow = pageDiff.rows.find((row) => row.beforeLine?.includes('"rich_body"'));
assert.ok(richBodyRow);
assert.ok(richBodyRow.afterLine?.includes('"rich_body"'));
assert.equal(richBodyRow.isModified, false);

console.log('versions line diff: 20 checks passed');
