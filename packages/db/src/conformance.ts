import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { CollectionField } from '@flexicms/core/flexi/types';
import type { DatabaseAdapter } from './types';

/**
 * Suite de conformance del contrato `DatabaseAdapter`
 * (spec `specs/database/adapter-interface/` R4): ejecutable contra cualquier
 * adapter — Postgres y MongoDB en CI (R4.2), y contra un motor custom para
 * auto-verificarse. Patrón de `test/__helpers/upload-conformance.ts`: cada
 * check se reporta como PASS/FAIL y el fallo final es una aserción por
 * adapter, no un contador.
 *
 * Cubre las garantías R2 del contrato:
 * - R2.1 where-operators (and/or anidados; `all` solo Mongo — el rechazo
 *   explícito en otros adapters es conforme, where-operators R15)
 * - R2.2 identidad pública `id` + timestamps del adapter
 * - R2.3 geo según `nativeGeo` (nativo) o `geoCandidates` (candidatos bbox)
 * - R2.4 versions (naming de `getVersionsTableName` + store usable)
 * - R2.5 `select` como proyección
 * más CRUD, sort/limit/offset, `distinct`, `dropTable` y transacciones (con
 * modo degradado advertido como nota, no fallo — transactions R1.2).
 */

export interface DatabaseConformanceResult {
	label: string;
	passed: number;
	failed: number;
	failures: { check: string; detail: string }[];
	notes: string[];
}

export interface DatabaseConformanceFixture {
	/** Etiqueta del adapter para el reporte. */
	label: string;
	/** Adapter bajo prueba — el contrato, no la factoría. */
	adapter: DatabaseAdapter;
	/**
	 * Genera nombres de tablas/colecciones desechables. Default: prefijo único
	 * por run + base (`conf_<run>_<base>`), válido en Postgres (≤63 chars) y
	 * como nombre de colección Mongo.
	 */
	uniqueName?: (base: string) => string;
	/**
	 * Genera ids de documentos para el run. Default: `randomUUID()` — válido
	 * para adapters con ids `uuid`/string (Postgres default, Mongo, Memory);
	 * un adapter serial/numérico inyecta su propio generador.
	 */
	newId?: () => string;
}

const CONFORMANCE_FIELDS: CollectionField[] = [
	{ name: 'title', type: 'text' },
	{ name: 'views', type: 'number' },
	{ name: 'active', type: 'checkbox' },
	{ name: 'tags', type: 'select', hasMany: true, options: [] },
	{ name: 'note', type: 'text' },
	{ name: 'location', type: 'point' },
];

/** Semillas del bloque where-operators (títulos/tags elegidos para like/contains). */
const SEED = [
	{ title: 'Alpha', views: 10, active: true, tags: ['red'] },
	{ title: 'Lemon Cake', views: 20, active: false, tags: ['red', 'blue'], note: 'keep' },
	{ title: 'Cheesecake', views: 30, active: true, tags: ['blue'] },
	{ title: 'Plain', views: 40, active: false, note: 'keep' },
	{ title: 'River', views: 50, active: true, tags: [] },
];

const NYC: [number, number] = [-73.9857, 40.7484];
const MADRID: [number, number] = [-3.7038, 40.4168];

