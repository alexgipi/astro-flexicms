/** Tracks refresh requests so a slower, older response cannot replace newer data. */
export function createLatestRequestTracker() {
	let latestRequest = 0;
	return {
		next: () => ++latestRequest,
		isLatest: (request: number) => request === latestRequest,
	};
}

/** Overlay active related-document snapshots on the base rows returned by a Join read. */
export function mergeJoinRowsWithLatestDocs(
	rows: unknown[],
	latestDocs: ReadonlyMap<string, Record<string, unknown>>,
): unknown[] {
	return rows.map((row) => {
		if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
		const doc = row as Record<string, unknown>;
		const latest = latestDocs.get(String(doc.id ?? ''));
		return latest ? { ...doc, ...latest } : row;
	});
}
