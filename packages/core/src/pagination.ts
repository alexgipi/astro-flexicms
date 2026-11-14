import type { CollectionAdminPagination } from './flexi/types';

export const DEFAULT_LIMIT = 10;

/** Opciones de filas por página disponibles en el listado del Admin. */
export const PER_PAGE_OPTIONS = [5, 10, 25, 50, 100] as const;

export interface ResolvedAdminListPagination {
	defaultLimit: number;
	limits: readonly number[];
}

/** Resolves only the collection Admin list defaults; public APIs keep their own pagination contract. */
export function resolveAdminListPagination(
	pagination?: CollectionAdminPagination,
): ResolvedAdminListPagination {
	const configuredLimits = pagination?.limits;
	const limits: readonly number[] = Array.isArray(configuredLimits) && configuredLimits.length > 0
		? configuredLimits
		: PER_PAGE_OPTIONS;
	const configuredDefault = pagination?.defaultLimit;
	const validConfiguredDefault = Number.isSafeInteger(configuredDefault) && (configuredDefault as number) > 0;
	const defaultLimit = configuredLimits === undefined
		? validConfiguredDefault ? configuredDefault as number : DEFAULT_LIMIT
		: validConfiguredDefault && limits.includes(configuredDefault as number)
			? configuredDefault as number
			: limits.includes(DEFAULT_LIMIT) ? DEFAULT_LIMIT : limits[0];

	return { defaultLimit, limits };
}

/** Normalizes a collection Admin list query limit without affecting API pagination. */
export function resolveAdminListLimit(
	limit: number,
	pagination: ResolvedAdminListPagination,
): number {
	return pagination.limits.includes(limit) ? limit : pagination.defaultLimit;
}

export interface PaginationMeta {
	totalDocs: number;
	limit: number;
	totalPages: number;
	page: number;
	pagingCounter: number;
	hasPrevPage: boolean;
	hasNextPage: boolean;
	prevPage: number | null;
	nextPage: number | null;
}

export function paginationMeta(totalDocs: number, page: number, limit: number): PaginationMeta {
	const totalPages = totalDocs === 0 ? 0 : Math.ceil(totalDocs / limit);
	const hasPrevPage = page > 1 && totalDocs > 0;
	const hasNextPage = totalPages > 0 && page < totalPages;
	return {
		totalDocs,
		limit,
		totalPages,
		page,
		pagingCounter: (page - 1) * limit + 1,
		hasPrevPage,
		hasNextPage,
		prevPage: hasPrevPage ? page - 1 : null,
		nextPage: hasNextPage ? page + 1 : null,
	};
}
