/** Format absent collection-list values like Payload's default cell renderer. */
export function formatCollectionCellValue(value: unknown, label: string): string {
	if (value === null || value === undefined || value === '') return `<No ${label}>`;
	const rendered = String(value);
	return rendered === '' ? `<No ${label}>` : rendered;
}
