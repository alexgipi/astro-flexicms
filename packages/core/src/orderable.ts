import { createHash } from 'node:crypto';
import { generateKeyBetween as generateKeyBetweenImpl, generateNKeysBetween as generateNKeysBetweenImpl } from 'fractional-indexing';
import type { Collection, CollectionField, FlexiCmsConfig, JoinFieldType } from './flexi/types';
import type { DatabaseAdapter, SortKey } from '@flexicms/db';
import { flattenContainerFields } from './layout';
import { parseSortParam } from './parse-sort';

/** Alfabeto ASCII con el mismo orden binario que usan PostgreSQL y MongoDB. */
export const ORDERABLE_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

export function generateKeyBetween(a?: string | null, b?: string | null): string {
	assertValidOrderKey(a);
	assertValidOrderKey(b);
	if (a != null && b != null && !(a < b)) throw new Error('La clave inferior debe ser menor que la superior.');
	return generateKeyBetweenImpl(a, b, ORDERABLE_DIGITS, ORDERABLE_DIGITS);
}

export function generateNKeysBetween(a: string | null | undefined, b: string | null | undefined, n: number): string[] {
	assertValidOrderKey(a);
	assertValidOrderKey(b);
	if (!Number.isSafeInteger(n) || n < 0) throw new Error('n debe ser un entero >= 0.');
	if (a != null && b != null && !(a < b)) throw new Error('La clave inferior debe ser menor que la superior.');
	return generateNKeysBetweenImpl(a, b, n, ORDERABLE_DIGITS, ORDERABLE_DIGITS);
}

export function isValidOrderKey(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && /^[0-9a-z]+$/.test(value);
}

function assertValidOrderKey(value: string | null | undefined): void {
	if (value != null && !isValidOrderKey(value)) {
		throw new Error(`Clave de orden inválida: use únicamente ${ORDERABLE_DIGITS}.`);
	}
}

/**
 * Nombre público y estable para la clave de un Join. El digest evita colisiones
 * entre owners/paths y mantiene el identificador por debajo del límite de PG.
 */
