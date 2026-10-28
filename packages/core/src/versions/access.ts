import type { Where } from '@flexicms/db';

function valuesAtPath(document: Record<string, unknown>, path: string): { present: boolean; values: unknown[] } {
	let values: unknown[] = [document];
	for (const segment of path.split('.')) {
		const next: unknown[] = [];
		for (const value of values) {
			if (Array.isArray(value)) {
				next.push(...value);
				continue;
			}
			if (value && typeof value === 'object' && Object.hasOwn(value, segment)) {
				next.push((value as Record<string, unknown>)[segment]);
			}
		}
		values = next;
	}
	return { present: values.length > 0, values };
}

function equal(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) return true;
	if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
	try {
		return JSON.stringify(left) === JSON.stringify(right);
	} catch {
		return false;
	}
}

function compare(left: unknown, right: unknown): number | null {
	if (left instanceof Date || right instanceof Date) {
		const a = new Date(left as string | number | Date).getTime();
		const b = new Date(right as string | number | Date).getTime();
		return Number.isFinite(a) && Number.isFinite(b) ? a - b : null;
	}
	if ((typeof left === 'number' && typeof right === 'number') ||
		(typeof left === 'string' && typeof right === 'string')) {
		return left < right ? -1 : left > right ? 1 : 0;
	}
	return null;
}

function matchesCondition(value: unknown, present: boolean, condition: unknown): boolean {
	if (condition === null || condition === undefined) return value === null || value === undefined;
	if (Array.isArray(condition)) return condition.some((item) => equal(value, item));
	if (!condition || typeof condition !== 'object') return equal(value, condition);
	const filter = condition as Record<string, unknown>;
	for (const [operator, expected] of Object.entries(filter)) {
		switch (operator) {
			case 'equals': if (!equal(value, expected)) return false; break;
			case 'not_equals': if (equal(value, expected)) return false; break;
			case 'exists': if (Boolean(expected) !== (present && value !== null && value !== undefined)) return false; break;
			case 'in': if (!(Array.isArray(expected) && expected.some((item) => equal(value, item)))) return false; break;
			case 'not_in': if (Array.isArray(expected) && expected.some((item) => equal(value, item))) return false; break;
			case 'all': if (!(Array.isArray(value) && Array.isArray(expected) && expected.every((item) => value.some((entry) => equal(entry, item))))) return false; break;
			case 'greater_than':
			case 'greater_than_equal':
			case 'less_than':
			case 'less_than_equal': {
				const order = compare(value, expected);
				if (order === null || (operator === 'greater_than' && order <= 0) ||
					(operator === 'greater_than_equal' && order < 0) ||
					(operator === 'less_than' && order >= 0) ||
					(operator === 'less_than_equal' && order > 0)) return false;
				break;
			}
			case 'like':
			case 'contains': {
				if (typeof value !== 'string') return false;
				const needle = String(expected ?? '').toLocaleLowerCase();
				const haystack = value.toLocaleLowerCase();
				if (operator === 'contains' ? !haystack.includes(needle) : !needle.trim().split(/\s+/).every((part) => haystack.includes(part))) return false;
				break;
			}
			default:
				// Fail closed for spatial or future operators not evaluated here.
				return false;
		}
	}
	return true;
}

/** Fail-closed in-memory check for read access Where constraints on a draft snapshot. */
export function matchesAccessWhere(document: Record<string, unknown>, where: Where): boolean {
	for (const [key, condition] of Object.entries(where)) {
		if (key === 'and') {
			if (!Array.isArray(condition) || !condition.every((item) => matchesAccessWhere(document, item as Where))) return false;
			continue;
		}
		if (key === 'or') {
			if (!Array.isArray(condition) || !condition.some((item) => matchesAccessWhere(document, item as Where))) return false;
			continue;
		}
		const path = valuesAtPath(document, key);
		const matches = path.present
			? path.values.some((value) => matchesCondition(value, true, condition))
			: matchesCondition(undefined, false, condition);
		if (!matches) return false;
	}
	return true;
}
