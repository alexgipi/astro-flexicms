import type { Where } from '@flexicms/db';
import type { JoinsOptions, JoinQueryOptions } from './local-api/types';
import { parseWhere } from './parse-where';
import { isPlainWhere } from './flexi/config-helpers';

/**
 * Parseo REST de las query options de joins (fields/join R5, parity Payload):
 *
 * - `?joins=false` → `false` (desactiva todos los joins);
 * - `?joins[posts][limit]=5&joins[posts][sort]=-createdAt&joins[posts][count]=true`;
 * - `?joins[posts][where][title][equals]=x` (mismo parser de `where[...]`);
 * - `?joins[posts][where]=<json>` (alternativa JSON).
 */
export function parseJoins(
	params: URLSearchParams,
): { joins: JoinsOptions | undefined } | { error: string } {
	const joinsRaw = params.get('joins');
	if (joinsRaw === 'false') return { joins: false };

	const joinKeys = [...params.keys()].filter((k) => k.startsWith('joins['));
	if (joinKeys.length === 0) return { joins: undefined };

	const joins: Record<string, JoinQueryOptions> = {};
	const whereEveryKey = new RegExp(/^joins\[([^\]]+)\]\[where\](\[.*)$/);
	const whereJsonKey = /^joins\[([^\]]+)\]\[where\]$/;
	const scalarKey = /^joins\[([^\]]+)\]\[([^.\]]+)\]$/;

	const whereSub: Record<string, [string, string][]> = {};
	const whereJson: Record<string, string> = {};

	for (const key of joinKeys) {
		const whereMatch = whereEveryKey.exec(key);
		if (whereMatch) {
			const field = whereMatch[1];
			const value = params.get(key);
			if (value === null) continue;
			(whereSub[field] ??= []).push([`where${whereMatch[2]}`, value]);
			continue;
		}
		const jsonMatch = whereJsonKey.exec(key);
		if (jsonMatch) {
			const value = params.get(key);
			if (value !== null) whereJson[jsonMatch[1]] = value;
			continue;
		}
		const scalarMatch = scalarKey.exec(key);
		if (!scalarMatch) {
			return { error: `clave '${key}' no sigue joins[field][prop]` };
		}
		const [, field, prop] = scalarMatch;
		const value = params.get(key);
		if (value === null) continue;
		const current = (joins[field] ??= {});
		if (prop === 'limit') {
			const n = Number(value);
			if (!Number.isInteger(n) || n < 0) {
				return { error: `joins[${field}].limit debe ser un entero >= 0` };
			}
			current.limit = n;
		} else if (prop === 'sort') {
			current.sort = value;
		} else if (prop === 'count') {
			current.count = value === 'true';
		} else {
			return { error: `joins[${field}].${prop} no es una opción válida (limit/sort/count/where)` };
		}
	}

	for (const field of new Set([...Object.keys(whereSub), ...Object.keys(whereJson)])) {
		const target = (joins[field] ??= {});
		const sub = whereSub[field];
		const json = whereJson[field];
		if (sub && sub.length > 0) {
			const parsed = parseWhere(new URLSearchParams(sub));
			if ('error' in parsed) return { error: `joins[${field}].where: ${parsed.error}` };
			target.where = parsed.where;
		} else if (json !== undefined) {
			try {
				const obj = JSON.parse(json) as unknown;
				if (!isPlainWhere(obj)) {
					return { error: `joins[${field}].where no es un Where válido` };
				}
				target.where = obj as Where;
			} catch {
				return { error: `joins[${field}].where no es JSON válido` };
			}
		}
	}

	return { joins };
}