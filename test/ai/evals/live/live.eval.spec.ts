import { afterAll, describe, it } from 'vitest';
import { evalScenarios } from '../scenarios';
import {
	LIVE_PROVIDER_LABEL,
	liveEvalEnabled,
	liveModelId,
	runLiveScenario,
} from '../harness/live-runner';
import { persistSummary } from '../harness/transcripts';
import { missingRequirements } from '../harness/capabilities';
import { evalFixtureBackendLabel, evalFixtureConfig } from '../harness/fixture';
import type { ScenarioRunResult } from '../harness/types';

/**
 * Nivel live del harness (spec `specs/ai/evals/` R2): escenarios con el modelo
 * real del asistente (Vercel AI Gateway) in-process — instancia FlexiCMS con
 * adapter memory y el mismo chat handler que el Admin, sin dev server. Opt-in
 * por `AI_GATEWAY_API_KEY` (patrón live-test del repo): sin clave la suite
 * entera se salta y el CI no depende de ella.
 *
 * Runner: `pnpm eval:ai`. Los fallos persisten su transcript — son la evidencia
 * de la baseline del protocolo de iteración (`qa-log.md`).
 */

const status = liveEvalEnabled();
const runs: ScenarioRunResult[] = [];

// Top-level (solo con clave): resuelve los pendientes para poder saltarlos
// explícitamente e incluirlos en el resumen de la corrida.
const pendingByScenario = new Map<string, string[]>();
if (status.enabled) {
	const config = evalFixtureConfig();
	for (const scenario of evalScenarios) {
		const missing = await missingRequirements(config, scenario.requirements, scenario);
		pendingByScenario.set(scenario.name, missing);
		if (missing.length > 0) {
			runs.push({
				scenario,
				status: 'pending',
				reason: `requiere ${missing.join(', ')}`,
				durationMs: 0,
				toolCallCount: 0,
			});
		}
	}
}

describe.skipIf(!status.enabled)('live evals del asistente AI (specs/ai/evals R2)', () => {
	for (const scenario of evalScenarios) {
		const missing = pendingByScenario.get(scenario.name) ?? [];
		const label =
			missing.length > 0 ? `${scenario.name} (pendiente: ${missing.join(', ')})` : scenario.name;
		if (missing.length > 0) {
			it.skip(label, () => {});
			continue;
		}
		it(label, { timeout: 300_000 }, async () => {
			const run = await runLiveScenario(scenario);
			const index = runs.findIndex((entry) => entry.scenario.name === run.scenario.name);
			if (index >= 0) runs[index] = run;
			else runs.push(run);
			if (run.status !== 'pass') {
				throw new Error(
					`escenario '${run.scenario.name}' ${run.status}: ${run.reason ?? 'sin motivo'}`,
				);
			}
		});
	}

	afterAll(async () => {
		// R2.7: pass/fail por escenario + resumen con duración y tool-calls.
		if (runs.length > 0) {
			await persistSummary(
				runs,
				`${LIVE_PROVIDER_LABEL}:${liveModelId()}`,
				evalFixtureBackendLabel(),
			);
		}
	});
});
