import { randomUUID } from 'node:crypto';
import type { DatabaseAdapter } from '@flexicms/db';
import type { Collection, FlexiCmsConfig, Global } from '../flexi/types';
import { isPublishedStatus } from './admin-state';

export type VersionsOwner = Collection | Global;

export function versionsTableName(
	db: DatabaseAdapter,
	owner: VersionsOwner,
	scope: 'collection' | 'global',
): string {
	return db.getVersionsTableName?.(owner.slug, scope) ??
		(scope === 'global' ? `_global_${owner.slug}_versions` : `_${owner.slug}_versions`);
}

const latestVersionSort = [
	{ field: 'updatedAt', direction: 'desc' },
	{ field: 'createdAt', direction: 'desc' },
	{ field: 'autosaveRevision', direction: 'desc' },
	{ field: 'id', direction: 'desc' },
] as const;

function readVersionSnapshot(versionRecord: Record<string, unknown> | null): Record<string, unknown> | null {
	const value = versionRecord?.version;
	if (typeof value === 'string') {
		try {
			const parsed: unknown = JSON.parse(value);
			return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
				? parsed as Record<string, unknown>
				: null;
		} catch {
			return null;
		}
	}
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: null;
}

export async function latestVersionSnapshot(
	db: DatabaseAdapter,
	owner: VersionsOwner,
	scope: 'collection' | 'global',
	parent?: string | number,
): Promise<Record<string, unknown> | null> {
	const table = versionsTableName(db, owner, scope);
	const parentWhere = scope === 'collection' ? { parent: { equals: String(parent) } } : {};
	const [latestNonAutosave] = await db.list(table, {
		where: {
			...parentWhere,
			// Legacy version rows may not have the autosave field at all.
			or: [{ autosave: { equals: false } }, { autosave: { exists: false } }],
		},
		sort: [...latestVersionSort],
		limit: 1,
	});
	const headID = latestNonAutosave?.id;
	const autosaveWhere = {
		...parentWhere,
		autosave: { equals: true },
		...(headID === undefined
			? { autosaveBaseVersionId: { exists: false } }
			: { autosaveBaseVersionId: { equals: String(headID) } }),
	};
	const [latestAutosave] = await db.list(table, {
		where: autosaveWhere,
		sort: [...latestVersionSort],
		limit: 1,
	});

	// With no non-autosave head, only legacy/initial autosaves with no base are
	// eligible. Otherwise the autosave must belong to the current head. This
	// prevents an autosave from before Publish from resurfacing afterward.
	const autosaveBase = latestAutosave?.autosaveBaseVersionId;
	const autosaveMatchesHead = latestAutosave && (
		headID === undefined
			? autosaveBase === null || autosaveBase === undefined
			: String(autosaveBase ?? '') === String(headID)
	);
	const autosaveSnapshot = autosaveMatchesHead ? readVersionSnapshot(latestAutosave) : null;
	const useAutosave = autosaveSnapshot !== null && !isPublishedStatus(autosaveSnapshot._status);
	const selected = useAutosave ? latestAutosave : latestNonAutosave;
	return readVersionSnapshot(selected ?? null);
}

export function snapshotFromVersionRecord(
	versionRecord: Record<string, unknown> | null,
	fallback: Record<string, unknown>,
): Record<string, unknown> {
	return readVersionSnapshot(versionRecord) ?? fallback;
}

function retentionLimit(owner: VersionsOwner, scope: 'collection' | 'global'): number | undefined {
	if (owner.versions === undefined) return undefined;
	if (owner.versions === true) return scope === 'collection' ? 100 : undefined;
	const options = owner.versions as { max?: number; maxPerDoc?: number };
	if (scope === 'collection') return options.maxPerDoc ?? 100;
	return options.max;
}

function userAttribution(config: FlexiCmsConfig, user: Record<string, unknown> | null | undefined) {
	if (!user || (typeof user.id !== 'string' && typeof user.id !== 'number')) return { type: 'system' as const };
	const userCollection = typeof user.collection === 'string'
		? user.collection
		: config.admin?.user ?? config.collections.find((collection) => Boolean(collection.auth))?.slug;
	return {
		type: 'user' as const,
		id: String(user.id),
		...(userCollection ? { collection: userCollection } : {}),
	};
}

