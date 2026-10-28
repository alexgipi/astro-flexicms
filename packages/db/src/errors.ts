import { errorResponse, jsonError } from '../../../src/lib/api/errors';

interface DbErrorInfo {
	status: number;
	message: string;
}

const PG_UNIQUE = '23505';
const PG_FOREIGN_KEY = '23503';
const PG_NOT_NULL = '23502';
const PG_CHECK = '23514';
const PG_BAD_TYPE = '22P02';
const MONGO_DUP = 11000;

/** `(campo)=(valor)` dentro del `detail` de pg (independiente del idioma del servidor). */
const KEY_DETAIL = /\(([^)]+)\)=\(([^)]*)\)/;

const uniqueMessage = (field: string, value: string): string =>
	value
		? `A document with the field "${field}" already uses the value "${value}".`
		: `A document with a duplicate value for the field "${field}" already exists.`;

const fieldFromDetail = (detail: string): string | null => {
	const match = KEY_DETAIL.exec(detail);
	return match ? match[1] : null;
};

const fieldFromConstraint = (constraint: string): string => {
	const base = constraint.replace(/_idx$/, '').replace(/^[a-z0-9]+_/i, '');
	return base;
};

function pgError(info: Record<string, unknown>): DbErrorInfo | null {
	const code = info.code;
	const detail = typeof info.detail === 'string' ? info.detail : '';
	const constraint = typeof info.constraint === 'string' ? info.constraint : '';
	const field = fieldFromDetail(detail) ?? (constraint ? fieldFromConstraint(constraint) : undefined);

	switch (code) {
		case PG_UNIQUE: {
			const value = KEY_DETAIL.exec(detail)?.[2] ?? '';
			return { status: 400, message: uniqueMessage(field ?? 'value', value) };
		}
		case PG_FOREIGN_KEY:
			return {
				status: 400,
				message: 'The document references a record that no longer exists or is in use.',
			};
		case PG_NOT_NULL:
			return { status: 400, message: `A value for the required field "${field ?? 'value'}" is missing.` };
		case PG_CHECK:
			return {
				status: 400,
				message: `The value of "${field ?? 'the field'}" violates an integrity constraint.`,
			};
		case PG_BAD_TYPE:
			return {
				status: 400,
				message: `The value provided for "${field ?? 'the field'}" has an invalid type.`,
			};
		default:
			return null;
	}
}

function mongoError(info: Record<string, unknown>): DbErrorInfo | null {
	if (info.code !== MONGO_DUP) return null;
	const keyValue =
		info.keyValue && typeof info.keyValue === 'object' ? (info.keyValue as Record<string, unknown>) : {};
	const field = Object.keys(keyValue)[0];
	const value = field !== undefined ? String(keyValue[field] ?? '') : '';
	return { status: 400, message: uniqueMessage(field ?? 'value', value) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/**
 * Traduce una violación de constraint de la base de datos (Postgres y Mongo) a
 * un mensaje legible + status. Devuelve `null` si el error no es reconocido.
 *
 * Drizzle envuelve el error original del driver en `DrizzleQueryError.cause`,
 * por lo que se recorre la cadena de `cause` hasta encontrar un `.code` de
 * violación de constraint (pg `23505`/`23503`/... o mongo `11000`).
 */
export function dbErrorInfo(error: unknown): DbErrorInfo | null {
	if (!isRecord(error)) return null;
	let current: unknown = error;
	for (let depth = 0; depth < 5 && isRecord(current); depth++) {
		if (current.code === MONGO_DUP) return mongoError(current);
		if (typeof current.code === 'string') {
			const info = pgError(current);
			if (info) return info;
		}
		current = current.cause;
	}
	return null;
}

/**
 * Versión en texto del mensaje de error para arrays de errores por fila:
 * devuelve el mensaje legible si es una violación de constraint, o el error
 * serializado original en caso contrario.
 */
export function friendlyDbError(error: unknown): string {
	return dbErrorInfo(error)?.message ?? String(error);
}

/**
 * Respuesta de error para el catch de una ruta: si el error es una violación de
 * constraint de la BD devuelve un mensaje legible; en caso contrario mantiene
 * el comportamiento actual (500 con el error serializado).
 */
export function respondDbError(error: unknown): Response {
	const info = dbErrorInfo(error);
	return info ? errorResponse(info.message, info.status) : jsonError(String(error), 500);
}