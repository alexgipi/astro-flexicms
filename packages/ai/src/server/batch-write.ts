import type { FlexiCms } from '@flexicms/core/local-api';
import {
	operationTransactionID,
	setOperationTransactionID,
	type OperationRequest,
} from '@flexicms/core/local-api/types';
import { redactToolErrorText } from './tool';

/**
 * Helper compartido de ejecución batch (agent-flows R6.6): recorre items y los
 * ejecuta dentro de una ventana transaccional compartida por `req.transactionID`
 * (specs/database/transactions). Si el adapter no soporta transacciones por ID
 * (`beginTransaction` ausente o `null`), degrada a stop-on-first-error devolviendo
 * `{ ok: false, results, failed, degraded: true }`; en modo transaccional un fallo
 * hace rollback completo y relanza el error (all-or-nothing).
 */
export interface BatchWriteFailure {
	index: number;
	error: string;
}

export interface BatchWriteOutcome<TResult> {
	ok: boolean;
	results: TResult[];
	failed?: BatchWriteFailure;
	degraded?: true;
}

export interface RunBatchWriteArgs<TItem, TResult> {
	flexicms: FlexiCms;
	req?: OperationRequest;
	items: readonly TItem[];
	run: (item: TItem, index: number, req: OperationRequest) => Promise<TResult>;
}

/** Mensaje seguro/compacto de un error de operación para reportar al modelo. */
export function safeBatchError(error: unknown): string {
	if (error && typeof error === 'object') {
		const record = error as {
			safe?: unknown;
			status?: unknown;
			message?: unknown;
			errors?: unknown;
		};
		if (record.status === 400 && Array.isArray(record.errors)) {
			const messages = record.errors
				.slice(0, 3)
				.map((item) => {
					const entry = item as { field?: unknown; message?: unknown };
					return `${typeof entry.field === 'string' ? `${entry.field}: ` : ''}${String(entry.message ?? 'Invalid value')}`;
				})
				.join('; ');
			return redactToolErrorText(messages || 'Validation error');
		}
		if (typeof record.message === 'string' && record.message.trim() !== '') {
			return redactToolErrorText(record.message);
		}
	}
	if (typeof error === 'string') return redactToolErrorText(error);
	return 'Tool execution failed';
}

export async function runBatchWrite<TItem, TResult>(
	args: RunBatchWriteArgs<TItem, TResult>,
): Promise<BatchWriteOutcome<TResult>> {
	const { flexicms, items, run } = args;
	const db = flexicms.db as FlexiCms['db'] | undefined;
	const existingTx = args.req ? operationTransactionID(args.req) : undefined;
	if (existingTx !== undefined && args.req) {
		// Ya corremos dentro de una transacción exterior (p. ej. hook): las
		// operaciones comparten el ID; si una falla el dueño exterior hará rollback.
		const results: TResult[] = [];
		for (let index = 0; index < items.length; index++) {
			results.push(await run(items[index], index, args.req));
		}
		return { ok: true, results };
	}

	const supportsTransactionIDs = Boolean(
		db &&
			db.beginTransaction &&
			db.commitTransaction &&
			db.rollbackTransaction &&
			db.transactionAdapter,
	);
	let transactionID: string | null | undefined;
	if (supportsTransactionIDs && db) {
		try {
			transactionID = await db.beginTransaction!();
		} catch {
			transactionID = null;
		}
	}

	if (transactionID !== null && transactionID !== undefined && db) {
		const req = (args.req ?? {}) as OperationRequest;
		const hadOwnTransactionID = Object.prototype.hasOwnProperty.call(req, 'transactionID');
		const previousTransactionID = hadOwnTransactionID
			? (req as { transactionID?: unknown }).transactionID
			: undefined;
		setOperationTransactionID(req, transactionID);
		const results: TResult[] = [];
		try {
			for (let index = 0; index < items.length; index++) {
				results.push(await run(items[index], index, req));
			}
			await db.commitTransaction!(transactionID);
			return { ok: true, results };
		} catch (error) {
			await db.rollbackTransaction!(transactionID).catch(() => undefined);
			throw error;
		} finally {
			if (hadOwnTransactionID) {
				(req as { transactionID?: unknown }).transactionID = previousTransactionID;
			} else {
				setOperationTransactionID(req, undefined);
			}
		}
	}

	// Degradación documentada: sin soporte transaccional se para en el primer fallo.
	const results: TResult[] = [];
	const req = (args.req ?? {}) as OperationRequest;
	for (let index = 0; index < items.length; index++) {
		try {
			results.push(await run(items[index], index, req));
		} catch (error) {
			return {
				ok: false,
				results,
				failed: { index, error: safeBatchError(error) },
				degraded: true,
			};
		}
	}
	return { ok: true, results };
}
