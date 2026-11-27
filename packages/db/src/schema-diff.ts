import * as readline from 'node:readline';
import type { DatabaseAdapter, Where } from './types';

/**
 * Diff y warning de pérdida de datos (spec `specs/database/migrations/` R4).
 * Módulo agnóstico del adapter reutilizable por `migrate:create` (generación)
 * y por el `push` de Postgres (`ensureSchema`/`syncColumns`), y consumido por
 * el runner de migraciones para la re-verificación **al aplicar** (R4.1).
 *
 * - R4.1 — Detección: destructivo = drop de columna/colección o cambio de tipo
 *   incompatible (incluida la conversión `localized` ↔ simple, caso nominal
 *   de typeChange, no un caso especial).
 * - R4.2 — Reporte: tabla/colección, campo y filas/documentos afectados con
 *   `DATA LOSS WARNING: Possible data loss detected`; sin datos (0 filas) no
 *   hay prompt.
 * - R4.3 — Confirmación: prompt `y/N` con TTY, `--accept-data-loss` en CI,
 *   abort sin ninguno. Nunca se aplica en silencio.
 */

/** Cambio de esquema candidato a clasificar contra la DB (R4.1). */
export type SchemaChange =
	| { kind: 'dropColumn'; table: string; column: string }
	| { kind: 'dropTable'; table: string }
	| {
		kind: 'typeChange';
		table: string;
		column: string;
		from: string;
		to: string;
		/**
		 * Motivo de la incompatibilidad, p. ej. `localized` ↔ simple (objeto por
		 * locale ↔ escalar). Texto libre para el warning.
		 */
		reason?: string;
	};

/** Cambio destructivo verificado contra el estado real de la DB (R4.2). */
export interface DestructiveChange {
	change: SchemaChange;
	/** Filas/documentos con datos que se perderían (0 = sin pérdida real). */
	rows: number;
}

const changeColumn = (change: SchemaChange): string | null =>
	change.kind === 'dropTable' ? null : change.column;

/**
 * Clasifica `changes` contra el estado real de la DB (R4.1–R4.2): cuenta las
 * filas/documentos afectados — para drops de columna y cambios de tipo, las
 * filas **con datos** en esa columna (`exists`); para drops de tabla, todos
 * los documentos. Tablas inexistentes clasifican con 0 filas.
 */
export async function classifySchemaChanges(
	adapter: DatabaseAdapter,
	changes: readonly SchemaChange[],
): Promise<DestructiveChange[]> {
	const classified: DestructiveChange[] = [];
	for (const change of changes) {
		if (!(await adapter.tableExists(change.table))) {
			classified.push({ change, rows: 0 });
			continue;
		}
		const column = changeColumn(change);
		const where: Where | undefined = column === null ? undefined : { [column]: { exists: true } };
		const rows = await adapter.count(change.table, where);
		classified.push({ change, rows });
	}
	return classified;
}

/** Candidatos `dropColumn` para alcanzar `wanted` desde `existing` (push/create). */
export function dropColumnCandidates(
	table: string,
	existing: readonly string[],
	wanted: readonly string[],
): Array<{ kind: 'dropColumn'; table: string; column: string }> {
	return existing
		.filter((column) => !wanted.includes(column))
		.map((column) => ({ kind: 'dropColumn' as const, table, column }));
}

/** Campo cuyo tipo de columna quiere garantizar el push de esquema. */
export interface WantedColumn {
	name: string;
	/** Tipo que el adapter crearía hoy para el campo (`columnTypeOf`). */
	columnType: string;
	/** `localized: true` (R5.3): marca el caso nominal `localized` ↔ simple. */
	localized?: boolean;
}

/**
 * Candidatos `typeChange` del push de esquema (R4.5, parity dev con Payload):
 * columnas existentes cuyo tipo difiere del que la config pide hoy. El caso
 * nominal es la conversión `localized` ↔ simple (objeto por locale ↔ escalar,
 * p. ej. TEXT ↔ JSONB en PostgreSQL); cualquier otro cambio de tipo
 * incompatible también se reporta.
 */
