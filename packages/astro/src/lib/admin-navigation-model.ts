import { resolveCollectionLabels, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
import type { CollectionLabels, ConfiguredLabel } from '@flexicms/core/flexi/types';

export interface AdminNavigationCollection {
	slug: string;
	labels?: CollectionLabels;
	admin?: { group?: ConfiguredLabel | false };
}

export interface AdminNavigationGlobal {
	slug: string;
	label: string;
	admin?: { group?: ConfiguredLabel | false };
}

export interface AdminNavigationGroupEntry {
	kind: 'collection' | 'global';
	slug: string;
	label: string;
	href: string;
}

export interface AdminNavigationGroup {
	label: string;
	entries: AdminNavigationGroupEntry[];
	/** Stable IDs derived from raw group config, independent of the active locale. */
	preferenceIDs: string[];
	/** Localized names accepted by the previous label-keyed sidebar preferences. */
	legacyLabels: string[];
}

function groupPreferenceID(group: ConfiguredLabel): string {
	const identity = typeof group === 'string'
		? ['string', group]
		: ['localized', Object.entries(group).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)];
	return `admin-group:${JSON.stringify(identity)}`;
}

/** Build cross-resource groups keyed by their active localized label. */
export function buildGroupedAdminNavigation(
	collections: readonly AdminNavigationCollection[],
	globals: readonly AdminNavigationGlobal[],
	language: string,
	fallbackLanguage: string,
): AdminNavigationGroup[] {
	const groups = new Map<string, AdminNavigationGroup & { preferenceIDSet: Set<string>; legacyLabelSet: Set<string> }>();
	const add = (group: ConfiguredLabel | false | undefined, entry: AdminNavigationGroupEntry) => {
		if (group === undefined || group === false) return;
		const fallback = typeof group === 'string' ? group : Object.values(group)[0] ?? entry.slug;
		const label = resolveConfiguredLabel(group, language, fallbackLanguage, fallback);
		const section = groups.get(label) ?? {
			label,
			entries: [],
			preferenceIDs: [],
			legacyLabels: [],
			preferenceIDSet: new Set<string>(),
			legacyLabelSet: new Set<string>(),
		};
		section.entries.push(entry);
		section.preferenceIDSet.add(groupPreferenceID(group));
		for (const legacyLabel of typeof group === 'string' ? [group] : Object.values(group)) {
			section.legacyLabelSet.add(legacyLabel);
		}
		groups.set(label, section);
	};
	for (const collection of collections) {
		if (collection.admin?.group === undefined || collection.admin.group === false) continue;
		const labels = resolveCollectionLabels(collection.slug, collection.labels, language, fallbackLanguage);
		add(collection.admin.group, {
			kind: 'collection',
			slug: collection.slug,
			label: labels.plural,
			href: `/admin/c/${encodeURIComponent(collection.slug)}`,
		});
	}
	for (const global of globals) {
		add(global.admin?.group, {
			kind: 'global',
			slug: global.slug,
			label: global.label,
			href: `/admin/g/${encodeURIComponent(global.slug)}`,
		});
	}
	return [...groups.values()].map(({ preferenceIDSet, legacyLabelSet, ...section }) => ({
		...section,
		preferenceIDs: [...preferenceIDSet].sort(),
		legacyLabels: [...legacyLabelSet],
	}));
}
