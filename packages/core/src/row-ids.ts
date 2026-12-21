import { randomUUID } from 'node:crypto';
import type { CollectionField, FlexiCmsConfig } from './flexi/types';
import { resolveBlocks } from './flexi/blocks';
import { flattenContainerFields } from './layout';
import { isLocaleValueMap } from './localization/fields';
import { localeCodes } from './localization/resolve';

type RowField = CollectionField & {
	name?: string;
	fields?: CollectionField[];
	blocks?: unknown;
	blockReferences?: string[];
	localized?: boolean;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function isValidRowId(value: unknown): value is string {
	return typeof value === 'string' && value.trim() !== '';
}

/**
 * Asigna un `id` persistido a una fila si falta, no es un string válido o
 * colisiona con otro `id` ya visto en el mismo contenedor.
 */
function ensureRowObjectId(row: Record<string, unknown>, seen: Set<string>): void {
	const current = row.id;
	if (isValidRowId(current) && !seen.has(current)) {
		seen.add(current);
		return;
	}
	let next = randomUUID();
	while (seen.has(next)) next = randomUUID();
	row.id = next;
	seen.add(next);
}

function walkRichTextBlocks(
	node: unknown,
	visit: (attrs: Record<string, unknown>) => void,
): void {
	if (Array.isArray(node)) {
		for (const item of node) walkRichTextBlocks(item, visit);
		return;
	}
	if (!isRecord(node)) return;
	if (node.type === 'flexiBlock' && isRecord(node.attrs)) {
		visit(node.attrs);
	}
	if (Array.isArray(node.content)) {
		for (const child of node.content) walkRichTextBlocks(child, visit);
	}
}

function walkFields(
	fields: readonly CollectionField[],
	container: Record<string, unknown>,
	config: FlexiCmsConfig | undefined,
	codes: ReadonlySet<string> | undefined,
): void {
	for (const field of flattenContainerFields(fields)) {
		if (!Object.hasOwn(container, field.name)) continue;
		const raw = container[field.name];
		if (raw === null || raw === undefined) continue;
		const localized = (field as RowField).localized === true;
		if (localized && codes && isLocaleValueMap(raw, codes)) {
			for (const entry of Object.values(raw)) {
				ensureFieldValue(field as RowField, entry, config, codes);
			}
			continue;
		}
		ensureFieldValue(field as RowField, raw, config, codes);
	}
}

function ensureFieldValue(
	field: RowField,
	value: unknown,
	config: FlexiCmsConfig | undefined,
	codes: ReadonlySet<string> | undefined,
): void {
	if (field.type === 'array') {
		if (!Array.isArray(value)) return;
		const rowFields = field.fields ?? [];
		const seen = new Set<string>();
		for (const row of value) {
			if (!isRecord(row)) continue;
			ensureRowObjectId(row, seen);
			walkFields(rowFields, row, config, codes);
		}
		return;
	}
	if (field.type === 'blocks') {
		if (!Array.isArray(value)) return;
		const blocks = resolveBlocks(field as CollectionField, config);
		const seen = new Set<string>();
		for (const row of value) {
			if (!isRecord(row)) continue;
			ensureRowObjectId(row, seen);
			const block = blocks.find((candidate) => candidate.slug === String(row.blockType ?? ''));
			if (block) walkFields(block.fields ?? [], row, config, codes);
		}
		return;
	}
	if (field.type === 'richText') {
		const blocks = resolveBlocks(field as CollectionField, config);
		const seen = new Set<string>();
		walkRichTextBlocks(value, (attrs) => {
			ensureRowObjectId(attrs, seen);
			const block = blocks.find((candidate) => candidate.slug === String(attrs.blockType ?? ''));
			if (block) walkFields(block.fields ?? [], attrs, config, codes);
		});
		return;
	}
	if (field.type === 'group') {
		if (!isRecord(value) || !field.name) return;
		walkFields(field.fields ?? [], value, config, codes);
	}
}

/**
 * Garantiza que cada fila de `array`/`blocks` y cada bloque embebido
 * (`flexiBlock`) de `richText` tenga un `id` string persistido y único dentro de
 * su contenedor. Preserva los `id` válidos ya presentes (incluidos los enviados
 * por el Admin), genera UUIDs para los ausentes/inválidos/duplicados y recorre
 * contenedores anidados y mapas `localized`. Muta `data`.
 */
export function ensureRowIds(
	fields: readonly CollectionField[],
	data: Record<string, unknown>,
	config?: FlexiCmsConfig,
): void {
	const codes = config ? localeCodes(config) : undefined;
	walkFields(fields, data, config, codes);
}

function stripFieldValue(
	field: RowField,
	value: unknown,
	config: FlexiCmsConfig | undefined,
	codes: ReadonlySet<string> | undefined,
): void {
	if (field.type === 'array') {
		if (!Array.isArray(value)) return;
		for (const row of value) {
			if (!isRecord(row)) continue;
			delete row.id;
			walkStripFields(field.fields ?? [], row, config, codes);
		}
		return;
	}
	if (field.type === 'blocks') {
		if (!Array.isArray(value)) return;
		const blocks = resolveBlocks(field as CollectionField, config);
		for (const row of value) {
			if (!isRecord(row)) continue;
			delete row.id;
			const block = blocks.find((candidate) => candidate.slug === String(row.blockType ?? ''));
			if (block) walkStripFields(block.fields ?? [], row, config, codes);
		}
		return;
	}
	if (field.type === 'richText') {
		const blocks = resolveBlocks(field as CollectionField, config);
		walkRichTextBlocks(value, (attrs) => {
			delete attrs.id;
			const block = blocks.find((candidate) => candidate.slug === String(attrs.blockType ?? ''));
			if (block) walkStripFields(block.fields ?? [], attrs, config, codes);
		});
		return;
	}
	if (field.type === 'group') {
		if (!isRecord(value) || !field.name) return;
		walkStripFields(field.fields ?? [], value, config, codes);
	}
}

function walkStripFields(
	fields: readonly CollectionField[],
	container: Record<string, unknown>,
	config: FlexiCmsConfig | undefined,
	codes: ReadonlySet<string> | undefined,
): void {
	for (const field of flattenContainerFields(fields)) {
		if (!Object.hasOwn(container, field.name)) continue;
		const raw = container[field.name];
		if (raw === null || raw === undefined) continue;
		const localized = (field as RowField).localized === true;
		if (localized && codes && isLocaleValueMap(raw, codes)) {
			for (const entry of Object.values(raw)) {
				stripFieldValue(field as RowField, entry, config, codes);
			}
			continue;
		}
		stripFieldValue(field as RowField, raw, config, codes);
	}
}

/**
 * Elimina los `id` de filas/bloques embebidos de `data` (recursivamente). Se usa
 * al duplicar un documento para que el clon reciba IDs nuevos al recrearse.
 */
export function stripRowIds(
	fields: readonly CollectionField[],
	data: Record<string, unknown>,
	config?: FlexiCmsConfig,
): void {
	const codes = config ? localeCodes(config) : undefined;
	walkStripFields(fields, data, config, codes);
}
