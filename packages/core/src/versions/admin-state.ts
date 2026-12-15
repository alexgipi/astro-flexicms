/** Workflow status changes are not content edits and must not trigger autosave. */
export function autosaveFingerprint(data: Record<string, unknown>): string {
	const { _status: _status, ...content } = data;
	return JSON.stringify(content);
}

/** An unchanged payload that already failed must wait for an edit or explicit save. */
export function shouldScheduleAutosave(args: {
	enabled: boolean;
	ready: boolean;
	saving: boolean;
	fingerprint: string;
	lastSavedFingerprint: string;
	lastFailedFingerprint: string;
}): boolean {
	return args.enabled && args.ready && !args.saving &&
		args.fingerprint !== args.lastSavedFingerprint &&
		args.fingerprint !== args.lastFailedFingerprint;
}

/** True si el status (string o mapa por locale) representa "published" para el default. */
export function isPublishedStatus(status: unknown): boolean {
	if (status === 'published') return true;
	if (status && typeof status === 'object' && !Array.isArray(status)) {
		const values = Object.values(status as Record<string, unknown>);
		return values.length > 0 && values.every((v) => v === 'published');
	}
	return false;
}
/** True si el status (string o mapa por locale) representa "draft" para el default. */
export function isDraftStatus(status: unknown): boolean {
	if (status === 'draft') return true;
	if (status && typeof status === 'object' && !Array.isArray(status)) {
		const values = Object.values(status as Record<string, unknown>);
		return values.length > 0 && values.every((v) => v === 'draft');
	}
	return false;
}

/** A repeat Publish on an unchanged published document is a no-op. */
export function isUnchangedPublished(
	status: unknown,
	data: Record<string, unknown>,
	lastSavedFingerprint: string,
): boolean {
	return isPublishedStatus(status) && lastSavedFingerprint !== '' &&
		autosaveFingerprint(data) === lastSavedFingerprint;
}

/** Derives the visible Admin badge from the active version, not stale SSR props. */
export function adminDocumentStatus(
	status: unknown,
	hasPublishedVersion: boolean,
	isCreate = false,
): 'Draft' | 'Changed' | 'Published' {
	if (isDraftStatus(status)) return hasPublishedVersion ? 'Changed' : 'Draft';
	if (isPublishedStatus(status)) return 'Published';
	return isCreate ? 'Draft' : 'Published';
}

export interface AdminVersionStatusRecord {
	id: string;
	autosave: boolean;
	autosaveBaseVersionId?: string | null;
	version: { _status?: unknown };
}

export interface AdminVersionComparisonRecord extends AdminVersionStatusRecord {
	createdAt?: string | Date;
	updatedAt?: string | Date;
}

export interface AdminVersionComparisonChoice {
	id: string;
	roles: string[];
}

function timestamp(value: string | Date | undefined): number {
	if (value === undefined) return 0;
	const parsed = value instanceof Date ? value.getTime() : new Date(value).getTime();
	return Number.isFinite(parsed) ? parsed : 0;
}

/** Stable newest-first ordering shared by comparison choices and their defaults. */
export function sortAdminVersions<T extends AdminVersionComparisonRecord>(versions: readonly T[]): T[] {
	return [...versions].sort((left, right) =>
		timestamp(right.updatedAt ?? right.createdAt) - timestamp(left.updatedAt ?? left.createdAt) ||
		timestamp(right.createdAt) - timestamp(left.createdAt) ||
		left.id.localeCompare(right.id),
	);
}

/** Default comparison: drafts use the latest published snapshot; other versions use their older neighbor. */
export function defaultVersionComparisonID(
	versions: readonly AdminVersionComparisonRecord[],
	selectedID: string,
): string | null {
	const ordered = sortAdminVersions(versions);
	const index = ordered.findIndex((version) => version.id === selectedID);
	const selected = ordered[index];
	const available = ordered.filter((version) => version.id !== selectedID);
	if (!selected) return available[0]?.id ?? null;

	if (isDraftStatus(selected.version._status)) {
		const latestPublished = available.find((version) =>
			!version.autosave && isPublishedStatus(version.version._status)
		);
		if (latestPublished) return latestPublished.id;
	}

	return ordered[index + 1]?.id ?? ordered[index - 1]?.id ?? available[0]?.id ?? null;
}

/** Curated comparison shortcuts; every remaining version stays available under “More versions”. */
export function buildVersionComparisonOptions(
	versions: readonly AdminVersionComparisonRecord[],
	selectedID: string,
	currentlyPublishedID: string | null,
	isPublished: (status: unknown) => boolean = isPublishedStatus,
): { quick: AdminVersionComparisonChoice[]; more: string[] } {
	const ordered = sortAdminVersions(versions);
	const selectedIndex = ordered.findIndex((version) => version.id === selectedID);
	const rolesByID = new Map<string, string[]>();
	const addRole = (id: string | undefined, role: string) => {
		if (!id || id === selectedID || !ordered.some((version) => version.id === id)) return;
		const roles = rolesByID.get(id) ?? [];
		if (!roles.includes(role)) roles.push(role);
		rolesByID.set(id, roles);
	};

	addRole(currentlyPublishedID ?? undefined, 'Currently Published');
	addRole(ordered[selectedIndex + 1]?.id, 'Previous Version');
	const previouslyPublished = ordered.find((version) =>
		version.id !== selectedID &&
		version.id !== currentlyPublishedID &&
		!version.autosave &&
		isPublished(version.version._status)
	);
	addRole(previouslyPublished?.id, 'Previously Published');

	const quick = [...rolesByID].map(([id, roles]) => ({ id, roles }));
	const quickIDs = new Set(quick.map((choice) => choice.id));
	const more = ordered
		.filter((version) => version.id !== selectedID && !quickIDs.has(version.id))
		.map((version) => version.id);
	return { quick, more };
}

/** Resolves which draft snapshot is active across the latest non-autosave head. */
export function currentDraftVersionID(
	latestNonAutosave: AdminVersionStatusRecord | null,
	latestAutosave: AdminVersionStatusRecord | null,
): string | null {
	const latestNonAutosaveID = latestNonAutosave?.id ?? null;
	const autosaveBaseID = latestAutosave?.autosaveBaseVersionId ?? null;
	const autosaveBelongsToHead = latestAutosave?.autosave === true &&
		autosaveBaseID === latestNonAutosaveID &&
		!isPublishedStatus(latestAutosave.version._status);

	if (autosaveBelongsToHead) return latestAutosave.id;
	if (latestNonAutosave && !isPublishedStatus(latestNonAutosave.version._status)) return latestNonAutosave.id;
	return null;
}

/** A version may have both a kind badge (Autosave) and a workflow badge. */
export function adminVersionStatusLabels(
	version: AdminVersionStatusRecord,
	currentDraftID: string | null,
	currentlyPublishedID: string | null,
	isPublished: (status: unknown) => boolean = isPublishedStatus,
): string[] {
	if (version.autosave) {
		return ['Autosave', version.id === currentDraftID ? 'Current Draft' : 'Draft'];
	}
	if (version.id === currentDraftID) return ['Current Draft'];
	if (isPublished(version.version._status)) {
		return [version.id === currentlyPublishedID ? 'Currently Published' : 'Previously Published'];
	}
	return ['Draft'];
}

/** Formatea el timestamp de una versión para el breadcrumb (paridad con VersionDiff). */
export function formatVersionTimestamp(value: unknown): string {
	if (value === undefined || value === null) return 'Fecha desconocida';
	const date = value instanceof Date ? value : new Date(String(value));
	return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}
