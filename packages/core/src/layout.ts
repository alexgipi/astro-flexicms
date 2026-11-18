import type { CollectionField } from '@flexicms/core/flexi/types';
import { resolveBlocks } from '@flexicms/core/flexi/blocks';

/**
 * Campo de datos efectivo devuelto por `flattenContainerFields`: garantiza
 * `name` (los contenedores row/collapsible/tabs no lo tienen; sus hijos sí).
 */
export type FlattenedField = CollectionField & { name: string };

/**
 * Contenedores solo-presentación (row/collapsible/tabs y group sin `name`): no
 * tienen valor propio; sus `fields` se resuelven en el nivel del padre (tabs con
 * `name` en la tab se tratan como un `group` con ese nombre).
 */
export function isLayoutField(field: CollectionField): boolean {
	return field.type === 'row' || field.type === 'collapsible' || field.type === 'tabs' || field.type === 'ui' || (field.type === 'group' && !(field as { name?: string }).name);
}

/**
 * Expande los contenedores transparentes al nivel del padre (row/collapsible/tabs y
 * group sin `name`):
 * - `row`/`collapsible`/`group` sin `name` → sus `fields` quedan planos en el padre;
 * - `tabs` → cada tab sin `name` se aplana; una tab con `name` se convierte en un
 *   `group` sintético `{ name: tab.name, type: 'group', fields: tab.fields }`.
 *
 * Se usa en toda capa que itera campos efectivos de datos (esquema/columnas,
 * select, casting, validación, access, search, etc.) para que los hijos de un
 * layout top-level se traten como campos raíz del documento.
 */
export function flattenContainerFields(fields: readonly CollectionField[]): FlattenedField[] {
	const out: FlattenedField[] = [];
	for (const field of fields) {
		if (field.type === 'row' || field.type === 'collapsible' || (field.type === 'group' && !(field as { name?: string }).name)) {
			out.push(...flattenContainerFields((field as { fields?: CollectionField[] }).fields ?? []));
		} else if (field.type === 'tabs') {
			for (const tab of (field as { tabs?: { name?: string; fields?: CollectionField[] }[] }).tabs ?? []) {
				if (tab.name !== undefined && tab.name !== '') {
					out.push({ name: tab.name, type: 'group', fields: tab.fields ?? [] } as FlattenedField);
				} else {
					out.push(...flattenContainerFields(tab.fields ?? []));
				}
			}
		} else if (field.type === 'ui') {
			continue;
		} else {
			out.push(field as FlattenedField);
		}
	}
	return out;
}

/** Nombres de los campos de datos efectivos top-level (con layout expandido). */
export function flattenContainerFieldNames(fields: readonly CollectionField[]): string[] {
	return flattenContainerFields(fields).map((f) => f.name);
}

/** Field de datos con su path contenedor (`addr.location`). */
export interface FieldPath {
	/** Dot notation con los contenedores (group/array/blocks) como segmentos. */
	path: string;
	/** Field efectivo (leaf). */
	field: FlattenedField;
}

/**
 * Recorre un árbol de fields devolviendo **todas** las hojas con su path dotted,
 * descendiendo contenedores de datos (group/array/blocks) y tratando los layout
 * (row/collapsible/tabs) como transparentes. Tabs con `name` se tratan como un
 * `group` sintético (misma regla que `flattenContainerFields`). Incluye también
 * top-level (path = `field.name`).
 *
 * - `group` con `name` → path `padre.subfield`; group sin `name` no añade segmento.
 * - `array`  → path `padre.subfield` (la subfield de cada fila).
 * - `blocks` → desciende por los `fields` de cada bloque de `resolveBlocks`
 *   (resuelve blockReferences); el path es por nombre de campo, sin `blockType`.
 */
export function flattenFieldPaths(fields: readonly CollectionField[], prefix: string[] = []): FieldPath[] {
	const out: FieldPath[] = [];
	for (const field of fields) {
		if (field.type === 'row' || field.type === 'collapsible') {
			out.push(...flattenFieldPaths((field as { fields?: CollectionField[] }).fields ?? [], prefix));
		} else if (field.type === 'tabs') {
			for (const tab of (field as { tabs?: { name?: string; fields?: CollectionField[] }[] }).tabs ?? []) {
				if (tab.name !== undefined && tab.name !== '') {
					const tabField: CollectionField = { name: tab.name, type: 'group', fields: tab.fields ?? [] };
					out.push(...flattenFieldPaths([tabField], prefix));
				} else {
					out.push(...flattenFieldPaths(tab.fields ?? [], prefix));
				}
			}
		} else if (field.type === 'ui') {
			continue;
		} else if (field.type === 'group' && !(field as { name?: string }).name) {
			out.push(...flattenFieldPaths((field as { fields?: CollectionField[] }).fields ?? [], prefix));
		} else {
			const next = [...prefix, field.name!];
			out.push({ path: next.join('.'), field: field as FlattenedField });
			if (field.type === 'group' || field.type === 'array') {
				out.push(...flattenFieldPaths((field as { fields?: CollectionField[] }).fields ?? [], next));
			} else if (field.type === 'blocks') {
				const blocks = resolveBlocks(field);
				const blockFields = blocks.flatMap((b) => b.fields);
				out.push(...flattenFieldPaths(blockFields, next));
			}
		}
	}
	return out;
}

/**
 * Extrae **todas** las ocurrencias de un path dotted en un documento:
 * - group/top-level → un único valor (si existe);
 * - array/blocks → un valor por ítem (recorre el array de contenedor).
 * Devuelve solo valores no `undefined`.
 */
export function getAtPath(doc: unknown, path: string): unknown[] {
	let current: unknown[] = [doc];
	for (const part of path.split('.')) {
		const next: unknown[] = [];
		for (const item of current) {
			if (item === null || item === undefined) continue;
			if (Array.isArray(item)) {
				for (const el of item) {
					if (el !== null && typeof el === 'object' && !Array.isArray(el)) {
						const v = (el as Record<string, unknown>)[part];
						if (v !== undefined) next.push(v);
					}
				}
			} else if (typeof item === 'object') {
				const v = (item as Record<string, unknown>)[part];
				if (v !== undefined) next.push(v);
			}
		}
		current = next;
	}
	return current;
}

/**
 * Aplica `fn` a **todas** las ocurrencias de un path dotted en un doc (análogo a
 * `getAtPath` pero mutando sobre objetos/arrays). Recorre group/top-level (una
 * ocurrencia) y array/blocks (una por ítem). Devuelve el mismo doc mutado.
 */
export function mapAtPath(doc: Record<string, unknown>, path: string, fn: (value: unknown) => unknown): void {
	const segments = path.split('.');
	const apply = (target: unknown, index: number): void => {
		if (target === null || target === undefined) return;
		if (Array.isArray(target)) {
			for (const el of target) {
				if (el !== null && typeof el === 'object' && !Array.isArray(el)) apply(el, index);
			}
			return;
		}
		if (typeof target !== 'object') return;
		const record = target as Record<string, unknown>;
		if (index === segments.length - 1) {
			record[segments[index]] = fn(record[segments[index]]);
			return;
		}
		apply(record[segments[index]], index + 1);
	};
	apply(doc, 0);
}
