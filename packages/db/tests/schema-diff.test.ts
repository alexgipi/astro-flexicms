import { describe, expect, it, vi } from 'vitest';
import {
	classifySchemaChanges,
	confirmDataLoss,
	dropColumnCandidates,
	formatDataLossWarning,
	typeChangeCandidates,
} from '../src/schema-diff';
import type { DestructiveChange, SchemaChange } from '../src/schema-diff';
import type { DatabaseAdapter } from '../src/types';

/**
 * spec `specs/database/migrations/` Fase 3 — módulo de diff y warning de
 * data-loss (R4), agnóstico del adapter. Los casos R4.5 viven aquí (clasificar
 * + confirmar) y en `migrations.test.ts`/`cli.test.ts` para la re-verificación
 * del runner y el flag del CLI.
 */

function makeAdapter(tables: Record<string, Record<string, unknown>[]>): DatabaseAdapter {
	const adapter: DatabaseAdapter = {
		async tableExists(name) {
			return name in tables;
		},
		async createTable() {},
		async ensureColumns() {},
		async ensureIndexes() {},
		async list(name) {
			return [...(tables[name] ?? [])];
		},
		async get() {
			return null;
		},
		async count(name, where) {
			const rows = tables[name] ?? [];
			if (!where) return rows.length;
			// Solo `{ col: { exists: true } }`: lo único que usa el diff.
			const column = Object.keys(where)[0];
			return rows.filter((r) => r[column] !== undefined && r[column] !== null).length;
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
	return adapter;
}

describe('migrations F3 — classifySchemaChanges (R4.1–R4.2)', () => {
	it('dropColumn cuenta las filas con datos en la columna', async () => {
		const adapter = makeAdapter({
			categories: [
				{ title: 'a', legacy: 'x' },
				{ title: 'b', legacy: null },
				{ title: 'c' },
			],
		});

		const destructive = await classifySchemaChanges(adapter, [
			{ kind: 'dropColumn', table: 'categories', column: 'legacy' },
		]);

		expect(destructive).toEqual([
			{ change: { kind: 'dropColumn', table: 'categories', column: 'legacy' }, rows: 1 },
		]);
	});

	it('dropTable cuenta todos los documentos (R4.5: borrado de colección con documentos)', async () => {
		const adapter = makeAdapter({ old_posts: [{ id: 1 }, { id: 2 }, { id: 3 }] });

		const destructive = await classifySchemaChanges(adapter, [{ kind: 'dropTable', table: 'old_posts' }]);

		expect(destructive).toEqual([{ change: { kind: 'dropTable', table: 'old_posts' }, rows: 3 }]);
	});

	it('typeChange cuenta las filas con datos (R4.5: localized ↔ simple, ida y vuelta)', async () => {
		const adapter = makeAdapter({
			posts: [
				{ title: { en: 'hello', es: 'hola' } },
				{ title: { en: 'bye', es: 'adiós' } },
				{ title: null },
			],
		});

		const toSimple = await classifySchemaChanges(adapter, [
			{ kind: 'typeChange', table: 'posts', column: 'title', from: 'localized object', to: 'text', reason: 'conversión localized → simple' },
		]);
		const toLocalized = await classifySchemaChanges(adapter, [
			{ kind: 'typeChange', table: 'posts', column: 'title', from: 'text', to: 'localized object', reason: 'conversión simple → localized' },
		]);

		expect(toSimple[0].rows).toBe(2);
		expect(toLocalized[0].rows).toBe(2);
	});

	it('tabla inexistente clasifica con 0 filas', async () => {
		const adapter = makeAdapter({});

		const destructive = await classifySchemaChanges(adapter, [{ kind: 'dropTable', table: 'ghost' }]);

		expect(destructive).toEqual([{ change: { kind: 'dropTable', table: 'ghost' }, rows: 0 }]);
	});
});

describe('migrations F3 — dropColumnCandidates', () => {
	it('calcula las columnas existentes que no están en el esquema objetivo', () => {
		const candidates = dropColumnCandidates(
			'categories',
			['id', 'createdAt', 'updatedAt', 'title', 'legacyNote'],
			['id', 'createdAt', 'updatedAt', 'title'],
		);
		expect(candidates).toEqual([{ kind: 'dropColumn', table: 'categories', column: 'legacyNote' }]);
	});
});

describe('migrations F3 — formatDataLossWarning (R4.2)', () => {
	it('encabeza con el texto exacto del contrato y lista tabla/campo/conteo', () => {
		const destructive: DestructiveChange[] = [
			{ change: { kind: 'dropColumn', table: 'categories', column: 'title' }, rows: 3 },
			{ change: { kind: 'dropTable', table: 'old_posts' }, rows: 27 },
		];
		const warning = formatDataLossWarning(destructive);
		expect(warning).toContain('DATA LOSS WARNING: Possible data loss detected');
		expect(warning).toContain('You\'re about to delete the column "title" in table "categories" (3 rows with data)');
		expect(warning).toContain('You\'re about to delete the table/collection "old_posts" (27 documents)');
	});
});

describe('migrations F3 — confirmDataLoss (R4.3, R4.5)', () => {
	const withData: DestructiveChange[] = [
		{ change: { kind: 'dropColumn', table: 'categories', column: 'title' }, rows: 3 },
	];

	it('sin cambios destructivos: aceptado sin prompt ni warning', async () => {
		const prompt = vi.fn(async () => true);
		const log = vi.fn();
		const decision = await confirmDataLoss([], { prompt, log });
		expect(decision).toEqual({ accepted: true });
		expect(prompt).not.toHaveBeenCalled();
		expect(log).not.toHaveBeenCalled();
	});

	it('columna sin datos (0 filas, R4.5): aceptado sin prompt — no hay pérdida', async () => {
		const prompt = vi.fn(async () => true);
		const log = vi.fn();
		const decision = await confirmDataLoss(
			[{ change: { kind: 'dropColumn', table: 't', column: 'c' }, rows: 0 }],
			{ prompt, log },
		);
		expect(decision).toEqual({ accepted: true });
		expect(prompt).not.toHaveBeenCalled();
		expect(log).not.toHaveBeenCalled();
	});

	it('CI sin TTY y sin flag: abort (non-interactive), con warning impreso', async () => {
		const log = vi.fn();
		const decision = await confirmDataLoss(withData, { log });
		expect(decision).toEqual({ accepted: false, reason: 'non-interactive' });
		expect(log).toHaveBeenCalledTimes(1);
		expect(log.mock.calls[0][0]).toContain('DATA LOSS WARNING');
	});

	it('CI con flag --accept-data-loss: aceptado (el warning se imprime igualmente)', async () => {
		const log = vi.fn();
		const decision = await confirmDataLoss(withData, { acceptDataLoss: true, log });
		expect(decision).toEqual({ accepted: true });
		expect(log).toHaveBeenCalledTimes(1);
	});

	it('con TTY: prompt y/N con la acción nombrada; "y" acepta y "n" rechaza', async () => {
		const questions: string[] = [];
		const log = vi.fn();
		const yes = await confirmDataLoss(withData, {
			log,
			action: 'push schema to database',
			prompt: async (question) => {
				questions.push(question);
				return true;
			},
		});
		expect(yes).toEqual({ accepted: true });
		expect(questions).toEqual(['Accept warnings and push schema to database? (y/N)']);

		const no = await confirmDataLoss(withData, {
			prompt: async () => false,
		});
		expect(no).toEqual({ accepted: false, reason: 'declined' });
	});
});

describe('migrations R4.5 — typeChangeCandidates (diff de tipos del push, localized ↔ simple)', () => {
	it('detecta la conversión simple → localized con el reason del caso nominal', () => {
		const changes = typeChangeCandidates(
			'categories',
			[{ column: 'title', type: 'text' }],
			[{ name: 'title', columnType: 'JSONB', localized: true }],
		);
		expect(changes).toEqual([{
			kind: 'typeChange',
			table: 'categories',
			column: 'title',
			from: 'text',
			to: 'jsonb',
			reason: 'conversión simple → localized (objeto por locale)',
		}]);
	});

	it('detecta la vuelta localized → simple', () => {
		const changes = typeChangeCandidates(
			'categories',
			[{ column: 'title', type: 'jsonb' }],
			[{ name: 'title', columnType: 'TEXT' }],
		);
		expect(changes).toEqual([{
			kind: 'typeChange',
			table: 'categories',
			column: 'title',
			from: 'jsonb',
			to: 'text',
			reason: 'conversión localized → simple',
		}]);
	});

	it('ignora columnas coincidentes (case-insensitive) y columnas nuevas', () => {
		const changes = typeChangeCandidates(
			'categories',
			[{ column: 'title', type: 'TEXT' }, { column: 'legacy', type: 'text' }],
			[{ name: 'title', columnType: 'text' }, { name: 'summary', columnType: 'text' }],
		);
		expect(changes).toEqual([]);
	});
});
