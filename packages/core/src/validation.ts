import type { CollectionField, ValidateContext } from './flexi/types';
import type { OperationRequest } from './local-api/types';
import {
	collectRichTextBlocks,
	isEmptyDoc,
	isRichTextDoc,
	validateRichTextDoc,
	type RichTextDoc,
} from '@flexicms/richtext/server';
import { resolveBlocks } from './flexi/blocks';
import { flattenContainerFields } from './layout';
import { formatFieldLabel, resolveConfiguredLabel } from './flexi/labels';

export interface FieldError {
	field: string;
	message: string;
}

export interface ValidateArgs {
	data: Record<string, unknown>;
	siblingData?: Record<string, unknown>;
	operation: 'create' | 'update';
	path?: string;
	id?: string | number;
	req?: OperationRequest;
	event?: 'onChange' | 'submit';
	/** Internal draft mode: skip only required checks, retaining custom/type validation. */
	skipRequired?: boolean;
}

export interface DefaultValueArgs {
	user?: Record<string, unknown> | null;
	locale?: string;
	req?: OperationRequest;
}

/**
 * Regex de email de FlexiCMS (email/spec R3.2): simple y coherente, sin
 * depender de librerías externas.
 */
const EMAIL_REGEX = /^\S+@\S+\.\S+$/;

/** Helper reutilizable de formato de email (email/spec R3.2, desviación). */
export function email(value: unknown): boolean {
	return typeof value === 'string' && value.trim() !== '' && EMAIL_REGEX.test(value.trim());
}

const label = (field: CollectionField): string => resolveConfiguredLabel(field.label, 'en', 'en', formatFieldLabel((field as { name?: string }).name ?? '') || 'campo');
const requiredMsg = (field: CollectionField): string =>
	`El campo ${label(field)} es obligatorio`;
const emptyString = (value: unknown): boolean =>
	value === null || value === undefined || String(value).trim() === '';

/**
 * Validación default del tipo (R5.5). Cobertura por tipo:
 * - string (`text`/`textarea`/`slug`/`upload`/`email`/`code`): required → minLength → maxLength (+ formato email);
 * - `radio`/`select`: required + valor entre los `values` de `options` (en `select` con `hasMany`, array);
 * - `number`: required + `min`/`max`;
 * - `date`: required + parseable como fecha;
 * - `json`: required + JSON serializable (round-trip);
 * - `checkbox`: required = presencia (`false` es válido).
 */