export async function runDatabaseConformance(fixture: DatabaseConformanceFixture): Promise<DatabaseConformanceResult> {
	const { adapter, label } = fixture;
	const run = randomUUID().replaceAll('-', '').slice(0, 8);
	const uniqueName = fixture.uniqueName ?? ((base: string) => `conf_${run}_${base}`);
	const newId = fixture.newId ?? randomUUID;
	const result: DatabaseConformanceResult = { label, passed: 0, failed: 0, failures: [], notes: [] };
	const tables: string[] = [];

	const check = async (name: string, run: () => Promise<void> | void): Promise<void> => {
		try {
			await run();
			result.passed += 1;
			console.log(`  PASS ${name}`);
		} catch (error) {
			result.failed += 1;
			const detail = error instanceof Error ? error.message : String(error);
			result.failures.push({ check: name, detail });
			console.log(`  FAIL ${name} -> ${detail}`);
		}
	};

	const fresh = async (base: string, fields: CollectionField[] = CONFORMANCE_FIELDS): Promise<string> => {
		const name = uniqueName(base);
		tables.push(name);
		assert.equal(await adapter.tableExists(name), false, `${name} no debe existir antes de createTable`);
		await adapter.createTable(name, fields);
		await adapter.ensureColumns(name, fields);
		await adapter.ensureIndexes(name, fields);
		return name;
	};

	try {
		// ————— R1.1/R1.2: ciclo de esquema —————
		let docs = '';
		// Ids del run: UUIDs válidos para adapters con idType 'uuid' (Postgres
		// default) y strings aceptables para text/memory — nunca hardcodear.
		const docId = newId();
		const seedIds = SEED.map(() => newId());
		await check('createTable/ensureColumns/ensureIndexes crean la tabla de forma idempotente', async () => {
			docs = await fresh('docs');
			assert.equal(await adapter.tableExists(docs), true);
			await adapter.ensureColumns(docs, CONFORMANCE_FIELDS);
			await adapter.ensureIndexes(docs, CONFORMANCE_FIELDS);
			assert.equal(await adapter.tableExists(docs), true, 're-ejecutar ensure* no rompe la tabla');
		});

		// ————— R2.2: CRUD + identidad + timestamps —————
		await check('create/get devuelven el doc con id pública y timestamps del adapter', async () => {
			const created = await adapter.create(docs, { id: docId, title: 'One', views: 1 });
			assert.equal(created.id, docId, 'create debe respetar el id proporcionado');
			assert.ok(created.createdAt, 'create debe estampar createdAt');
			assert.ok(created.updatedAt, 'create debe estampar updatedAt');
			const got = await adapter.get(docs, docId);
			assert.equal(got?.id, docId);
			assert.equal(got?.title, 'One');
		});
		await check('update devuelve el doc actualizado; delete el eliminado y get → null', async () => {
			const before = await adapter.get(docs, docId);
			const updated = await adapter.update(docs, docId, { title: 'One edited' });
			assert.equal(updated?.title, 'One edited');
			assert.ok(updated?.updatedAt, 'update debe estampar updatedAt');
			if (before?.createdAt !== undefined && updated?.createdAt !== undefined) {
				assert.equal(
					new Date(String(before.createdAt)).getTime(),
					new Date(String(updated.createdAt)).getTime(),
					'update no debe alterar createdAt',
				);
			}
			assert.equal(await adapter.count(docs, { title: { equals: 'One edited' } }), 1);
			const deleted = await adapter.delete(docs, docId);
			assert.equal(deleted?.id, docId);
			assert.equal(await adapter.get(docs, docId), null);
		});

		// ————— R2.1: where-operators —————
		await check('semilla de where-operators persiste', async () => {
			for (const [i, seed] of SEED.entries()) await adapter.create(docs, { ...seed, id: seedIds[i] });
			assert.equal(await adapter.count(docs, {}), 5);
		});
		const one = (where: Record<string, unknown>): Promise<number> =>
			adapter.count(docs, where as Parameters<DatabaseAdapter['count']>[1]);
		await check('equals/not_equals/in/not_in', async () => {
			assert.equal(await one({ title: { equals: 'Alpha' } }), 1);
			assert.equal(await one({ active: { not_equals: true } }), 2);
			assert.equal(await one({ views: { in: [20, 40] } }), 2);
			assert.equal(await one({ views: { not_in: [20, 40] } }), 3);
		});
		await check('comparadores greater_than(_equal)/less_than(_equal)', async () => {
			assert.equal(await one({ views: { greater_than_equal: 30 } }), 3);
			assert.equal(await one({ views: { greater_than: 40 } }), 1);
			assert.equal(await one({ views: { less_than_equal: 20 } }), 2);
			assert.equal(await one({ views: { less_than: 30 } }), 2);
		});
		await check('exists true/false (ausente y null cuentan como ausente)', async () => {
			assert.equal(await one({ note: { exists: true } }), 2);
			assert.equal(await one({ note: { exists: false } }), 3);
		});
		await check('equals/not_equals null (IS NULL/IS NOT NULL; null o ausente casan)', async () => {
			// Parity entre motores: `x = NULL` nunca casa en SQL, así que el
			// operador se traduce a IS NULL/IS NOT NULL (bugfix 2026-12-11,
			// detectado por el pickup del runner de jobs contra PostgreSQL).
			assert.equal(await one({ note: { equals: null } }), 3);
			assert.equal(await one({ note: { not_equals: null } }), 2);
		});
		await check('like (multi-palabra, insensible) y contains (subcadena)', async () => {
			assert.equal(await one({ title: { like: 'cake lemon' } }), 1);
			assert.equal(await one({ title: { contains: 'cake' } }), 2);
		});
		await check('and/or anidados', async () => {
			assert.equal(await one({
				or: [
					{ views: { greater_than: 45 } },
					{ and: [{ active: { equals: true } }, { views: { less_than: 15 } }] },
				],
			}), 2);
		});
		await check('all — resultado correcto o rechazo explícito (solo Mongo, where-operators R15)', async () => {
			try {
				assert.equal(await one({ tags: { all: ['red', 'blue'] } }), 1);
			} catch (error) {
				const message = String((error as Error).message);
				assert.ok(/all/i.test(message), `rechazo explícito esperado, recibido: ${message}`);
				result.notes.push('all: rechazado explícitamente (conforme — operador solo Mongo)');
			}
		});

		// ————— sort/limit/offset —————
		await check('sort asc/desc, limit y offset', async () => {
			const asc = await adapter.list(docs, { sort: [{ field: 'views', direction: 'asc' }] });
			assert.deepEqual(asc.map((d) => d.views), [10, 20, 30, 40, 50]);
			const desc = await adapter.list(docs, { sort: [{ field: 'views', direction: 'desc' }] });
			assert.deepEqual(desc.map((d) => d.views), [50, 40, 30, 20, 10]);
			const page = await adapter.list(docs, { sort: [{ field: 'views', direction: 'asc' }], limit: 2, offset: 1 });
			assert.deepEqual(page.map((d) => d.views), [20, 30]);
		});

		// ————— R2.5: select —————
		await check('select proyecta solo las columnas pedidas', async () => {
			const rows = await adapter.list(docs, { select: ['title'], sort: [{ field: 'views', direction: 'asc' }] });
			assert.equal(rows.length, 5);
			assert.equal(rows[0].title, 'Alpha');
			assert.equal('views' in rows[0], false, 'la columna no pedida no debe viajar');
		});

		// ————— distinct (opcional, R1.2) —————
		const distinct = adapter.distinct;
		if (typeof distinct === 'function') {
			await check('distinct: valores únicos ordenados con where/limit', async () => {
				const { values, total } = await distinct.call(adapter, docs, 'views', {
					where: { views: { greater_than_equal: 20 } },
					sort: [{ field: 'views', direction: 'desc' }],
				});
				assert.deepEqual(values, [50, 40, 30, 20]);
				assert.equal(total, 4);
				const limited = await distinct.call(adapter, docs, 'views', { limit: 2 });
				assert.equal(limited.values.length, 2);
			});
		} else {
			result.notes.push('distinct: no implementado (R1.2 — la operación falla explícitamente al usarse)');
		}

		// ————— R2.3: geo según nativeGeo/geoCandidates —————
		if (adapter.nativeGeo === true) {
			await check('geo nativo: near/within/intersects sobre storage GeoJSON', async () => {
				const nycA = newId();
				const nycB = newId();
				const mad = newId();
				for (const [id, point] of [[nycA, NYC], [nycB, [NYC[0] - 0.01, NYC[1] + 0.01]], [mad, MADRID]] as const) {
					await adapter.create(docs, { id, title: id, location: [...point] });
				}
				const near = await adapter.list(docs, {
					where: { location: { near: { point: NYC, maxDistance: 10000 } } },
					near: { field: 'location' },
				});
				assert.equal(near.length, 2, 'solo los puntos de NYC caen en el radio');
				const within = await adapter.list(docs, {
					where: {
						location: {
							within: {
								type: 'Polygon',
								coordinates: [[[-74.2, 40.6], [-73.7, 40.6], [-73.7, 40.9], [-74.2, 40.9], [-74.2, 40.6]]],
							},
						},
					},
				});
				assert.equal(within.length, 2);
				const intersects = await adapter.list(docs, {
					where: {
						location: {
							// Polygon (no LineString): una línea por los puntos
							// exigiría coincidencia exacta de flotantes en el
							// predicado; el Polygon que los contiene ejercita
							// $geoIntersects de forma robusta.
							intersects: {
								type: 'Polygon',
								coordinates: [[[-74.2, 40.6], [-73.7, 40.6], [-73.7, 40.9], [-74.2, 40.9], [-74.2, 40.6]]],
							},
						},
					},
				});
				assert.equal(intersects.length, 2);
			});
		} else if (typeof adapter.geoCandidates === 'function') {
			await check('geoCandidates: prefilter bbox para la reescritura del core', async () => {
				const nycA = newId();
				const nycB = newId();
				const mad = newId();
				for (const [id, point] of [[nycA, NYC], [nycB, [NYC[0] - 0.01, NYC[1] + 0.01]], [mad, MADRID]] as const) {
					await adapter.create(docs, { id, title: id, location: [...point] });
				}
				const candidates = await adapter.geoCandidates!.call(adapter, docs, 'location', {
					minLng: -74.2, maxLng: -73.7, minLat: 40.6, maxLat: 40.9,
				});
				assert.equal(candidates.length, 2, 'solo los puntos de NYC son candidatos del bbox');
				assert.ok(candidates.every((c) => c.id !== mad));
			});
		} else {
			result.notes.push('geo: ni nativeGeo ni geoCandidates (R2.3 no aplica a este adapter)');
		}

		// ————— R2.4: versions (opcional, R1.2) —————
		if (typeof adapter.ensureVersionStore === 'function' && typeof adapter.getVersionsTableName === 'function') {
			await check('versions: naming del store + envelope persistible', async () => {
				const store = adapter.getVersionsTableName!('conf_docs', 'collection');
				assert.ok(store.includes('conf_docs'), 'el nombre del store deriva del slug');
				assert.ok(adapter.getVersionsTableName!('conf_docs', 'global') !== store, 'el sufijo difiere por scope');
				await adapter.ensureVersionStore!(store);
				await adapter.ensureVersionStore!(store);
				assert.equal(await adapter.tableExists(store), true, 'ensureVersionStore es idempotente');
				const snapshot = await adapter.create(store, {
					id: newId(), parent: seedIds[0], version: { title: 'Alpha', views: 10 }, autosave: false,
				});
				assert.equal(snapshot.parent, seedIds[0]);
			});
		} else {
			result.notes.push('versions: no implementado (R1.2 — sin ensureVersionStore/getVersionsTableName)');
		}

		// ————— R3: defaults createdAt/updatedAt (idempotencia) —————
		await check('defaults R3: ensureIndexes idempotente sobre createdAt/updatedAt', async () => {
			const table = await fresh('defaults');
			await adapter.ensureIndexes(table, CONFORMANCE_FIELDS);
			// Segunda pasada: los defaults de createdAt/updatedAt son idempotentes.
			await adapter.ensureIndexes(table, CONFORMANCE_FIELDS);
			assert.equal(await adapter.tableExists(table), true);
		});

		// ————— R4: índices compuestos (opcional, R1.2) —————
		if (typeof adapter.ensureCompoundIndexes === 'function') {
			await check('compound indexes: creación + unicidad de la combinación', async () => {
				const table = await fresh('compound');
				await adapter.ensureCompoundIndexes!(table, [{ fields: ['title', 'views'], unique: true }]);
				const id1 = newId();
				const id2 = newId();
				await adapter.create(table, { id: id1, title: 'Compound', views: 7 });
				let threw = false;
				try {
					await adapter.create(table, { id: id2, title: 'Compound', views: 7 });
				} catch {
					threw = true;
				}
				assert.ok(threw, 'la combinación duplicada debe rechazarse');
				// combinación distinta sí se permite
				await adapter.create(table, { id: id2, title: 'Compound', views: 8 });
			});
		} else {
			result.notes.push('compound indexes: no implementado (R1.2 — sin ensureCompoundIndexes)');
		}

		// ————— transacciones (opcional, R1.2) —————
		if (typeof adapter.transaction === 'function') {
			let degraded = false;
			if (typeof adapter.beginTransaction === 'function') {
				const probe = await adapter.beginTransaction!();
				if (probe === null) {
					degraded = true;
					result.notes.push('transacciones degradadas (beginTransaction → null) — checks de atomicidad omitidos (transactions R1.2)');
				} else {
					await adapter.commitTransaction!(probe);
				}
			}
			if (!degraded) {
				await check('transaction: commit persiste (all-or-nothing)', async () => {
					const table = await fresh('tx_ok');
					const txId = newId();
					await adapter.transaction!(async (tx) => tx.create(table, { id: txId, title: 'committed' }));
					const persisted = await adapter.get(table, txId);
					assert.equal(persisted?.title, 'committed');
				});
				await check('transaction: rollback descarta el write completo', async () => {
					const table = await fresh('tx_rollback');
					const txId = newId();
					await assert.rejects(adapter.transaction!(async (tx) => {
						await tx.create(table, { id: txId, title: 'rolled back' });
						throw new Error('forzado');
					}), /forzado/);
					assert.equal(await adapter.get(table, txId), null, 'el rollback debe descartar el create');
				});
				if (typeof adapter.transactionAdapter === 'function') {
					await check('transactionIDs: ventana por ID (transactionAdapter)', async () => {
						const table = await fresh('tx_ids');
						const txId = newId();
						const id = await adapter.beginTransaction!();
						assert.ok(typeof id === 'string');
						const scoped = adapter.transactionAdapter!(id as string);
						await scoped.create(table, { id: txId, title: 'by id' });
						await adapter.commitTransaction!(id as string);
						assert.equal((await adapter.get(table, txId))?.title, 'by id');
					});
				}
			}
		} else {
			result.notes.push('transacciones: no implementadas (R1.2 — sin atomicidad)');
		}
	} finally {
		// ————— R1.2: dropTable limpia las tablas del run —————
		if (typeof adapter.dropTable === 'function') {
			for (const table of tables) {
				try {
					await adapter.dropTable!(table);
					assert.equal(await adapter.tableExists(table), false);
				} catch {
					// La limpieza no debe enmascarar los resultados del run.
				}
			}
		}
	}

	return result;
}
