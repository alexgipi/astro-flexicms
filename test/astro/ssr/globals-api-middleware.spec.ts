import { describe, expect, it } from 'vitest';

/**
 * Regresión REST: `/api/globals/{slug}` (y los prefijos `flexicms`/
 * `flexicms-jobs`) son rutas inyectadas, no colecciones. El middleware no debe
 * responder `Unknown collection` antes de que lleguen a su handler.
 */
describe('middleware — prefijos API reservados', () => {
	it('incluye globals, flexicms y flexicms-jobs entre los prefijos propios', async () => {
		const { RESERVED_API_PREFIXES } = await import('../../../packages/astro/src/middleware.ts');
		for (const prefix of ['admin', 'globals', 'flexicms', 'flexicms-jobs']) {
			expect(RESERVED_API_PREFIXES.has(prefix)).toBe(true);
		}
	});

	it('solo rechaza como unknown collection los prefijos no reservados', async () => {
		const source = await import('node:fs').then((fs) =>
			fs.readFileSync('../packages/astro/src/middleware.ts', 'utf8'),
		);
		expect(source).toContain('!RESERVED_API_PREFIXES.has(colSlug)');
		expect(source).not.toContain("colSlug !== 'admin'");
	});
});
