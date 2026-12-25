import {
	AiToolError,
	type FlexiToolExecutionContext,
} from '@flexicms/ai/server';
import type { OperationRequest } from '@flexicms/core/local-api/types';
import type { FlexiCms } from '@flexicms/core/local-api';
import { draftsEnabled } from '@flexicms/core/versions/status';
import type { Collection } from '@flexicms/core/flexi/types';
import { getCollection } from '@flexicms/core/flexi/config-helpers';

/**
 * Utilidades compartidas por las recipes ecommerce del asistente Admin
 * (spec `specs/ecommerce/ai-product-flows/`). Las recipes viven a nivel app en
 * `templates/basic` y reutilizan el helper batch de `agent-flows` R6.6.
 */

export function toolError(message: string): never {
	throw new AiToolError(message);
}

/** Traduce errores 4xx de la Local API a mensajes seguros para el modelo. */
export function rethrowToolError(error: unknown): never {
	if (error instanceof AiToolError) throw error;
	if (error && typeof error === 'object' && (error as { safe?: unknown }).safe === true) {
		throw error;
	}
	const candidate = error as {
		status?: unknown;
		errors?: unknown;
		message?: unknown;
	};
	const status = typeof candidate?.status === 'number' ? candidate.status : undefined;
	if (status === 400 && Array.isArray(candidate.errors)) {
		const messages = candidate.errors
			.slice(0, 3)
			.map((item) => {
				const entry = item as { field?: unknown; message?: unknown };
				return `${typeof entry.field === 'string' ? `${entry.field}: ` : ''}${String(entry.message ?? 'Invalid value')}`;
			})
			.join('; ');
		throw new AiToolError(messages || 'Validation error');
	}
	if (status !== undefined && status >= 400 && status < 500) {
		const message =
			typeof candidate.message === 'string' && candidate.message
				? candidate.message
				: 'Operation not allowed';
		throw new AiToolError(message.slice(0, 300));
	}
	throw error;
}

export function baseOperationArgs(
	ctx: FlexiToolExecutionContext,
	req: FlexiToolExecutionContext['req'] | OperationRequest = ctx.req,
) {
	const context = ctx.abortSignal ? { abortSignal: ctx.abortSignal } : undefined;
	return {
		overrideAccess: false as const,
		user: ctx.user,
		req: req as FlexiToolExecutionContext['req'],
		...(context ? { context } : {}),
	};
}

export function requireCollection(flexicms: FlexiCms, slug: string): Collection {
	const collection = getCollection(flexicms.config, slug);
	if (!collection) {
		throw new Error(`Missing collection '${slug}' in FlexiCMS config`);
	}
	return collection;
}

/** Lectura por defecto de la última versión cuando Drafts está habilitado. */
export function latestReadDraft(
	flexicms: FlexiCms,
	collection: Collection,
): { draft: true } | Record<string, never> {
	return draftsEnabled(collection, 'collection') ? { draft: true } : {};
}

export interface FindAllArgs {
	collection: string;
	where?: Record<string, unknown>;
	depth?: number;
	joins?: boolean;
	showHiddenFields?: boolean;
	draft?: boolean;
	limit?: number;
}

/** Recoge todas las páginas de una consulta de la Local API. */
export async function findAllDocuments(
	flexicms: FlexiCms,
	ctx: FlexiToolExecutionContext,
	args: FindAllArgs,
): Promise<Record<string, unknown>[]> {
	const pageSize = args.limit ?? 100;
	const docs: Record<string, unknown>[] = [];
	for (let page = 1; ; page += 1) {
		let result;
		try {
			result = await flexicms.find({
				collection: args.collection,
				...(args.where ? { where: args.where as never } : {}),
				page,
				limit: pageSize,
				depth: args.depth ?? 0,
				joins: args.joins === true ? undefined : (false as const),
				...(args.showHiddenFields ? { showHiddenFields: true } : {}),
				...(args.draft !== undefined ? { draft: args.draft } : {}),
				...baseOperationArgs(ctx),
			});
		} catch (error) {
			rethrowToolError(error);
		}
		const pageDocs = ((result as { docs?: unknown[] } | undefined)?.docs ?? []) as Record<
			string,
			unknown
		>[];
		docs.push(...pageDocs);
		if (pageDocs.length < pageSize) return docs;
	}
}

export function normalizeText(value: string): string {
	return value.normalize('NFKC').trim();
}

/** Clave de comparación de `value` dentro de un tipo (paridad V8 `valueKey`). */
export function optionValueKey(value: string): string {
	return normalizeText(value).toLocaleLowerCase('en-US');
}

export function jsonModelOutput(value: unknown) {
	return { type: 'json' as const, value: value as never };
}

export function idsOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value
		.map((entry) => {
			if (typeof entry === 'string' || typeof entry === 'number') return String(entry);
			if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
				const reference = entry as { id?: unknown; value?: unknown };
				const id = reference.id ?? reference.value;
				if (typeof id === 'string' || typeof id === 'number') return String(id);
			}
			return '';
		})
		.filter((id) => id !== '');
}

export function relationIdOf(value: unknown): string | null {
	if (typeof value === 'string' || typeof value === 'number') {
		const id = String(value).trim();
		return id || null;
	}
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const reference = value as { id?: unknown; value?: unknown };
		return relationIdOf(reference.id ?? reference.value);
	}
	return null;
}