/** Store a full snapshot, then prune only the owner/document's older versions. */
export async function saveVersionSnapshot(args: {
	db: DatabaseAdapter;
	config: FlexiCmsConfig;
	owner: VersionsOwner;
	scope: 'collection' | 'global';
	parent?: string | number;
	snapshot: Record<string, unknown>;
	user?: Record<string, unknown> | null;
	autosave?: boolean;
	autosaveRevision?: number;
}): Promise<Record<string, unknown> | null> {
	const { db, config, owner, scope } = args;
	if (owner.versions === undefined) return null;
	const table = versionsTableName(db, owner, scope);
	const parent = scope === 'collection' ? String(args.parent) : undefined;
	const autosave = args.autosave === true;
	const snapshot = JSON.parse(JSON.stringify(args.snapshot)) as Record<string, unknown>;
	const createdBy = userAttribution(config, args.user);

	let version: Record<string, unknown> | null = null;
	if (autosave) {
		const parentFilter = parent !== undefined ? { parent: { equals: parent } } : {};
		const [latestNonAutosave, latestAutosave] = await Promise.all([
			db.list(table, {
				where: { ...parentFilter, autosave: { equals: false } },
				sort: [
					{ field: 'updatedAt', direction: 'desc' },
					{ field: 'createdAt', direction: 'desc' },
				],
				limit: 1,
			}),
			db.list(table, {
				where: { ...parentFilter, autosave: { equals: true } },
				sort: [
					{ field: 'updatedAt', direction: 'desc' },
					{ field: 'createdAt', direction: 'desc' },
				],
				limit: 1,
			}),
		]);
		const baseVersionID = latestNonAutosave[0]?.id === undefined
			? null
			: String(latestNonAutosave[0].id);
		const existing = latestAutosave[0];
		const existingBaseVersionID = existing?.autosaveBaseVersionId;
		const sameDraftCycle = existing && (baseVersionID === null
			? existingBaseVersionID === null || existingBaseVersionID === undefined
			: String(existingBaseVersionID ?? '') === baseVersionID);

		if (existing && sameDraftCycle) {
			const rawRevision = existing.autosaveRevision;
			const storedRevision = typeof rawRevision === 'number' ? rawRevision : typeof rawRevision === 'string' ? Number(rawRevision) : undefined;
			if (storedRevision !== undefined && Number.isFinite(storedRevision) &&
				(args.autosaveRevision === undefined || storedRevision > args.autosaveRevision)) {
				return existing;
			}
			version = await db.update(table, String(existing.id), {
				version: snapshot,
				createdBy,
				autosave: true,
				autosaveBaseVersionId: baseVersionID,
				...(args.autosaveRevision !== undefined ? { autosaveRevision: args.autosaveRevision } : {}),
			});
		}
		if (!version) {
			version = await db.create(table, {
				id: randomUUID(),
				...(parent !== undefined ? { parent } : {}),
				version: snapshot,
				autosave: true,
				autosaveBaseVersionId: baseVersionID,
				createdBy,
				...(args.autosaveRevision !== undefined ? { autosaveRevision: args.autosaveRevision } : {}),
			});
		}
	}
	if (!version) {
		version = await db.create(table, {
			id: randomUUID(),
			...(parent !== undefined ? { parent } : {}),
			version: snapshot,
			autosave,
			createdBy,
			...(autosave && args.autosaveRevision !== undefined ? { autosaveRevision: args.autosaveRevision } : {}),
		});
	}

	const max = retentionLimit(owner, scope);
	if (max !== undefined && max > 0) {
		const where = parent !== undefined ? { parent: { equals: parent } } : undefined;
		const history = await db.list(table, {
			...(where ? { where } : {}),
			sort: [{ field: 'updatedAt', direction: 'desc' }],
		});
		for (const oldVersion of history.slice(max)) {
			if (oldVersion.id !== undefined) await db.delete(table, String(oldVersion.id));
		}
	}
	return version;
}
