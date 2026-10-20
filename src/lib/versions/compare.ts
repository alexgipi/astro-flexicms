export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export const MISSING: unique symbol = Symbol('missing');
export type Missing = typeof MISSING;

export interface Change {
	path: Array<string | number>;
	kind: 'added' | 'removed' | 'changed';
	before: JsonValue | Missing;
	after: JsonValue | Missing;
}

function equalJSON(left: JsonValue, right: JsonValue): boolean {
	if (left === right) return true;
	if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
	if (Array.isArray(left) || Array.isArray(right)) {
		return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
			left.every((value, index) => equalJSON(value, right[index]));
	}
	const leftKeys = Object.keys(left).sort();
	const rightKeys = Object.keys(right).sort();
	return leftKeys.length === rightKeys.length && leftKeys.every((key, index) =>
		key === rightKeys[index] && equalJSON(left[key], right[key]));
}

/** Structural comparison. Object key order is ignored; arrays are atomic values. */
export function compareJSON(
	before: JsonValue | Missing,
	after: JsonValue | Missing,
	path: Array<string | number> = [],
): Change[] {
	if (before === MISSING) {
		return after === MISSING ? [] : [{ path, kind: 'added', before: MISSING, after }];
	}
	if (after === MISSING) return [{ path, kind: 'removed', before, after: MISSING }];
	if (equalJSON(before, after)) return [];
	if (isRecord(before) && isRecord(after)) {
		const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
		const changes: Change[] = [];
		for (const key of keys) {
			const hasBefore = Object.hasOwn(before, key);
			const hasAfter = Object.hasOwn(after, key);
			changes.push(...compareJSON(
				hasBefore ? before[key] : MISSING,
				hasAfter ? after[key] : MISSING,
				[...path, key],
			));
		}
		return changes;
	}
	return [{ path, kind: 'changed', before, after }];
}

function isRecord(value: JsonValue): value is { [key: string]: JsonValue } {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface ProjectionNode {
	whole: boolean;
	children: Map<string | number, ProjectionNode>;
}

/** Projects both documents to changed paths while preserving ancestor containers. */
export function projectModifiedJSON(value: JsonValue | Missing, changes: readonly Change[]): JsonValue | Missing {
	const root: ProjectionNode = { whole: false, children: new Map() };
	for (const change of changes) {
		let node = root;
		for (const part of change.path) {
			let child = node.children.get(part);
			if (!child) {
				child = { whole: false, children: new Map() };
				node.children.set(part, child);
			}
			node = child;
		}
		node.whole = true;
	}
	return project(value, root);
}

function project(value: JsonValue | Missing, node: ProjectionNode): JsonValue | Missing {
	if (value === MISSING) return MISSING;
	if (node.whole || node.children.size === 0) return value;
	if (Array.isArray(value)) return value;
	if (!isRecord(value)) return value;
	const out: { [key: string]: JsonValue } = {};
	for (const [key, child] of node.children) {
		if (typeof key !== 'string' || !Object.hasOwn(value, key)) continue;
		const projected = project(value[key], child);
		if (projected !== MISSING) out[key] = projected;
	}
	return out;
}

/** Stable JSON serialization for line diff: object keys sort, array order remains. */
export function canonicalJSON(value: JsonValue): JsonValue {
	if (Array.isArray(value)) return value.map(canonicalJSON);
	if (!isRecord(value)) return value;
	const out: { [key: string]: JsonValue } = {};
	for (const key of Object.keys(value).sort()) out[key] = canonicalJSON(value[key]);
	return out;
}

export function serializeCanonicalJSON(value: JsonValue): string {
	return JSON.stringify(canonicalJSON(value), null, 2);
}

/** JSON Pointer-style path key, escaping `~` and `/` without losing key identity. */
export function changePathKey(path: readonly (string | number)[]): string {
	return path.map((part) => String(part).replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
}