export function defaultValidateType(
	field: CollectionField,
	value: unknown,
	options: { skipRequired?: boolean } = {},
): true | string {
	const isRequired = field.required === true && options.skipRequired !== true;
	switch (field.type) {
		case 'checkbox': {
			if (isRequired && (value === null || value === undefined)) {
				return requiredMsg(field);
			}
			return true;
		}
		case 'number': {
			const range = field as { min?: number; max?: number };
			if (
				isRequired &&
				(value === null ||
					value === undefined ||
					value === '' ||
					Number.isNaN(Number(value)))
			) {
				return requiredMsg(field);
			}
			if (value === null || value === undefined || value === '') return true;
			const n = Number(value);
			if (Number.isNaN(n)) return `El campo ${label(field)} debe ser un número válido`;
			if (range.min !== undefined && n < range.min) {
				return `El campo ${label(field)} debe ser mayor o igual que ${range.min}`;
			}
			if (range.max !== undefined && n > range.max) {
				return `El campo ${label(field)} debe ser menor o igual que ${range.max}`;
			}
			return true;
		}
		case 'date': {
			if (isRequired && emptyString(value)) return requiredMsg(field);
			if (emptyString(value)) return true;
			const date = new Date(String(value));
			if (Number.isNaN(date.getTime())) {
				return `El campo ${label(field)} debe ser una fecha válida (ISO 8601 o timestamp)`;
			}
			return true;
		}
		case 'point': {
			if (isRequired && (value === null || value === undefined)) {
				return requiredMsg(field);
			}
			if (value === null || value === undefined || value === '') return true;
			const raw = Array.isArray(value)
				? value
				: typeof value === 'object' && value !== null
					? [Number((value as Record<string, unknown>).lng ?? (value as Record<string, unknown>).lon), Number((value as Record<string, unknown>).lat)]
					: null;
			if (raw === null || raw.length !== 2) {
				return `El campo ${label(field)} debe ser [longitud, latitud]`;
			}
			const lng = Number(raw[0]);
			const lat = Number(raw[1]);
			if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
				return `El campo ${label(field)} debe contener números válidos`;
			}
			if (lat < -90 || lat > 90) {
				return `El campo ${label(field)} tiene una latitud fuera de rango (-90..90)`;
			}
			if (lng < -180 || lng > 180) {
				return `El campo ${label(field)} tiene una longitud fuera de rango (-180..180)`;
			}
			return true;
		}
		case 'json': {
			if (isRequired && (value === null || value === undefined)) {
				return requiredMsg(field);
			}
			if (value === null || value === undefined) return true;
			const text = typeof value === 'string' ? value.trim() : '';
			if (typeof value === 'string') {
				if (text === '') return true;
				try {
					JSON.parse(text);
				} catch {
					return `El campo ${label(field)} debe ser JSON válido`;
				}
			} else {
				try {
					JSON.stringify(value);
				} catch {
					return `El campo ${label(field)} debe ser JSON serializable`;
				}
			}
			return true;
		}
		case 'radio':
		case 'select':
			return validateOptionsField(field, value, { skipRequired: options.skipRequired });
		case 'upload':
			return validateUploadField(field, value, { skipRequired: options.skipRequired });
		case 'array': {
			const arrayField = field as CollectionField & { minRows?: number; maxRows?: number };
			const rows = Array.isArray(value) ? value : value === null || value === undefined ? [] : null;
			if (rows === null) {
				return `El campo ${label(field)} debe ser un array de filas`;
			}
			if (isRequired && rows.length === 0) {
				return requiredMsg(field);
			}
			if (arrayField.minRows !== undefined && rows.length < arrayField.minRows) {
				return `El campo ${label(field)} debe tener al menos ${arrayField.minRows} filas`;
			}
			if (arrayField.maxRows !== undefined && rows.length > arrayField.maxRows) {
				return `El campo ${label(field)} no puede superar ${arrayField.maxRows} filas`;
			}
			return true;
		}
		case 'blocks': {
			const blocksField = field as CollectionField & { minRows?: number; maxRows?: number };
			const rows = Array.isArray(value) ? value : value === null || value === undefined ? [] : null;
			if (rows === null) {
				return `El campo ${label(field)} debe ser un array de bloques`;
			}
			if (isRequired && rows.length === 0) {
				return requiredMsg(field);
			}
			if (blocksField.minRows !== undefined && rows.length < blocksField.minRows) {
				return `El campo ${label(field)} debe tener al menos ${blocksField.minRows} bloques`;
			}
			if (blocksField.maxRows !== undefined && rows.length > blocksField.maxRows) {
				return `El campo ${label(field)} no puede superar ${blocksField.maxRows} bloques`;
			}
			const resolved = resolveBlocks(field);
			for (const item of rows) {
				if (!item || typeof item !== 'object' || Array.isArray(item)) {
					return `El campo ${label(field)} contiene un bloque mal formado`;
				}
				const slug = String((item as Record<string, unknown>).blockType ?? '');
				if (slug === '' || !resolved.some((b) => b.slug === slug)) {
					return `El campo ${label(field)} contiene un bloque con blockType '${slug}' no permitido`;
				}
			}
			return true;
		}
		case 'group': {
			if (!(field as { name?: string }).name) return true;
			const groupValue = value === null || value === undefined ? null : value;
			if (isRequired && groupValue === null) {
				return requiredMsg(field);
			}
			if (groupValue !== null && (typeof groupValue !== 'object' || Array.isArray(groupValue))) {
				return `El campo ${label(field)} debe ser un objeto`;
			}
			return true;
		}
		case 'richText': {
			// R4.2: el vacío normalizado (null) o el doc sin contenido que emite
			// Tiptap al montar ({ type: 'doc', content: [{ type: 'paragraph' }] })
			// no cuentan como valor para `required`.
			if (isRequired && (value === null || value === undefined || (isRichTextDoc(value) && isEmptyDoc(value)))) {
				return requiredMsg(field);
			}
			if (value === null || value === undefined) return true;
			// R4.1: forma estricta del documento (raíz, vocabulario R2.3, marks,
			// forma del nodo flexiBlock). Sin esto, un cliente arbitrario (API, import)
			// cuela una string.
			const reason = validateRichTextDoc(value);
			if (reason !== true) return `El campo ${label(field)} ${reason}`;
			// R6: el nodo `flexiBlock` solo puede contener blockType declarados en el
			// campo (blocks/blockReferences), igual que el campo `blocks` juzga
			// sus filas. Los campos de cada bloque los valida validateFieldsData.
			// (`validateRichTextDoc` ya garantizó que es un doc con esa forma.)
			const found = collectRichTextBlocks(value as RichTextDoc);
			if (found.length > 0) {
				const resolved = resolveBlocks(field);
				if (resolved.length === 0) {
					return `El campo ${label(field)} no declara bloques pero el documento contiene uno`;
				}
				for (const item of found) {
					const slug = String(item.attrs.blockType ?? '');
					if (!resolved.some((b) => b.slug === slug)) {
						return `El campo ${label(field)} contiene un bloque con blockType '${slug}' no permitido`;
					}
				}
			}
			return true;
		}
		case 'join':
		case 'ui':
			return true;
		default:
			break;
	}

	const stringValue = value === null || value === undefined ? '' : String(value);

	if (isRequired && stringValue.trim() === '') {
		return requiredMsg(field);
	}

	const minLength = (field as { minLength?: number }).minLength;
	if (minLength !== undefined && stringValue.length < minLength) {
		return `El campo ${label(field)} debe tener al menos ${minLength} caracteres`;
	}

	const maxLength = (field as { maxLength?: number }).maxLength;
	if (maxLength !== undefined && stringValue.length > maxLength) {
		return `El campo ${label(field)} no puede superar ${maxLength} caracteres`;
	}

	if (field.type === 'email' && stringValue.trim() !== '' && !email(stringValue)) {
		return `El campo ${label(field)} no es una dirección de email válida`;
	}

	return true;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateUploadField(field: CollectionField, value: unknown, options: { skipRequired?: boolean } = {}): true | string {
	const upload = field as CollectionField & { minRows?: number; maxRows?: number };
	const polymorphic = Array.isArray(field.relationTo);
	const targets = polymorphic ? field.relationTo as unknown[] : [field.relationTo];
	const empty = value === null || value === undefined || value === '';
	const isRequired = field.required === true && options.skipRequired !== true;
	if (field.hasMany) {
		if (empty) {
			return isRequired ? requiredMsg(field) : true;
		}
		if (!Array.isArray(value)) return `El campo ${label(field)} debe ser un array de referencias`;
		if (isRequired && value.length === 0) return requiredMsg(field);
		if (upload.minRows !== undefined && value.length < upload.minRows) {
			return `El campo ${label(field)} debe tener al menos ${upload.minRows} uploads`;
		}
		if (upload.maxRows !== undefined && value.length > upload.maxRows) {
			return `El campo ${label(field)} no puede superar ${upload.maxRows} uploads`;
		}
		for (const item of value) {
			const result = validateUploadReference(targets, polymorphic, item);
			if (result !== true) return result;
		}
		return true;
	}
	if (empty) return isRequired ? requiredMsg(field) : true;
	return validateUploadReference(targets, polymorphic, value);
}

