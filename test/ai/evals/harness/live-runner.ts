import { gateway, type GatewayModelId } from 'ai';
import { createEvalFixture } from './fixture';
import { driveScenario } from './chat-driver';
import { missingRequirements } from './capabilities';
import { persistTranscript } from './transcripts';
import type { EvalScenario, ScenarioRunResult } from './types';

/**
 * Runner del nivel live (R2): mismo harness que el determinista pero con el
 * modelo real del asistente servido por Vercel AI Gateway (el mismo default
 * que `templates/basic/flexicms.config.ts`), in-process contra la instancia
 * FlexiCMS de adapter memory — sin dev server. Opt-in por
 * `AI_GATEWAY_API_KEY` (patrón live-test del repo). Persiste el transcript de
 * cada escenario (también de los fallos: son la baseline del protocolo de
 * iteración) y devuelve resultados sin lanzar: la suite decide.
 */

export const LIVE_MODEL_DEFAULT = 'deepseek/deepseek-v4.1-flash-1214';
export const LIVE_PROVIDER_LABEL = 'ai-gateway';

export function liveModelId(): string {
	return process.env.AI_GATEWAY_MODEL ?? LIVE_MODEL_DEFAULT;
}

export function liveEvalEnabled(): { enabled: boolean; reason?: string } {
	if (!process.env.AI_GATEWAY_API_KEY) {
		return {
			enabled: false,
			reason: 'sin AI_GATEWAY_API_KEY (patrón live-test: la suite se salta)',
		};
	}
	return { enabled: true };
}

export async function runLiveScenario(scenario: EvalScenario): Promise<ScenarioRunResult> {
	const startedAt = Date.now();
	const fixture = await createEvalFixture(scenario.fixture ?? 'core');
	const modelId = liveModelId();
	try {
		const missing = await missingRequirements(fixture.config, scenario.requirements, scenario);
		if (missing.length > 0) {
			return await persistPendingScenario(scenario, startedAt, missing);
		}

		let transcript: ScenarioRunResult['transcript'];
		try {
			const seed =
				(await scenario.seed?.({ flexicms: fixture.flexicms, user: fixture.user })) ?? {};
			const liveTranscript = await driveScenario({
				scenario,
				model: gateway(modelId as GatewayModelId),
				modelLabel: `${LIVE_PROVIDER_LABEL}:${modelId}`,
				fixture,
				level: 'live',
			});
			transcript = liveTranscript;
			if (liveTranscript.errors.length > 0) {
				throw new Error(`errores del stream: ${liveTranscript.errors.join(' | ')}`);
			}
			const rubric = (scenario.rubric ?? []).map((check) => ({
				...check,
				passed: check.evaluate(liveTranscript),
			}));
			const failedRubric = rubric.filter((check) => !check.passed);
			await scenario.assertState?.({
				flexicms: fixture.flexicms,
				user: fixture.user,
				transcript: liveTranscript,
				seed,
			});
			if (failedRubric.length > 0) {
				throw new Error(
					`rúbrica fallida: ${failedRubric.map((check) => check.id).join(', ')}`,
				);
			}
			const run: ScenarioRunResult = {
				scenario,
				status: 'pass',
				transcript: liveTranscript,
				rubric,
				durationMs: Date.now() - startedAt,
				toolCallCount: liveTranscript.toolCalls.length,
			};
			await persistTranscript(run);
			return run;
		} catch (error) {
			const run: ScenarioRunResult = {
				scenario,
				status: 'fail',
				reason: error instanceof Error ? error.message : String(error),
				// El transcript del fallo es la evidencia de la baseline (R4.2).
				transcript,
				durationMs: Date.now() - startedAt,
				toolCallCount: transcript?.toolCalls.length ?? 0,
			};
			await persistTranscript(run);
			return run;
		}
	} finally {
		await fixture.dispose?.();
	}
}

async function persistPendingScenario(
	scenario: EvalScenario,
	startedAt: number,
	missing: string[],
): Promise<ScenarioRunResult> {
	const run: ScenarioRunResult = {
		scenario,
		status: 'pending',
		reason: `requiere ${missing.join(', ')}`,
		durationMs: Date.now() - startedAt,
		toolCallCount: 0,
	};
	await persistTranscript(run);
	return run;
}