export function typeChangeCandidates(
	table: string,
	existing: readonly { column: string; type: string }[],
	wanted: readonly WantedColumn[],
): Array<Extract<SchemaChange, { kind: 'typeChange' }>> {
	const byColumn = new Map(existing.map((entry) => [entry.column, entry.type.toLowerCase()]));
	return wanted.flatMap((field) => {
		const current = byColumn.get(field.name);
		const next = field.columnType.toLowerCase();
		if (current === undefined || current === next) return [];
		return [{
			kind: 'typeChange' as const,
			table,
			column: field.name,
			from: current,
			to: next,
			...(field.localized === true
				? { reason: 'conversión simple → localized (objeto por locale)' }
				: { reason: 'conversión localized → simple' }),
		}];
	});
}

/** R4.2 — bloque de warning con el conteo por cambio. */
export function formatDataLossWarning(destructive: readonly DestructiveChange[]): string {
	const lines = destructive.map((d) => {
		const c = d.change;
		if (c.kind === 'dropColumn') {
			return `  - You're about to delete the column "${c.column}" in table "${c.table}" (${d.rows} rows with data)`;
		}
		if (c.kind === 'dropTable') {
			return `  - You're about to delete the table/collection "${c.table}" (${d.rows} documents)`;
		}
		const reason = c.reason ? ` — ${c.reason}` : '';
		return `  - Incompatible type change on "${c.column}" in table "${c.table}" (${c.from} → ${c.to}${reason}; ${d.rows} rows with data)`;
	});
	return ['DATA LOSS WARNING: Possible data loss detected', ...lines].join('\n');
}

export interface DataLossConfirmOptions {
	/** `--accept-data-loss` (CLI) / `FLEXICMS_ACCEPT_DATA_LOSS` (push, R4.3). */
	acceptDataLoss?: boolean;
	/** Prompt `y/N`; su ausencia significa ejecución no interactiva. */
	prompt?: (question: string) => Promise<boolean>;
	/** Cómo se nombra la acción confirmada, p. ej. `push schema to database`. */
	action?: string;
	/** Salida del warning (default `console.error`). */
	log?: (message: string) => void;
}

export type DataLossDecision =
	| { accepted: true }
	| { accepted: false; reason: 'declined' | 'non-interactive' };

/**
 * R4.3 — confirmación explícita para aplicar cambios destructivos:
 *
 * - sin cambios con datos (0 filas, R4.2): aceptado sin prompt;
 * - `acceptDataLoss`: aceptado (el warning se imprime igualmente);
 * - con `prompt` (TTY): `Accept warnings and <action>? (y/N)`;
 * - sin TTY y sin flag: **abort**, nunca aplicar en silencio.
 */
export async function confirmDataLoss(
	destructive: readonly DestructiveChange[],
	options: DataLossConfirmOptions = {},
): Promise<DataLossDecision> {
	const withData = destructive.filter((d) => d.rows > 0);
	if (withData.length === 0) return { accepted: true };

	const log = options.log ?? console.error;
	log(formatDataLossWarning(withData));
	if (options.acceptDataLoss) return { accepted: true };
	if (options.prompt) {
		const action = options.action ?? 'continue';
		const ok = await options.prompt(`Accept warnings and ${action}? (y/N)`);
		return ok ? { accepted: true } : { accepted: false, reason: 'declined' };
	}
	return { accepted: false, reason: 'non-interactive' };
}

/** ¿Hay TTY interactiva para un prompt `y/N`? */
export function isInteractiveTTY(): boolean {
	return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

/** Prompt `y/N` sobre stdin/stdout (readline); EOF/CI cuenta como "no". */
export async function ttyConfirm(question: string): Promise<boolean> {
	// `readline` se importa estáticamente (arriba): en el dev server el push de
	// esquema corre en el contexto de módulo de la integración (module runner
	// de Vite), donde un `import()` dinámico perezoso falla con "Vite module
	// runner has been closed" y mataba el prompt antes de imprimir la pregunta.
	const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
	try {
		const answer = await new Promise<string | null>((resolve) => {
			rl.once('close', () => resolve(null));
			rl.question(question, (value: string) => resolve(value));
		});
		return /^(y|yes)$/i.test((answer ?? '').trim());
	} finally {
		rl.close();
	}
}