function validateUploadReference(targets: unknown[], polymorphic: boolean, value: unknown): true | string {
	let id: unknown = value;
	if (polymorphic) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) {
			return 'La referencia de upload polimórfica debe incluir relationTo y value';
		}
		const reference = value as Record<string, unknown>;
		if (!targets.includes(reference.relationTo)) return 'La colección de destino no está permitida para este upload';
		id = reference.value;
	} else if (typeof value !== 'string') {
		return 'La referencia de upload debe ser un ID string';
	}
	if (typeof id !== 'string' || !UUID_REGEX.test(id)) return 'La referencia de upload debe ser un UUID válido';
	return true;
}

const validateOptionsField = (
	field: CollectionField,
	value: unknown,
	validationOptions: { skipRequired?: boolean } = {},
): true | string => {
	const options = (field as { options?: { label: string; value: string }[] }).options ?? [];
	const isRequired = field.required === true && validationOptions.skipRequired !== true;
	if (field.hasMany) {
		if (isRequired && (!Array.isArray(value) || value.length === 0)) {
			return requiredMsg(field);
		}
		if (!Array.isArray(value)) {
			if (value === null || value === undefined || value === '') return true;
			return `El campo ${label(field)} debe ser un array de valores`;
		}
		for (const item of value) {
			if (!options.some((o) => o.value === String(item))) {
				return `El campo ${label(field)} contiene un valor no permitido`;
			}
		}
		return true;
	}
	if (isRequired && emptyString(value)) return requiredMsg(field);
	if (emptyString(value)) return true;
	const stringValue = String(value);
	if (options.length > 0 && !options.some((o) => o.value === stringValue)) {
		return `El campo ${label(field)} contiene un valor no permitido`;
	}
	return true;
};

