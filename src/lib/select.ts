import qs from 'qs';
import type { PopulateType, SelectType } from './db';
import type { CollectionField } from './flexi/types';
import { flattenContainerFields } from './layout';

const BUILTIN_COLUMNS = ['id', 'createdAt', 'updatedAt'];

export function knownColumns(collection: { fields: readonly CollectionField[] }): string[] {
	return [
		...BUILTIN_COLUMNS,
		...flattenContainerFields(collection.fields)
			.filter((f) => !['join', 'ui'].includes(f.type))
			.map((f) => f.name),
	];
}

function coerceSelect(obj: Record<string, unknown>): SelectType {
	const out: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(obj)) {
		if (key === '__proto__') continue;
		if (typeof value === 'boolean') {
			out[key] = value;
		} else if (value === 'true') {
			out[key] = true;
		} else if (value === 'false') {
			out[key] = false;
		} else if (typeof value === 'object' && (value === null || Array.isArray(value) && (value as unknown[]).length === 0)) {
			continue;
		} else {
			throw new Error(`select inválido en '${key}'`);
		}
	}
	return out;
}

function bracketQuery(params: URLSearchParams, prefix: string): string {
	return [...params.entries()]
		.filter(([k]) => k.startsWith(`${prefix}[`))
		.map(([k, v]) => `${decodeURIComponent(k)}=${decodeURIComponent(v)}`)
		.join('&');
}

export function parseSelect(params: URLSearchParams): { select: SelectType | undefined } | { error: string } {
	if ([...params.keys()].some((k) => k.startsWith('select['))) {
		const parsed = qs.parse(bracketQuery(params, 'select'), { depth: 20 });
		const obj = (parsed.select ?? parsed) as Record<string, unknown>;
		try {
			return { select: coerceSelect(obj) };
		} catch (error) {
			return { error: String(error) };
		}
	}

	const selectRaw = params.get('select');
	if (selectRaw === null) return { select: undefined };
	if (selectRaw.trim() === '') return { select: {} };
	return { error: 'select inválido' };
}

export function parsePopulate(params: URLSearchParams): { populate: PopulateType | undefined } | { error: string } {
	if ([...params.keys()].some((k) => k.startsWith('populate['))) {
		const parsed = qs.parse(bracketQuery(params, 'populate'), { depth: 20 });
		const obj = (parsed.populate ?? parsed) as Record<string, unknown>;
		const out: PopulateType = {};
		try {
			for (const [collection, sel] of Object.entries(obj)) {
				if (collection === '__proto__') continue;
				if (typeof sel !== 'object' || sel === null || Array.isArray(sel)) {
					return { error: 'populate inválido' };
				}
				out[collection] = coerceSelect(sel as Record<string, unknown>);
			}
			return { populate: out };
		} catch (error) {
			return { error: String(error) };
		}
	}

	const populateRaw = params.get('populate');
	if (populateRaw === null) return { populate: undefined };
	if (populateRaw.trim() === '') return { populate: {} };
	return { error: 'populate inválido' };
}

export function resolveSelectColumns(
	known: string[],
	raw: SelectType | undefined,
	force: readonly string[] = [],
): string[] | undefined {
	if (raw === undefined) return undefined;

	const keys = Object.keys(raw).filter((k) => k !== '__proto__');
	let cols: string[];
	if (keys.length === 0) {
		cols = ['id'];
	} else {
		const hasTrue = keys.some((k) => raw[k] === true);
		cols = hasTrue
			? known.filter((k) => raw[k] === true)
			: known.filter((k) => raw[k] !== false);
		if (!cols.includes('id')) cols.unshift('id');
	}

	for (const f of force) if (known.includes(f) && !cols.includes(f)) cols.push(f);
	return cols;
}