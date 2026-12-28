import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Regresión REST: `/api/globals/{slug}` (y los prefijos `flexicms`/
 * `flexicms-jobs`) son rutas inyectadas, no colecciones. El middleware no debe
 * responder `Unknown collection` antes de que lleguen a su handler.
 */
describe('middleware — prefijos API reservados', () => {
	const source = readFileSync('../packages/astro/src/middleware.ts', 'utf8');

	it('incluye globals, flexicms y flexicms-jobs entre los prefijos propios', () => {
		// Se lee el literal en lugar de importar el módulo: bajo carga, el grafo de
		// dependencias de middleware.ts supera el timeout por defecto de 5 s.
		const declaration = source.match(/export const RESERVED_API_PREFIXES = new Set\(\[([^\]]*)\]\)/);
		expect(declaration).not.toBeNull();
		for (const prefix of ['admin', 'globals', 'flexicms', 'flexicms-jobs']) {
			expect(declaration?.[1]).toContain(`'${prefix}'`);
		}
	});

	it('solo rechaza como unknown collection los prefijos no reservados', () => {
		expect(source).toContain('!RESERVED_API_PREFIXES.has(colSlug)');
		expect(source).not.toContain("colSlug !== 'admin'");
	});

	it('deja pasar los custom endpoints de config antes del 404 Unknown collection', () => {
		expect(source).toContain("import { matchCustomPath } from '@flexicms/core/api/custom-endpoints'");
		expect(source).toContain('const isConfigCustomEndpoint');
		expect(source).toContain('config.endpoints');
		expect(source).toContain('!isConfigCustomEndpoint');
	});
});