/** Resultado de validar un campo: `true` o mensaje de error (R5.1/R5.3). */
export function validateFieldValue(
	field: CollectionField,
	value: unknown,
	ctx: ValidateContext,
	options: { skipRequired?: boolean } = {},
): true | string {
	if (field.type === 'upload') {
		const result = defaultValidateType(field, value, options);
		if (result !== true) return result;
	}
	if (field.validate !== undefined) {
		const result = field.validate(value, ctx);
		if (result === true || typeof result === 'string') return result;
		return `El campo ${label(field)} no es válido`;
	}
	return defaultValidateType(field, value, options);
}

/**
 * Valida los campos de `data` (R5.4 server). En `create` valida todos los
 * declarados: los presentes con sus reglas y los ausentes solo por `required`
 * (los ocultos por `condition` no se envían desde el Admin; los `defaultValue`
 * ya se aplicaron con `applyFieldDefaults`). En `update` solo los presentes.
 */
export function validateFieldsData(
	fields: readonly CollectionField[],
	data: Record<string, unknown>,
	args: ValidateArgs,
): FieldError[] {
	const ctx: ValidateContext = {
		data: args.data,
		siblingData: args.siblingData ?? args.data,
		operation: args.operation,
		path: args.path,
		id: args.id,
		req: args.req,
		event: args.event,
	};
	const errors: FieldError[] = [];
	const expanded = flattenContainerFields(fields);
	for (const field of expanded) {
		if (field.hidden === true || field.writeProtected === true) continue;
		if (field.admin?.condition) {
			const visible = field.admin.condition(
				args.data ?? {},
				args.siblingData ?? args.data ?? {},
				{ operation: args.operation, path: field.name, user: null },
			);
			if (!visible) continue;
		}
		const present = field.name in data;
		if (!present) {
			if (args.operation === 'create' && field.required === true && args.skipRequired !== true) {
				errors.push({
					field: field.name,
					message: `El campo ${label(field)} es obligatorio`,
				});
			}
			continue;
		}
		const value = data[field.name];
		const result = validateFieldValue(field, value, ctx, { skipRequired: args.skipRequired });
		if (result !== true) {
			errors.push({ field: field.name, message: result });
			continue;
		}
		if (field.type === 'array' && Array.isArray(value)) {
			const rowFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
			for (let i = 0; i < value.length; i += 1) {
				const row = value[i];
				if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
				const record = row as Record<string, unknown>;
				const rowErrors = validateFieldsData(rowFields, record, {
					...args,
					data: args.data,
					siblingData: record,
					path: `${field.name}.${i}`,
				});
				for (const err of rowErrors) {
					errors.push({ field: `${field.name}.${i}.${err.field}`, message: err.message });
				}
			}
		}
		if (field.type === 'group' && value && typeof value === 'object' && !Array.isArray(value)) {
			const groupField = field as CollectionField & { fields?: CollectionField[] };
			const groupErrors = validateFieldsData(groupField.fields ?? [], value as Record<string, unknown>, {
				...args,
				data: args.data,
				siblingData: value as Record<string, unknown>,
				path: field.name,
			});
			for (const err of groupErrors) {
				errors.push({ field: `${field.name}.${err.field}`, message: err.message });
			}
		}
		if (field.type === 'blocks' && Array.isArray(value)) {			const blocksField = field as CollectionField & {
				filterOptions?: (args: { siblingData: Record<string, unknown> }) => string[] | true;
			};
			if (typeof blocksField.filterOptions === 'function') {
				const allowed = (() => {
					try {
						return blocksField.filterOptions!({ siblingData: args.siblingData ?? args.data });
					} catch {
						return true;
					}
				})();
				if (allowed !== true && Array.isArray(allowed)) {
					const bad = value.find(
						(v) =>
							v &&
							typeof v === 'object' &&
							!Array.isArray(v) &&
							!allowed.includes(String((v as Record<string, unknown>).blockType ?? '')),
					);
					if (bad !== undefined) {
						errors.push({
							field: field.name,
							message: `El campo ${label(field)} contiene un bloque no permitido según filterOptions`,
						});
					}
				}
			}
			const resolved = resolveBlocks(field);
			for (let i = 0; i < value.length; i += 1) {
				const item = value[i];
				if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
				const record = item as Record<string, unknown>;
				const block = resolved.find((b) => b.slug === String(record.blockType ?? ''));
				if (!block) continue;
				const blockErrors = validateFieldsData(block.fields, record, {
					...args,
					data: args.data,
					siblingData: record,
					path: `${field.name}.${i}`,
				});
				for (const err of blockErrors) {
					errors.push({ field: `${field.name}.${i}.${err.field}`, message: err.message });
				}
			}
		}
		if (field.type === 'richText' && value && typeof value === 'object' && !Array.isArray(value)) {
			// R6: cada bloque embebido se valida con las mismas reglas que una fila
			// del campo `blocks` (mismo resolved, mismos block.fields). El shape del
			// nodo y el blockType permitido ya los rechazó defaultValidateType.
			const resolved = resolveBlocks(field);
			if (resolved.length === 0) continue;
			const found = collectRichTextBlocks(value as { type: 'doc'; content?: unknown[] });
			for (const entry of found) {
				const block = resolved.find((b) => b.slug === String(entry.attrs.blockType ?? ''));
				if (!block) continue;
				const nodeIndex = entry.nodePath.join('.');
				const blockErrors = validateFieldsData(block.fields, entry.attrs, {
					...args,
					data: args.data,
					siblingData: entry.attrs,
					path: `${field.name}.block.${nodeIndex}`,
				});
				for (const err of blockErrors) {
					errors.push({ field: `${field.name}.block.${nodeIndex}.${err.field}`, message: err.message });
				}
			}
		}
	}
	return errors;
}

/**
 * Aplica `defaultValue` en `create` a los campos ausentes del body (R6.2).
 * Estático o función `({ user, locale, req }) => value` (R6.1).
 */
export function applyFieldDefaults(
	fields: readonly CollectionField[],
	data: Record<string, unknown>,
	args: DefaultValueArgs,
): void {
	for (const field of flattenContainerFields(fields)) {
		if (data[field.name] !== undefined) continue;
		const defaultValue = (field as { defaultValue?: unknown }).defaultValue;
		if (defaultValue === undefined || defaultValue === null) continue;
		if (typeof defaultValue === 'function') {
			data[field.name] = (defaultValue as (dv: DefaultValueArgs) => unknown)({
				user: args.user,
				locale: args.locale,
				req: args.req,
			});
		} else {
			data[field.name] = defaultValue;
		}
	}
}
