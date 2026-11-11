import { describe, expect, it } from 'vitest';
import { createLatestRequestTracker, mergeJoinRowsWithLatestDocs } from '../../../packages/astro/src/lib/admin/join-refresh';

describe('Join refresh helpers', () => {
	it('ignores a refresh response when a newer request has started', () => {
		const requests = createLatestRequestTracker();
		const staleRequest = requests.next();
		const currentRequest = requests.next();

		expect(requests.isLatest(staleRequest)).toBe(false);
		expect(requests.isLatest(currentRequest)).toBe(true);
	});

	it('overlays the latest draft or published snapshot over base Join rows', () => {
		const rows = [
			{ id: 'variant-1', title: 'Initial draft', inventory: 0 },
			{ id: 'variant-2', title: 'Unchanged variant', inventory: 4 },
		];
		const snapshots = new Map([
			['variant-1', { id: 'variant-1', title: 'Plateado — Roja', inventory: 3, _status: 'published' }],
		]);

		expect(mergeJoinRowsWithLatestDocs(rows, snapshots)).toEqual([
			{ id: 'variant-1', title: 'Plateado — Roja', inventory: 3, _status: 'published' },
			{ id: 'variant-2', title: 'Unchanged variant', inventory: 4 },
		]);
	});
});
