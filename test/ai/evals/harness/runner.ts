import { createEvalFixture, type EvalFixture } from './fixture';
import { scriptedModel } from './mock-model';
import { driveScenario } from './chat-driver';
import type {
  EvalScenario,
  ExpectedToolCall,
  ScenarioRunResult,
  ScriptedModelCall,
} from './types';

/**
 * Runner del nivel determinista (R1): instancia efímera + seed idempotente +
 * modelo mock scripteado + driver del chat handler real. Valida el transcript
 * de tool-calls contra lo declarado en el escenario (R1.3), la rúbrica
 * semiautomática y los asserts de estado final vía Local API (R2.4).
 */

function normalize(value: unknown): string {
  if (value === null || value === undefined) return JSON.stringify(value);
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(normalize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${normalize(v)}`).join(',')}}`;
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  return normalize(a) === normalize(b);
}

function resolve<T>(value: T | ((seed: Record<string, unknown>) => T), seed: Record<string, unknown>): T {
  return typeof value === 'function' ? (value as (seed: Record<string, unknown>) => T)(seed) : value;
}

/** Deriva el transcript esperado del script, aplicando la política de aprobaciones. */
function deriveExpectedToolCalls(
  scenario: EvalScenario,
  script: ScriptedModelCall[],
): ExpectedToolCall[] {
  const policy = scenario.approvals ?? 'approve';
  const expected: ExpectedToolCall[] = [];
  for (const call of script) {
    for (const toolCall of call.toolCalls ?? []) {
      const approved = typeof policy === 'function' ? policy(toolCall.toolName) : policy === 'approve';
      expected.push({
        toolName: toolCall.toolName,
        input: toolCall.input,
        state: approved ? 'output-available' : 'output-denied',
      });
    }
  }
  return expected;
}

function formatCall(call: { toolName: string; input?: unknown; state?: string }): string {
  return `${call.toolName}(${JSON.stringify(call.input)}) → ${call.state ?? '?'}`;
}

export interface RunDeterministicOptions {
  /** Fixture reutilizable (meta-tests); por defecto crea uno efímero. */
  fixture?: EvalFixture;
}

export async function runDeterministicScenario(
  scenario: EvalScenario,
  options: RunDeterministicOptions = {},
): Promise<ScenarioRunResult> {
  if (!scenario.script) {
    throw new Error(
      `[flexicms:evals] el escenario determinista '${scenario.name}' necesita script`,
    );
  }
  const startedAt = Date.now();
  const ownsFixture = !options.fixture;
  const fixture = options.fixture ?? (await createEvalFixture(scenario.fixture ?? 'core'));
  try {
    return await runDeterministicScenarioWithFixture(scenario, fixture, startedAt);
  } finally {
    if (ownsFixture) await fixture.dispose?.();
  }
}

async function runDeterministicScenarioWithFixture(
  scenario: EvalScenario,
  fixture: EvalFixture,
  startedAt: number,
): Promise<ScenarioRunResult> {
  const seed =
    (await scenario.seed?.({ flexicms: fixture.flexicms, user: fixture.user })) ?? {};
  const script = resolve(scenario.script ?? [], seed);
  const model = scriptedModel(script);
  const transcript = await driveScenario({
    scenario,
    model,
    modelLabel: 'mock',
    fixture,
    level: 'deterministic',
  });

  // R1.3: el transcript de tool-calls esperado es dato del escenario.
  const expected = scenario.expectToolCalls
    ? resolve(scenario.expectToolCalls, seed)
    : deriveExpectedToolCalls(scenario, script);
  const observed = transcript.toolCalls;
  if (observed.length !== expected.length) {
    throw new Error(
      `[flexicms:evals] '${scenario.name}': se esperaban ${expected.length} tool-calls (${expected
        .map(formatCall)
        .join(' | ')}), se observaron ${observed.length} (${observed.map(formatCall).join(' | ')})`,
    );
  }
  for (const [index, want] of expected.entries()) {
    const got = observed[index];
    if (got.toolName !== want.toolName) {
      throw new Error(
        `[flexicms:evals] '${scenario.name}': tool-call #${index} esperaba '${want.toolName}', se observó '${got.toolName}'`,
      );
    }
    if (want.input !== undefined && !deepEqualJson(got.input, want.input)) {
      throw new Error(
        `[flexicms:evals] '${scenario.name}': input de '${want.toolName}' esperado ${JSON.stringify(want.input)}, observado ${JSON.stringify(got.input)}`,
      );
    }
    if (want.state && got.state !== want.state) {
      throw new Error(
        `[flexicms:evals] '${scenario.name}': estado de '${want.toolName}' esperado '${want.state}', observado '${got.state}'${got.errorText ? ` (error: ${got.errorText})` : ''}`,
      );
    }
  }
  if (transcript.errors.length > 0) {
    throw new Error(
      `[flexicms:evals] '${scenario.name}': el stream reportó errores: ${transcript.errors.join(' | ')}`,
    );
  }

  const rubric = (scenario.rubric ?? []).map((check) => ({
    ...check,
    passed: check.evaluate(transcript),
  }));
  const failed = rubric.filter((check) => !check.passed);
  if (failed.length > 0) {
    throw new Error(
      `[flexicms:evals] '${scenario.name}': rúbrica fallida: ${failed
        .map((check) => `${check.id} (${check.description})`)
        .join(' | ')}`,
    );
  }

  await scenario.assertState?.({ flexicms: fixture.flexicms, user: fixture.user, transcript, seed });

  return {
    scenario,
    status: 'pass',
    transcript,
    rubric,
    durationMs: Date.now() - startedAt,
    toolCallCount: transcript.toolCalls.length,
  };
}
