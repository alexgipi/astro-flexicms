import { collectRichTextBlocks, type RichTextDoc } from '@flexicms/richtext/server';
import type { ConfiguredLabel } from '../flexi/types';
import { formatFieldLabel, resolveConfiguredLabel, resolveFieldLabel } from '../flexi/labels';
import { collapsibleContentData } from './field-form';
import type { FormBlocksMeta, FormFieldMeta, FormTabsMeta } from './form-meta';

type ErrorMap = Record<string, string | undefined>;

export interface FieldErrorEntry {
	/** Data path del error (`gallery.0.url`, `seo.seo_title`, …). */
	path: string;
	/** Cadena de labels visibles hasta el campo (`['Galería 1', 'URL']`). */
	chain: string[];
}

export interface DescribeFieldErrorsOptions {
	language?: string;
	fallbackLanguage?: string;
	/** Draft actual (opcional; permite resolver el tipo de bloque por fila). */
	data?: Record<string, unknown> | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function joinPath(base: string, name: string): string {
	if (!name) return base;
	return base ? `${base}.${name}` : name;
}

function labelText(
	label: ConfiguredLabel | undefined,
	fallbackName: string,
	language: string,
	fallbackLanguage: string,
): string {
	return resolveConfiguredLabel(
		label,
		language,
		fallbackLanguage,
		formatFieldLabel(fallbackName),
	);
}

function eachError(errors: ErrorMap, callback: (path: string, message: string) => void): void {
	for (const [path, message] of Object.entries(errors)) {
		if (typeof message === 'string' && message !== '') callback(path, message);
	}
}

/**
 * Número de errores cuyo path cuelga de `prefix` (incluye el propio `prefix`).
 * Un path pertenece al prefijo si es igual o empieza por `prefix.`.
 */
export function countErrorsUnderPrefix(errors: ErrorMap, prefix: string): number {
	if (!prefix) return 0;
	const dot = `${prefix}.`;
	let count = 0;
	for (const [path, message] of Object.entries(errors)) {
		if (!message) continue;
		if (path === prefix || path.startsWith(dot)) count += 1;
	}
	return count;
}

function collectErrorPathsInFields(
	fields: readonly FormFieldMeta[],
	basePath: string,
	errors: ErrorMap,
	out: Set<string>,
): void {
	for (const field of fields) {
		if (
			field.type === 'row' ||
			field.type === 'collapsible' ||
			(field.type === 'group' && !field.name)
		) {
			collectErrorPathsInFields(field.fields ?? [], basePath, errors, out);
			continue;
		}
		if (field.type === 'tabs') {
			for (const tab of field.tabs ?? []) {
				const tabBase = tab.name ? joinPath(basePath, tab.name) : basePath;
				collectErrorPathsInFields(tab.fields ?? [], tabBase, errors, out);
			}
			continue;
		}
		const path = joinPath(basePath, field.name);
		if (
			field.type === 'group' ||
			field.type === 'array' ||
			field.type === 'blocks' ||
			field.type === 'richText'
		) {
			const dot = `${path}.`;
			eachError(errors, (errorPath) => {
				if (errorPath === path || errorPath.startsWith(dot)) out.add(errorPath);
			});
			continue;
		}
		if (errors[path]) out.add(path);
	}
}

/** Cuenta los errores de todos los campos (hojas y contenedores) bajo `fields`. */
export function countErrorsInFields(
	fields: readonly FormFieldMeta[],
	basePath: string,
	errors: ErrorMap,
): number {
	const keys = new Set<string>();
	collectErrorPathsInFields(fields, basePath, errors, keys);
	return keys.size;
}

/**
 * Errores que pertenecen a una tab: los campos con `name` viven bajo
 * `basePath.tab.name`; las tabs sin `name` comparten el `basePath` padre.
 */
export function countTabErrors(tab: FormTabsMeta, basePath: string, errors: ErrorMap): number {
	const tabBase = tab.name ? joinPath(basePath, tab.name) : basePath;
	return countErrorsInFields(tab.fields ?? [], tabBase, errors);
}

/**
 * Errores de un `group`: con `name` se agrupan bajo su path (incluye su propia
 * validación); presentacional (sin `name`) cuenta los de sus hijos en `basePath`.
 */
export function countGroupErrors(
	field: FormFieldMeta,
	path: string,
	basePath: string,
	errors: ErrorMap,
): number {
	if (field.name) return countErrorsUnderPrefix(errors, path);
	return countErrorsInFields(field.fields ?? [], basePath, errors);
}

/** Errores de una fila de `array`/`blocks` (`path.0`, `path.0.url`, …). */
export function countRowErrors(errors: ErrorMap, path: string, index: number): number {
	return countErrorsUnderPrefix(errors, joinPath(path, String(index)));
}

function collectRowIndices(errors: ErrorMap, path: string): number[] {
	const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const matcher = new RegExp(`^${escaped}\\.(\\d+)(?:\\.|$)`);
	const indices = new Set<number>();
	eachError(errors, (errorPath) => {
		const match = errorPath.match(matcher);
		if (match) indices.add(Number(match[1]));
	});
	return [...indices].sort((a, b) => a - b);
}

/**
 * Lista ordenada de errores con la cadena de labels visible para el toast:
 * tabs, groups (también presentacionales), filas de array/blocks (`Label 1`) y
 * campos anidados recursivamente. Incluye cualquier error no resuelto al final.
 */
export function describeFieldErrors(
	fields: readonly FormFieldMeta[],
	errors: ErrorMap,
	options: DescribeFieldErrorsOptions = {},
): FieldErrorEntry[] {
	const language = options.language ?? 'en';
	const fallbackLanguage = options.fallbackLanguage ?? 'en';
	const rootHolder = isRecord(options.data) ? options.data : {};
	const entries: FieldErrorEntry[] = [];
	const seen = new Set<string>();

	const push = (path: string, chain: string[]) => {
		if (!errors[path] || seen.has(path)) return;
		seen.add(path);
		entries.push({ path, chain });
	};

	const walk = (
		list: readonly FormFieldMeta[],
		basePath: string,
		chain: string[],
		holder: Record<string, unknown>,
	): void => {
		for (const field of list) {
			if (field.type === 'row') {
				walk(field.fields ?? [], basePath, chain, holder);
				continue;
			}
			if (field.type === 'collapsible') {
				const label = resolveFieldLabel({
					label: field.label,
					labelFunction: field.labelFunction,
					data: collapsibleContentData(field.fields, holder),
					path: basePath,
					language,
					fallbackLanguage,
					fallback: formatFieldLabel(field.name),
				});
				walk(field.fields ?? [], basePath, label ? [...chain, label] : chain, holder);
				continue;
			}
			if (field.type === 'tabs') {
				for (const tab of field.tabs ?? []) {
					const tabBase = tab.name ? joinPath(basePath, tab.name) : basePath;
					const label = labelText(tab.label, tab.name ?? '', language, fallbackLanguage);
					const nextChain = label ? [...chain, label] : chain;
					if (tab.name && errors[tabBase]) push(tabBase, nextChain);
					const tabHolder =
						tab.name && isRecord(holder[tab.name])
							? (holder[tab.name] as Record<string, unknown>)
							: holder;
					walk(tab.fields ?? [], tabBase, nextChain, tabHolder);
				}
				continue;
			}
			if (field.type === 'group' && !field.name) {
				const label = labelText(field.label, field.name, language, fallbackLanguage);
				walk(
					field.fields ?? [],
					basePath,
					label ? [...chain, label] : chain,
					holder,
				);
				continue;
			}

			const fieldPath = joinPath(basePath, field.name);
			const label = labelText(field.label, field.name, language, fallbackLanguage);
			const nextChain = label ? [...chain, label] : chain;

			if (field.type === 'group') {
				push(fieldPath, nextChain);
				const groupHolder = isRecord(holder[field.name])
					? (holder[field.name] as Record<string, unknown>)
					: holder;
				walk(field.fields ?? [], fieldPath, nextChain, groupHolder);
				continue;
			}

			if (field.type === 'array') {
				push(fieldPath, nextChain);
				const arrayLabel = label || formatFieldLabel(field.name) || field.name;
				const rawRows = holder[field.name];
				for (const index of collectRowIndices(errors, fieldPath)) {
					const rowPath = joinPath(fieldPath, String(index));
					const rowChain = [...chain, `${arrayLabel} ${String(index + 1).padStart(2, '0')}`];
					push(rowPath, rowChain);
					const rowValue = Array.isArray(rawRows) ? rawRows[index] : undefined;
					walk(
						field.fields ?? [],
						rowPath,
						rowChain,
						isRecord(rowValue) ? rowValue : {},
					);
				}
				continue;
			}

			if (field.type === 'blocks') {
				push(fieldPath, nextChain);
				const blockFieldLabel = label || formatFieldLabel(field.name) || field.name;
				const rawRows = holder[field.name];
				for (const index of collectRowIndices(errors, fieldPath)) {
					const rowPath = joinPath(fieldPath, String(index));
					const rowChain = [...chain, `${blockFieldLabel} ${String(index + 1).padStart(2, '0')}`];
					push(rowPath, rowChain);
					const rowValue = Array.isArray(rawRows) ? rawRows[index] : undefined;
					const rowHolder = isRecord(rowValue) ? rowValue : {};
					const blockType =
						typeof rowHolder.blockType === 'string' ? rowHolder.blockType : '';
					const blocks: readonly FormBlocksMeta[] = field.blocks ?? [];
					const matched = blocks.filter((block) => block.slug === blockType);
					const candidates = matched.length > 0 ? matched : blocks;
					for (const block of candidates) {
						walk(block.fields ?? [], rowPath, rowChain, rowHolder);
					}
				}
				continue;
			}

			if (field.type === 'richText') {
				push(fieldPath, nextChain);
				const blockFieldLabel = label || formatFieldLabel(field.name) || field.name;
				const prefix = `${fieldPath}.block.`;
				const nodeKeys = new Set<string>();
				eachError(errors, (errorPath) => {
					if (!errorPath.startsWith(prefix)) return;
					const match = errorPath.slice(prefix.length).match(/^(\d+(?:\.\d+)*)(?:\.|$)/);
					if (match) nodeKeys.add(match[1]);
				});
				const rawDoc = holder[field.name];
				const found = isRecord(rawDoc) ? collectRichTextBlocks(rawDoc as unknown as RichTextDoc) : [];
				const parseNodePath = (key: string) => key.split('.').map((part) => Number(part));
				const compareNodePaths = (a: string, b: string) => {
					const pa = parseNodePath(a);
					const pb = parseNodePath(b);
					for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
						const diff = (pa[i] ?? -1) - (pb[i] ?? -1);
						if (diff !== 0) return diff;
					}
					return 0;
				};
				for (const nodeKey of [...nodeKeys].sort(compareNodePaths)) {
					const blockPath = joinPath(fieldPath, `block.${nodeKey}`);
					// El número visible es el del nodo en el documento (1-based),
					// contando todos los nodos; un bloque anidado conserva su camino
					// de índices (`3.1`).
					const nodeLabel = parseNodePath(nodeKey)
						.map((part, depth) => (depth === 0 ? String(part + 1).padStart(2, '0') : String(part + 1)))
						.join('.');
					const fieldNodeChain = [...chain, `${blockFieldLabel} ${nodeLabel}`];
					push(blockPath, fieldNodeChain);
					const foundBlock = found.find((entry) => entry.nodePath.join('.') === nodeKey);
					const blockHolder = foundBlock?.attrs ?? {};
					const blockType =
						typeof blockHolder.blockType === 'string' ? blockHolder.blockType : '';
					const blocks: readonly FormBlocksMeta[] = field.blocks ?? [];
					const matched = blocks.filter((block) => block.slug === blockType);
					const candidates = matched.length > 0 ? matched : blocks;
					// Mismo patrón que el campo `blocks` (`Secciones 1 → Contenido`):
					// el label del campo + número de nodo identifica el bloque, sin
					// añadir el label del tipo de bloque como nivel extra.
					for (const block of candidates) {
						walk(block.fields ?? [], blockPath, fieldNodeChain, blockHolder);
					}
				}
				continue;
			}

			push(fieldPath, nextChain);
		}
	};

	walk(fields, '', [], rootHolder);

	eachError(errors, (path) => {
		if (!seen.has(path)) {
			seen.add(path);
			entries.push({ path, chain: [path] });
		}
	});

	return entries;
}