export function getJoinOrderFieldName(ownerSlug: string, joinPath: string): string {
	if (!ownerSlug.trim() || !joinPath.trim()) throw new Error('ownerSlug y joinPath son obligatorios.');
	const readable = `${ownerSlug}_${joinPath}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 18);
	const digest = createHash('sha256').update(`${ownerSlug}\0${joinPath}`).digest('hex').slice(0, 32);
	return `_order_${readable || 'join'}_${digest}`;
}

export interface OrderRankDefinition {
	collection: string;
	field: string;
	ownerSlug?: string;
	joinPath?: string;
	on?: string;
	defaultSort?: string;
}

/** Todos los ranks persistidos en una colección, incluida su ordenación propia. */
export function getOrderRankDefinitions(config: FlexiCmsConfig, collectionSlug: string): OrderRankDefinition[] {
	const result: OrderRankDefinition[] = [];
	const target = config.collections.find((collection) => collection.slug === collectionSlug);
	if (!target) return result;
	if (target.orderable) result.push({ collection: collectionSlug, field: '_order', defaultSort: target.defaultSort });
	for (const owner of config.collections) {
		for (const field of owner.fields) {
			if (field.type !== 'join' || field.orderable !== true || field.collection !== collectionSlug) continue;
			result.push({
				collection: collectionSlug,
				field: getJoinOrderFieldName(owner.slug, field.name),
				ownerSlug: owner.slug,
				joinPath: field.name,
				on: field.on,
				defaultSort: field.defaultSort,
			});
		}
	}
	return result;
}

/** Inyecta metadata interna sin alterar los campos declarados por el usuario. */
export function injectOrderFields(collection: Collection, config: FlexiCmsConfig): Collection {
	const names = getOrderRankDefinitions(config, collection.slug).map((definition) => definition.field);
	const existing = new Set(flattenContainerFields(collection.fields).map((field) => field.name));
	const injected: CollectionField[] = names
		.filter((name) => !existing.has(name))
		.map((name) => ({ name, type: 'text', label: name === '_order' ? 'Orden' : 'Orden relacionado', index: true, hidden: true, orderableRank: true } as CollectionField));
	return injected.length ? { ...collection, fields: [...collection.fields, ...injected] } : collection;
}

function valueAtPath(data: Record<string, unknown>, path: string): unknown {
	return path.split('.').filter(Boolean).reduce<unknown>((value, part) => {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
		return (value as Record<string, unknown>)[part];
	}, data);
}

function fieldAtPath(fields: readonly CollectionField[], path: string): CollectionField | undefined {
	const [head, ...rest] = path.split('.').filter(Boolean);
	if (!head) return undefined;
	const field = fields.find((candidate) => 'name' in candidate && candidate.name === head)
		?? flattenContainerFields(fields).find((candidate) => candidate.name === head);
	if (!field || rest.length === 0) return field;
	if (field.type === 'group' || field.type === 'array' || field.type === 'row' || field.type === 'collapsible') {
		return fieldAtPath((field as CollectionField & { fields?: CollectionField[] }).fields ?? [], rest.join('.'));
	}
	return undefined;
}

function relationID(value: unknown, ownerSlug?: string, relationTo?: string | string[]): string | undefined {
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
	const reference = value as Record<string, unknown>;
	if (Array.isArray(relationTo)) {
		if (reference.relationTo !== ownerSlug) return undefined;
		const id = reference.value;
		if (typeof id === 'string' || typeof id === 'number') return String(id);
		if (id && typeof id === 'object' && 'id' in id) return String((id as Record<string, unknown>).id);
		return undefined;
	}
	const id = reference.id ?? reference.value;
	if (typeof id === 'string' || typeof id === 'number') return String(id);
	return undefined;
}

function matchesJoinScope(
	row: Record<string, unknown>,
	definition: OrderRankDefinition,
	field: CollectionField,
	parentId: string,
): boolean {
	const raw = valueAtPath(row, definition.on ?? '');
	const values = Array.isArray(raw) ? raw : [raw];
	return values.some((value) => relationID(value, definition.ownerSlug, field.relationTo) === parentId);
}

async function listJoinScopeRows(args: {
	db: DatabaseAdapter;
	config: FlexiCmsConfig;
	definition: OrderRankDefinition;
	parentId: string;
	sort?: SortKey[];
}): Promise<Record<string, unknown>[]> {
	const { db, config, definition, parentId, sort } = args;
	const target = config.collections.find((collection) => collection.slug === definition.collection);
	const onField = target && definition.on ? fieldAtPath(target.fields, definition.on) : undefined;
	if (!onField || !definition.on) return [];
	const queryable = !definition.on.includes('.') && !Array.isArray(onField.relationTo);
	const where = queryable ? { [definition.on]: { equals: parentId } } : undefined;
	const rows = await db.list(definition.collection, { ...(where ? { where } : {}), ...(sort ? { sort } : {}), limit: 0 });
	return rows.filter((row) => matchesJoinScope(row, definition, onField, parentId));
}

function sourceSort(raw: string | undefined): SortKey[] {
	if (raw) {
		const parsed = parseSortParam(raw.split(','));
		if (!('error' in parsed)) return [...parsed.sort, ...(!parsed.sort.some((sort) => sort.field === 'id') ? [{ field: 'id', direction: 'asc' as const }] : [])];
	}
	return [{ field: 'createdAt', direction: 'desc' }, { field: 'id', direction: 'asc' }];
}

function compareValues(a: unknown, b: unknown): number {
	if (a === b) return 0;
	if (a === null || a === undefined) return -1;
	if (b === null || b === undefined) return 1;
	const left = a instanceof Date ? a.getTime() : a;
	const right = b instanceof Date ? b.getTime() : b;
	return left < right ? -1 : left > right ? 1 : 0;
}

function sortRows(rows: Record<string, unknown>[], sort: SortKey[]): Record<string, unknown>[] {
	return [...rows].sort((a, b) => {
		for (const key of sort) {
			const result = compareValues(a[key.field], b[key.field]);
			if (result !== 0) return key.direction === 'desc' ? -result : result;
		}
		return 0;
	});
}

/**
 * Backfill lazy y scoped. Solo toca filas sin una clave válida; las lecturas
 * nunca llaman esta función. Las filas antiguas conservan su sort visible.
 */
export async function ensureOrderBackfill(args: {
	db: DatabaseAdapter;
	config: FlexiCmsConfig;
	definition: OrderRankDefinition;
	parentId?: string;
}): Promise<void> {
	const { db, config, definition, parentId } = args;
	if (definition.ownerSlug && definition.joinPath && (definition.on === undefined || parentId === undefined)) return;
	let scoped: Record<string, unknown>[];
	let legacySort = sourceSort(definition.defaultSort);
	if (definition.ownerSlug && definition.joinPath && definition.on && parentId !== undefined) {
		const owner = config.collections.find((item) => item.slug === definition.ownerSlug);
		const join = owner?.fields.find((field): field is JoinFieldType => field.type === 'join' && field.name === definition.joinPath);
		if (!join) return;
		scoped = await listJoinScopeRows({ db, config, definition, parentId });
		legacySort = sourceSort(join.defaultSort);
	} else {
		scoped = await db.list(definition.collection, { limit: 0 });
	}
	const missing = scoped.filter((row) => !isValidOrderKey(row[definition.field]));
	if (missing.length === 0) return;
	const orderedMissing = sortRows(missing, legacySort);
	const currentKeys = scoped.map((row) => row[definition.field]).filter(isValidOrderKey).sort();
	const keys = generateNKeysBetween(currentKeys.at(-1) ?? null, null, orderedMissing.length);
	for (let index = 0; index < orderedMissing.length; index++) {
		const row = orderedMissing[index];
		await db.update(definition.collection, row.id as string | number, { [definition.field]: keys[index] });
	}
}

/** Asigna nuevas claves al final para un documento que se crea o cambia de parent. */
export async function assignOrderKeys(args: {
	db: DatabaseAdapter;
	config: FlexiCmsConfig;
	collection: Collection;
	data: Record<string, unknown>;
	explicitFields?: ReadonlySet<string>;
	resetFields?: boolean;
	prepend?: boolean;
}): Promise<Record<string, unknown>> {
	const { db, config, collection, explicitFields = new Set<string>(), resetFields = false, prepend = false } = args;
	const data = { ...args.data };
	const definitions = getOrderRankDefinitions(config, collection.slug);
	for (const definition of definitions) {
		if (resetFields) delete data[definition.field];
		if (definition.ownerSlug && definition.on) {
			const target = config.collections.find((item) => item.slug === collection.slug);
			const onField = target ? fieldAtPath(target.fields, definition.on) : undefined;
			const parentId = onField ? relationID(valueAtPath(data, definition.on), definition.ownerSlug, onField.relationTo) : undefined;
			if (parentId !== undefined) await ensureOrderBackfill({ db, config, definition, parentId });
			if (explicitFields.has(definition.field) && !resetFields) {
				if (!isValidOrderKey(data[definition.field])) throw new Error(`El campo '${definition.field}' debe ser una clave de orden válida.`);
				continue;
			}
			if (parentId === undefined) continue;
			const rows = await listJoinScopeRows({
				db,
				config,
				definition,
				parentId,
				sort: [{ field: definition.field, direction: 'asc' }, { field: 'id', direction: 'asc' }],
			});
			data[definition.field] = prepend
				? generateKeyBetween(null, (rows.at(0)?.[definition.field] as string | undefined) ?? null)
				: generateKeyBetween((rows.at(-1)?.[definition.field] as string | undefined) ?? null, null);
		} else {
			await ensureOrderBackfill({ db, config, definition });
			if (explicitFields.has(definition.field) && !resetFields) {
				if (!isValidOrderKey(data[definition.field])) throw new Error(`El campo '${definition.field}' debe ser una clave de orden válida.`);
				continue;
			}
			const rows = await db.list(collection.slug, { sort: [{ field: definition.field, direction: 'asc' }, { field: 'id', direction: 'asc' }], limit: 0 });
			data[definition.field] = prepend
				? generateKeyBetween(null, (rows.at(0)?.[definition.field] as string | undefined) ?? null)
				: generateKeyBetween((rows.at(-1)?.[definition.field] as string | undefined) ?? null, null);
		}
	}
	return data;
}

/** Al cambiar la relación inversa, coloca el documento al final del nuevo padre. */
export async function assignChangedJoinOrderKeys(args: {
	db: DatabaseAdapter;
	config: FlexiCmsConfig;
	collection: Collection;
	existing: Record<string, unknown>;
	data: Record<string, unknown>;
	explicitFields?: ReadonlySet<string>;
}): Promise<Record<string, unknown>> {
	const { db, config, collection, existing, explicitFields = new Set<string>() } = args;
	const data = { ...args.data };
	for (const definition of getOrderRankDefinitions(config, collection.slug)) {
		if (!definition.ownerSlug || !definition.on) {
			if (explicitFields.has(definition.field)) await ensureOrderBackfill({ db, config, definition });
			continue;
		}
		const onField = fieldAtPath(collection.fields, definition.on);
		if (!onField) continue;
		const oldParent = relationID(valueAtPath(existing, definition.on), definition.ownerSlug, onField.relationTo);
		const newParent = relationID(valueAtPath({ ...existing, ...data }, definition.on), definition.ownerSlug, onField.relationTo);
		if (explicitFields.has(definition.field)) {
			if (newParent !== undefined) await ensureOrderBackfill({ db, config, definition, parentId: newParent });
			continue;
		}
		if (newParent === undefined || oldParent === newParent) continue;
		await ensureOrderBackfill({ db, config, definition, parentId: newParent });
		const siblings = await listJoinScopeRows({
			db,
			config,
			definition,
			parentId: newParent,
			sort: [{ field: definition.field, direction: 'asc' }, { field: 'id', direction: 'asc' }],
		});
		data[definition.field] = generateKeyBetween((siblings.at(-1)?.[definition.field] as string | undefined) ?? null, null);
	}
	return data;
}

/** Comprueba que las claves internas enviadas por CRUD usan el alfabeto acordado. */
export function validateOrderKeys(data: Record<string, unknown>, config: FlexiCmsConfig, collectionSlug: string): void {
	for (const definition of getOrderRankDefinitions(config, collectionSlug)) {
		if (Object.hasOwn(data, definition.field) && !isValidOrderKey(data[definition.field])) {
			throw new Error(`El campo '${definition.field}' debe ser una clave de orden válida (solo 0-9 y a-z).`);
		}
	}
}
