import { describe, expect, it } from 'vitest';
import { defineConfig, type FlexiCmsPlugin } from '@flexicms/core/flexi';
import type { FlexiCmsConfigInput } from '@flexicms/core/flexi/types';
import { missingAdapterMethods } from '../src/capabilities';
import type { DatabaseAdapter } from '../src/types';

/**
 * Fase 2 — validación del adapter al registrar la config (adapter-interface
 * R1.1/R3.1): sin los métodos obligatorios, `defineConfig()` falla con error
 * explícito.
 */

/** Adapter conforme mínimo: los 10 obligatorios de R1.1. */
function makeConformingAdapter(): DatabaseAdapter {
	return {
		async tableExists() {
			return false;
		},
		async createTable() {},
		async ensureColumns() {},
		async ensureIndexes() {},
		async list() {
			return [];
		},
		async get() {
			return null;
		},
		async count() {
			return 0;
		},
		async create() {
			return {};
		},
		async update() {
			return null;
		},
		async delete() {
			return null;
		},
	};
}

function makeConfig(db: unknown): FlexiCmsConfigInput {
	return { name: 'adapter-validation', db, collections: [] } as FlexiCmsConfigInput;
}

describe('defineConfig valida el contrato del adapter (R1.1)', () => {
	it('un adapter conforme se registra sin errores y preserva la identidad de la config', () => {
		const config = makeConfig(makeConformingAdapter());
		expect(defineConfig(config)).toBe(config);
	});

	it('un db vacío falla con error explícito listando los obligatorios ausentes', () => {
		expect(() => defineConfig(makeConfig({}))).toThrow(/db: adaptador no conforme al contrato DatabaseAdapter/);
		expect(() => defineConfig(makeConfig({}))).toThrow(/tableExists/);
		expect(() => defineConfig(makeConfig({}))).toThrow(/delete/);
	});

	it('un adapter parcial falla nombrando solo lo que falta', () => {
		const withoutDelete = {
			...makeConformingAdapter(),
			delete: undefined,
		};
		let message = '';
		try {
			defineConfig(makeConfig(withoutDelete));
		} catch (error) {
			message = String(error);
		}
		expect(message).toContain('R1.1');
		expect(message).toContain('delete');
		expect(message).not.toContain('tableExists');
	});

	it('la validación va tras la composición de plugins: un plugin puede romper o arreglar el db', () => {
		// Deliberadamente no conforme: defineConfig lo detecta tras componer.
		const breaksDb: FlexiCmsPlugin = (config) => ({ ...config, db: {} as never });
		expect(() => defineConfig({ ...makeConfig(makeConformingAdapter()), plugins: [breaksDb] })).toThrow(
			/adaptador no conforme/,
		);

		const fixesDb: FlexiCmsPlugin = (config) => ({ ...config, db: makeConformingAdapter() });
		const effective = defineConfig({ ...makeConfig({}), plugins: [fixesDb] });
		expect(missingAdapterMethods(effective.db)).toEqual([]);
	});

	it('un db no objeto falla con el mensaje de contrato', () => {
		expect(() => defineConfig(makeConfig(undefined))).toThrow(/faltan métodos obligatorios: tableExists/);
	});
});

