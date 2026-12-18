/**
 * Menú de inserción dinámico (R5.10): se deriva del schema efectivo
 * (`editor.features`) y de los bloques declarados, sin listas de items en config.
 * El filtro no tiene input visible: el query es el texto `/…` del nodo.
 */
import { resolveFeatures, type FeatureId, type RichTextFeatures } from './config';
import { BUILTIN_CONTROLS } from './toolbar';

export type InsertMenuGroupId = 'lists' | 'basic' | 'blocks';

export interface InsertMenuItem {
	/** ID estable para a11y y tests: feature ID o `block:<slug>`. */
	id: string;
	/** Feature built-in que representa (ausente en items de bloque). */
	feature?: FeatureId;
	/** Slug del bloque (solo items del grupo Blocks). */
	blockSlug?: string;
	label: string;
	/** ID de control para resolver icono por defecto/override. */
	iconId: string;
	group: InsertMenuGroupId;
	/** Términos normalizados (id, labels, alias/slug). */
	terms: string[];
}

export interface InsertMenuGroup {
	id: InsertMenuGroupId;
	label: string;
	items: InsertMenuItem[];
}

export interface InsertMenuBlock {
	slug: string;
	label: string;
}

export interface BuildInsertMenuOptions {
	features?: RichTextFeatures;
	blocks?: InsertMenuBlock[];
	/** Overrides i18n de labels de item/grupo (por ID de control o clave de grupo). */
	labels?: Record<string, string>;
}

/** Normaliza query y términos: minúsculas, sin diacríticos ni separadores. */
export function normalizeInsertQuery(value: string): string {
	return value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[\s_-]+/g, '');
}

function isSubsequence(query: string, term: string): boolean {
	if (query === '') return true;
	let index = 0;
	for (const char of term) {
		if (char === query[index]) index += 1;
		if (index === query.length) return true;
	}
	return false;
}

function buildTerms(values: Array<string | undefined>): string[] {
	const terms = new Set<string>();
	for (const value of values) {
		if (!value) continue;
		const normalized = normalizeInsertQuery(value);
		if (normalized !== '') terms.add(normalized);
	}
	return [...terms];
}

const DEFAULT_GROUP_LABELS: Record<InsertMenuGroupId, string> = {
	lists: 'Listas',
	basic: 'Básico',
	blocks: 'Bloques',
};

function groupLabel(group: InsertMenuGroupId, labels?: Record<string, string>): string {
	const keys: Record<InsertMenuGroupId, string> = {
		lists: 'fields.insertGroupLists',
		basic: 'fields.insertGroupBasic',
		blocks: 'fields.insertGroupBlocks',
	};
	return labels?.[keys[group]] ?? labels?.[group] ?? DEFAULT_GROUP_LABELS[group];
}

function featureItem(feature: FeatureId, labels?: Record<string, string>): InsertMenuItem {
	const def = BUILTIN_CONTROLS[feature];
	const label = labels?.[feature] ?? def.label;
	return {
		id: feature,
		feature,
		label,
		iconId: feature,
		group: def.group ?? 'basic',
		terms: buildTerms([feature, label, def.canonicalLabel, ...(def.terms ?? [])]),
	};
}

/**
 * Construye los grupos Lists/Basic/Blocks en el orden del contrato, omitiendo
 * features deshabilitadas y grupos vacíos. `paragraph` no es item.
 */
export function buildInsertMenuGroups(options: BuildInsertMenuOptions = {}): InsertMenuGroup[] {
	const enabled = resolveFeatures(options.features);
	const { labels, blocks = [] } = options;
	const groups: InsertMenuGroup[] = [];

	const listFeatures: FeatureId[] = ['orderedList', 'bulletList'];
	const listItems = listFeatures.filter((f) => enabled.has(f)).map((f) => featureItem(f, labels));
	if (listItems.length > 0) {
		groups.push({ id: 'lists', label: groupLabel('lists', labels), items: listItems });
	}

	const basicFeatures: FeatureId[] = [
		'h1',
		'h2',
		'h3',
		'h4',
		'h5',
		'h6',
		'blockquote',
		'codeBlock',
		'horizontalRule',
	];
	const basicItems = basicFeatures.filter((f) => enabled.has(f)).map((f) => featureItem(f, labels));
	if (basicItems.length > 0) {
		groups.push({ id: 'basic', label: groupLabel('basic', labels), items: basicItems });
	}

	const blockItems: InsertMenuItem[] = blocks.map((block) => {
		const id = `block:${block.slug}`;
		return {
			id,
			blockSlug: block.slug,
			label: block.label,
			iconId: 'block',
			group: 'blocks',
			terms: buildTerms([block.slug, block.label, 'block', 'blocks']),
		};
	});
	if (blockItems.length > 0) {
		groups.push({ id: 'blocks', label: groupLabel('blocks', labels), items: blockItems });
	}

	return groups;
}

function matchRank(terms: string[], query: string): number {
	if (query === '') return 0;
	if (terms.some((term) => term === query)) return 0;
	if (terms.some((term) => term.startsWith(query))) return 1;
	if (terms.some((term) => isSubsequence(query, term))) return 2;
	return -1;
}

/**
 * Filtra los grupos con la query normalizada. Prioridad exacto > prefijo >
 * subsecuencia; empates conservan el orden de declaración; omite grupos vacíos.
 */
export function filterInsertMenuGroups(
	groups: readonly InsertMenuGroup[],
	rawQuery: string
): InsertMenuGroup[] {
	const query = normalizeInsertQuery(rawQuery);
	const rankedGroups = groups.map((group) => ({
		group,
		ranked: group.items
			.map((item, index) => ({ item, index, rank: matchRank(item.terms, query) }))
			.filter((entry) => entry.rank >= 0),
	}));
	// La subsecuencia es fallback de ?ltimo recurso: solo se usa si no hay
	// ning?n match exacto ni por prefijo en todo el men? (R5.10).
	const hasStrongMatch = rankedGroups.some(({ ranked }) =>
		ranked.some((entry) => entry.rank <= 1)
	);
	const result: InsertMenuGroup[] = [];
	for (const { group, ranked } of rankedGroups) {
		const kept = ranked.filter((entry) => !hasStrongMatch || entry.rank <= 1);
		if (kept.length === 0) continue;
		kept.sort((a, b) => a.rank - b.rank || a.index - b.index);
		result.push({ ...group, items: kept.map((entry) => entry.item) });
	}
	return result;
}

/** Lista plana en el orden visible, para navegación con teclado. */
export function flattenInsertItems(groups: readonly InsertMenuGroup[]): InsertMenuItem[] {
	return groups.flatMap((group) => group.items);
}

/** ¿Hay algún item para insertar con el schema/bloques actuales? */
export function hasInsertableItems(groups: readonly InsertMenuGroup[]): boolean {
	return groups.some((group) => group.items.length > 0);
}
