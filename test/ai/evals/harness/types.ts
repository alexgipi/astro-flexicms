import type { UIMessage } from 'ai';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import type { AssistantToolSet } from '@flexicms/ai/server';

/**
 * Harness de evals del asistente AI (spec `specs/ai/evals/`).
 *
 * Tipos compartidos por los dos niveles (R1 determinista con modelo mock y R2
 * live con modelo real): escenarios declarativos, transcripts y rúbrica
 * conversacional semiautomática (sin LLM-judge en V1).
 */

/** Usuario fixture contra el que se evalúa access (`overrideAccess: false`). */
export interface EvalFixtureUser {
	id: string;
	collection: string;
	[email: string]: unknown;
}

/** Estado final de una parte `tool-*` del transcript. */
export type ToolCallState =
	| 'input-available'
	| 'approval-requested'
	| 'approval-responded'
	| 'output-available'
	| 'output-error'
	| 'output-denied';

export interface TranscriptToolCall {
	toolCallId: string;
	toolName: string;
	input: unknown;
	state: ToolCallState;
	output?: unknown;
	errorText?: string;
	/** Respuesta del usuario cuando pasó por aprobación; `null` si nunca se respondió. */
	approved: boolean | null;
}

export interface TranscriptDataPart {
	name: string;
	data: unknown;
}

/** Transcript completo del escenario (R2.6): mensajes, tool-calls y data parts. */
export interface ScenarioTranscript {
	scenario: string;
	level: 'deterministic' | 'live';
	model: string;
	startedAt: string;
	durationMs: number;
	messages: UIMessage[];
	toolCalls: TranscriptToolCall[];
	dataParts: TranscriptDataPart[];
	/** Errores del stream (`type: 'error'`), p. ej. fallos de proveedor en live. */
	errors: string[];
	/** Unión del texto final del asistente (todas las partes de texto). */
	assistantText: string;
}

/** Tool-call scripteado que emite el modelo mock en una llamada del modelo. */
export interface ScriptedToolCall {
	toolName: string;
	input: Record<string, unknown>;
	toolCallId?: string;
}

/** Una llamada del modelo mock: texto final y/o tool-calls (R1.1). */
export interface ScriptedModelCall {
	text?: string;
	toolCalls?: ScriptedToolCall[];
}

/** Tool-call esperado en el transcript, declarado como dato del escenario (R1.3). */
export interface ExpectedToolCall {
	toolName: string;
	input?: Record<string, unknown>;
	/** Default `'output-available'`. */
	state?: ToolCallState;
}

/** Política de aprobaciones del driver: aprueba/deniega todo o decide por tool. */
export type ApprovalPolicy = 'approve' | 'deny' | ((toolName: string) => boolean);

/** Check semiautomático de la rúbrica conversacional, evaluado sobre el transcript (R2.5). */
export interface RubricCheck {
	id: string;
	description: string;
	evaluate: (transcript: ScenarioTranscript) => boolean;
}

export interface RubricResult extends RubricCheck {
	passed: boolean;
}

/** Resultado de los asserts de estado final (vía Local API, R2.4). */
export interface ScenarioContext {
	flexicms: FlexiCms;
	user: EvalFixtureUser;
	transcript: ScenarioTranscript;
	/** Valores devueltos por el `seed` del escenario (p. ej. IDs de documentos). */
	seed: Record<string, unknown>;
}

/** Contexto que reciben los seeds idempotentes (R2.2). */
export interface SeedContext {
	flexicms: FlexiCms;
	user: EvalFixtureUser;
}

/**
 * Requisito del escenario. Formatos:
 * - `tool:<name>` — la tool debe existir en el ToolSet (`content_validate`).
 * - `describe-scope` — `content_describe` acepta `collection`/`global` (agent-flows R1.1).
 * - `data-part:flexicms-changed` — el handler emite el data part (agent-flows R4.2).
 *
 * Mientras un requisito no se cumple, el escenario queda **pendiente** (skip
 * explícito con motivo) y forma parte de la baseline del protocolo de
 * iteración (R4): al cerrar cada fase de `agent-flows` se re-corre la suite.
 */
export type ScenarioRequirement =
	| `tool:${string}`
	| 'describe-scope'
	| `data-part:${string}`;

export interface EvalScenario {
	/** Identificador único (kebab-case); se usa en transcripts y en el qa-log. */
	name: string;
	description: string;
	requirements?: ScenarioRequirement[];
	/**
	 * Fixture config: `core` (catálogo mínimo genérico, default) o `template`
	 * (colecciones canónicas ecommerce de `templates/basic` con sus hooks, para
	 * los golden flows de `specs/ecommerce/ai-product-flows/`).
	 */
	fixture?: 'core' | 'template';
	/**
	 * Tools de proyecto (p. ej. recipes ecommerce del template) que se componen
	 * con las `content_*` built-in al conducir el escenario.
	 */
	tools?: AssistantToolSet | ((config: FlexiCmsConfig) => AssistantToolSet);
	/** Seed idempotente vía Local API; puede devolver valores (IDs) para el resto del escenario. */
	seed?: (ctx: SeedContext) => Promise<Record<string, unknown> | void>;
	/** Turnos del usuario, en orden. */
	turns: string[];
	/** Política de aprobaciones (default: aprobar todo). */
	approvals?: ApprovalPolicy;
	/**
	 * Script del modelo mock (solo nivel determinista): una entrada por llamada
	 * del modelo, en orden. Puede ser función para referenciar IDs del seed.
	 */
	script?: ScriptedModelCall[] | ((seed: Record<string, unknown>) => ScriptedModelCall[]);
	/** Transcript esperado de tool-calls (R1.3). Default: derivado del script. */
	expectToolCalls?: ExpectedToolCall[] | ((seed: Record<string, unknown>) => ExpectedToolCall[]);
	/** Asserts de estado final vía Local API (R2.4). */
	assertState?: (ctx: ScenarioContext) => Promise<void>;
	/** Rúbrica conversacional semiautomática (R2.5). */
	rubric?: RubricCheck[];
	/** Instructions del asistente para el escenario (default: las del harness). */
	instructions?: string;
}

export interface ScenarioRunResult {
	scenario: EvalScenario;
	status: 'pass' | 'fail' | 'pending';
	/** Motivo del pending (requisito no disponible) o del fallo. */
	reason?: string;
	transcript?: ScenarioTranscript;
	rubric?: RubricResult[];
	durationMs: number;
	toolCallCount: number;
}

/**
 * Declara un escenario con validación mínima de forma. Los escenarios son
 * datos: los corren el runner determinista (modelo mock, CI sin API key) y el
 * runner live (modelo real, opt-in `AI_GATEWAY_API_KEY`).
 */
export function defineScenario(scenario: EvalScenario): EvalScenario {
	if (!scenario.name || scenario.name.trim() === '') {
		throw new Error('[flexicms:evals] el escenario necesita name');
	}
	if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(scenario.name)) {
		throw new Error(`[flexicms:evals] nombre de escenario inválido: '${scenario.name}' (kebab-case)`);
	}
	if (!Array.isArray(scenario.turns) || scenario.turns.length === 0) {
		throw new Error(`[flexicms:evals] el escenario '${scenario.name}' necesita al menos un turno`);
	}
	for (const turn of scenario.turns) {
		if (typeof turn !== 'string' || turn.trim() === '') {
			throw new Error(`[flexicms:evals] turno inválido en '${scenario.name}'`);
		}
	}
	return scenario;
}
