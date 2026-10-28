import type {
	Collection,
	Global,
	VersionsAutosaveOptions,
	VersionsDraftsOptions,
} from '../flexi/types';

export interface NormalizedVersionsConfig {
	enabled: boolean;
	retentionLimit: number | undefined;
	drafts: {
		enabled: boolean;
		validate: boolean;
		localizeStatus: boolean;
		schedulePublish: boolean | Record<string, unknown>;
		autosave: {
			enabled: boolean;
			interval: number;
			showSaveDraftButton: boolean;
		};
	};
}

const normalizeAutosave = (value: boolean | VersionsAutosaveOptions | undefined) => {
	const options = typeof value === 'object' && value !== null ? value : {};
	return {
		enabled: value === true || typeof value === 'object',
		interval: options.interval ?? 800,
		showSaveDraftButton: options.showSaveDraftButton ?? false,
	};
};

const normalizeDrafts = (value: boolean | VersionsDraftsOptions | undefined) => {
	const options = typeof value === 'object' && value !== null ? value : {};
	return {
		enabled: value === true || typeof value === 'object',
		validate: options.validate ?? false,
		localizeStatus: options.localizeStatus ?? false,
		schedulePublish: options.schedulePublish ?? false,
		autosave: normalizeAutosave(options.autosave),
	};
};

/** Applies contract defaults without inventing a retention limit for globals. */
export function normalizeVersionsConfig(
	owner: Collection | Global,
	scope: 'collection' | 'global',
): NormalizedVersionsConfig {
	const versions = owner.versions;
	if (versions === undefined) {
		return {
			enabled: false,
			retentionLimit: undefined,
			drafts: normalizeDrafts(undefined),
		};
	}
	if (versions === true) {
		return {
			enabled: true,
			retentionLimit: scope === 'collection' ? 100 : undefined,
			drafts: normalizeDrafts(undefined),
		};
	}
	const options = versions as Record<string, unknown> & {
		drafts?: boolean | VersionsDraftsOptions;
		max?: number;
		maxPerDoc?: number;
	};
	return {
		enabled: true,
		retentionLimit: scope === 'collection' ? options.maxPerDoc ?? 100 : options.max,
		drafts: normalizeDrafts(options.drafts),
	};
}
