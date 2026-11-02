import { describe, it, expect } from 'vitest';
import { AUTOSAVE_REVISION_HEADER, parseAutosaveRevision, parseBooleanQueryParam } from '@flexicms/core/versions/rest';

describe('versions REST params', () => {
	it('parses autosave revisions', () => {
		expect('error' in parseAutosaveRevision(new Headers({ [AUTOSAVE_REVISION_HEADER]: 'old' }), true)).toBe(true);
		expect('error' in parseAutosaveRevision(new Headers({ [AUTOSAVE_REVISION_HEADER]: '42' }), false)).toBe(true);
	});
});
