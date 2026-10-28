export const DEFAULT_LIMIT = 10;

/** Opciones de filas por página disponibles en el listado del Admin. */
export const PER_PAGE_OPTIONS = [5, 10, 25, 50, 100] as const;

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