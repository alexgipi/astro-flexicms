import { describe, it, expect } from 'vitest';
import { compareJSON, projectModifiedJSON, type JsonValue } from '@flexicms/core/versions/compare';
import { buildVersionLineDiff, modifiedOnlyRows } from '@flexicms/core/versions/line-diff';

describe('versions line diff', () => {
	it('builds a readable line diff', () => {
		const before: JsonValue = { unchanged: true, nested: { old: 'remove', text: 'before' }, list: [1, 2] };
		const after: JsonValue = { list: [1, 3], nested: { fresh: 'insert', text: 'after' }, unchanged: true };
		const changes = compareJSON(before, after);
		const diff = buildVersionLineDiff(before, after, changes);

		expect(diff.before.text).toBe('{\n  "list": [\n    1,\n    2\n  ],\n  "nested": {\n    "old": "remove",\n    "text": "before"\n  },\n  "unchanged": true\n}');
		expect(diff.after.text).toBe('{\n  "list": [\n    1,\n    3\n  ],\n  "nested": {\n    "fresh": "insert",\n    "text": "after"\n  },\n  "unchanged": true\n}');
		expect(diff.rows.some((row) => row.kind === 'equal' && row.beforeLine === row.afterLine)).toBe(true);
		expect(diff.rows.some((row) => row.beforeLine?.includes('"old"'))).toBe(true);
		expect(diff.rows.some((row) => row.afterLine?.includes('"fresh"'))).toBe(true);
		expect(diff.rows.some((row) => row.kind === 'modified' && row.beforeLine?.includes('2') && row.afterLine?.includes('3'))).toBe(true);
		expect(diff.rows.some((row) => row.kind === 'modified' && row.beforeLine?.includes('before') && row.afterLine?.includes('after'))).toBe(true);
		expect(diff.before.pathLineRanges.some((range) => range.path === 'nested/text' && range.startLine === range.endLine)).toBe(true);
		expect(diff.before.pathLineRanges.some((range) => range.path === 'list' && range.endLine - range.startLine === 3)).toBe(true);
		expect(modifiedOnlyRows(diff.rows).every((row) => row.kind !== 'equal' || row.isModified || row.isContext)).toBe(true);

		const projectedBefore = projectModifiedJSON(before, changes) as JsonValue;
		const projectedAfter = projectModifiedJSON(after, changes) as JsonValue;
		const projectedDiff = buildVersionLineDiff(projectedBefore, projectedAfter, changes);
		expect(projectedDiff.before.text.includes('unchanged')).toBe(false);
		expect(projectedDiff.before.text.includes('"nested"')).toBe(true);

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
				expect(pageDiff.before.lines[row.beforeLineNumber! - 1]).toBe(row.beforeLine);
			}
			if (row.afterLine !== undefined) {
				expect(pageDiff.after.lines[row.afterLineNumber! - 1]).toBe(row.afterLine);
			}
		}
		const statusRow = pageDiff.rows.find((row) => row.beforeLine?.includes('"_status"'));
		expect(statusRow).toBeTruthy();
		expect(statusRow!.afterLine?.includes('"_status"')).toBe(true);
		expect(statusRow!.kind).toBe('modified');
		expect(statusRow!.isModified).toBe(true);
		const slugRow = pageDiff.rows.find((row) => row.beforeLine?.includes('"slug"'));
		expect(slugRow).toBeTruthy();
		expect(slugRow!.afterLine?.includes('"slug"')).toBe(true);
		expect(slugRow!.kind).toBe('modified');
		expect(slugRow!.isModified).toBe(true);
		const richBodyRow = pageDiff.rows.find((row) => row.beforeLine?.includes('"rich_body"'));
		expect(richBodyRow).toBeTruthy();
		expect(richBodyRow!.afterLine?.includes('"rich_body"')).toBe(true);
		expect(richBodyRow!.isModified).toBe(false);
	});
});
