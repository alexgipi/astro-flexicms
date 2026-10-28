import type { Collection, CollectionField } from '../flexi/types';
import { findFieldByPath } from '../flexi/config-helpers';
import { flattenContainerFields } from '../layout';

export interface JoinCreatePrefillArgs {
	parentCollection: Collection;
	targetCollection: Collection;
	joinPath: string;
	parentDoc: Record<string, unknown>;
}

function referenceForParent(parentCollection: Collection, parentDoc: Record<string, unknown>): Record<string, unknown> | null {
	if (parentDoc.id === null || parentDoc.id === undefined || parentDoc.id === '') return null;
	const reference: Record<string, unknown> = { id: String(parentDoc.id) };
	const useAsTitle = parentCollection.admin?.useAsTitle;
	const title = useAsTitle ? parentDoc[useAsTitle] : undefined;
	if (typeof title === 'string' || typeof title === 'number') reference[useAsTitle as string] = title;
	return reference;
}

function prefillAtPath(
	fields: readonly CollectionField[],
	path: string[],
	value: unknown,
): Record<string, unknown> | null {
	const [head, ...rest] = path;
	if (!head) return null;
	const field = flattenContainerFields(fields).find((item) => item.name === head);
	if (!field) return null;
	if (rest.length === 0) {
		if (field.type !== 'relationship' && field.type !== 'upload') return null;
		return { [head]: value };
	}
	if (field.type !== 'group') return null;
	const nested = prefillAtPath(field.fields ?? [], rest, value);
	return nested ? { [head]: nested } : null;
}

/**
 * Builds the initial child-form value for a create action launched from a Join.
 * The caller must first load the parent through the Local API with read access.
 */
export function buildJoinCreatePrefill(args: JoinCreatePrefillArgs): Record<string, unknown> | null {
	const { parentCollection, targetCollection, joinPath, parentDoc } = args;
	const parentReference = referenceForParent(parentCollection, parentDoc);
	if (!parentReference || !joinPath.trim()) return null;

	const join = findFieldByPath(parentCollection.fields, joinPath.split('.'));
	if (!join || join.type !== 'join' || join.collection !== targetCollection.slug || join.admin?.allowCreate === false) {
		return null;
	}
	if (!join.on || !join.on.trim()) return null;

	const relationshipPath = join.on.split('.');
	const relationship = findFieldByPath(targetCollection.fields, relationshipPath);
	if (!relationship || (relationship.type !== 'relationship' && relationship.type !== 'upload')) return null;
	const relationTargets = Array.isArray(relationship.relationTo)
		? relationship.relationTo
		: [relationship.relationTo];
	if (!relationTargets.includes(parentCollection.slug)) return null;

	const relationValue = Array.isArray(relationship.relationTo)
		? { relationTo: parentCollection.slug, value: parentReference }
		: parentReference;
	const value = relationship.hasMany === true ? [relationValue] : relationValue;
	return prefillAtPath(targetCollection.fields, relationshipPath, value);
}
