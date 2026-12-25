import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ScenarioRunResult } from './types';

/**
 * Persistencia de transcripts del nivel live (R2.6/R2.7): cada escenario
 * escribe `transcripts/<fecha>--<escenario>/transcript.json` y la corrida deja
 * un resumen `transcripts/last-run.json` (pass/fail, duración y número de
 * tool-calls) para diffing entre iteraciones del protocolo (R4). El directorio
 * está ignorado por git.
 */

export function transcriptsRoot(): string {
	return path.resolve(import.meta.dirname, '..', 'transcripts');
}

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

function runStamp(date = new Date()): string {
	return [
		date.getFullYear(),
		pad(date.getMonth() + 1),
		pad(date.getDate()),
	].join('-') + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export interface PersistedTranscript {
	directory: string;
	file: string;
}

/** Escribe el transcript completo del escenario (mensajes, tool-calls, aprobaciones, rúbrica). */
export async function persistTranscript(run: ScenarioRunResult): Promise<PersistedTranscript> {
	const directory = path.join(transcriptsRoot(), `${runStamp()}--${run.scenario.name}`);
	await mkdir(directory, { recursive: true });
	const file = path.join(directory, 'transcript.json');
	await writeFile(
		file,
		JSON.stringify(
			{
				scenario: run.scenario.name,
				description: run.scenario.description,
				status: run.status,
				...(run.reason ? { reason: run.reason } : {}),
				durationMs: run.durationMs,
				toolCallCount: run.toolCallCount,
				...(run.rubric
					? {
							rubric: run.rubric.map((check) => ({
								id: check.id,
								description: check.description,
								passed: check.passed,
							})),
						}
					: {}),
				...(run.transcript ? { transcript: run.transcript } : {}),
			},
			null,
			2,
		),
		'utf-8',
	);
	return { directory, file };
}

export interface LiveRunSummary {
	timestamp: string;
	level: 'live';
	model: string;
	/** Backend de la instancia del escenario (`memory` o `postgres` con EVAL_DATABASE_URL). */
	database?: string;
	scenarios: Array<{
		scenario: string;
		status: ScenarioRunResult['status'];
		reason?: string;
		durationMs: number;
		toolCallCount: number;
	}>;
	passed: number;
	failed: number;
	pending: number;
}

/** Resumen de la corrida (R2.7) a `transcripts/last-run.json` y consola. */
export async function persistSummary(
	runs: ScenarioRunResult[],
	model: string,
	database?: string,
): Promise<LiveRunSummary> {
	const summary: LiveRunSummary = {
		timestamp: new Date().toISOString(),
		level: 'live',
		model,
		...(database ? { database } : {}),
		scenarios: runs.map((run) => ({
			scenario: run.scenario.name,
			status: run.status,
			...(run.reason ? { reason: run.reason } : {}),
			durationMs: run.durationMs,
			toolCallCount: run.toolCallCount,
		})),
		passed: runs.filter((run) => run.status === 'pass').length,
		failed: runs.filter((run) => run.status === 'fail').length,
		pending: runs.filter((run) => run.status === 'pending').length,
	};
	await mkdir(transcriptsRoot(), { recursive: true });
	await writeFile(
		path.join(transcriptsRoot(), 'last-run.json'),
		JSON.stringify(summary, null, 2),
		'utf-8',
	);
	const rows = runs.map(
		(run) =>
			`  ${run.status === 'pass' ? '✔' : run.status === 'fail' ? '✘' : '⏸'} ${run.scenario.name} — ${run.status}${run.reason ? ` (${run.reason})` : ''} · ${run.durationMs}ms · ${run.toolCallCount} tool-calls`,
	);
	console.info(`[flexicms:evals] live run (${model}): ${summary.passed} pass / ${summary.failed} fail / ${summary.pending} pending\n${rows.join('\n')}`);
	return summary;
}
