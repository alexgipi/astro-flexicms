import { describe, it } from 'vitest';
import { evalFixtureConfig } from './harness/fixture';
import { missingRequirements } from './harness/capabilities';
import { runDeterministicScenario } from './harness/runner';
import { deterministicScenarios } from './scenarios';

/**
 * Nivel determinista del harness (spec `specs/ai/evals/` R1): escenarios
 * scripteados con `MockLanguageModel` (`ai/test`) que corren en la suite
 * central sin red ni `AI_GATEWAY_API_KEY`, con adapter memory fixture y seeds
 * idempotentes vía Local API.
 *
 * Los escenarios que declaran requisitos aún no implementados (fases de
 * `specs/ai/agent-flows/`) quedan como **pendientes** (skip con motivo): la
 * baseline vive en `specs/ai/evals/qa-log.md` y cada fase de agent-flows los
 * re-activa al aterrizar.
 */

// Top-level: resuelve los requisitos antes de registrar los tests, para poder
// marcar los pendientes con `it.skip` (probe hermético: memory + modelo mock).
const config = evalFixtureConfig();
const pendingByScenario = new Map<string, string[]>();
for (const scenario of deterministicScenarios()) {
	pendingByScenario.set(
		scenario.name,
		await missingRequirements(config, scenario.requirements, scenario),
	);
}

const pendingScenarios = [...pendingByScenario.values()].filter((missing) => missing.length > 0);

describe('evals deterministas del asistente AI (specs/ai/evals R1)', () => {
	for (const scenario of deterministicScenarios()) {
		const missing = pendingByScenario.get(scenario.name) ?? [];
		const label = missing.length > 0 ? `${scenario.name} (pendiente: ${missing.join(', ')})` : scenario.name;
		describe(`escenario: ${label}`, () => {
			if (missing.length > 0) {
				it.skip(`requiere ${missing.join(', ')} — ver specs/ai/agent-flows`, () => {});
			} else {
				it('cumple el flujo scripteado de extremo a extremo (modelo mock → tools reales → estado final)', async () => {
					await runDeterministicScenario(scenario);
				});
			}
		});
	}

	it.skipIf(pendingScenarios.length === 0)(
		`resumen: ${pendingScenarios.length} escenario(s) pendiente(s) de agent-flows (baseline en qa-log.md)`,
		() => {},
	);
});
