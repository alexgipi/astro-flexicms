import { createContentTools, type AssistantToolSet } from '@flexicms/ai/server';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createEvalFixture } from './fixture';
import { driveScenario } from './chat-driver';
import { scriptedModel } from './mock-model';
import {
	defineScenario,
	type EvalScenario,
	type ScriptedModelCall,
	type ScenarioRequirement,
} from './types';

/**
 * Resolución de requisitos de escenario (R1.2/plan): un escenario declara qué
 * tools o capacidades necesita y el harness comprueba si el código actual las
 * ofrece. Mientras falten, el escenario queda **pendiente** (skip explícito) y
 * forma parte de la baseline; al cerrar fases de `agent-flows` los escenarios
 * se activan solos — no hay registro manual que pueda desincronizarse.
 *
 * Formatos (`ScenarioRequirement`):
 * - `tool:<name>` — existe la tool en el ToolSet de `contentTools`.
 * - `describe-scope` — `content_describe` acepta `collection`/`global`
 *   (agent-flows R1.1; hoy su inputSchema es `z.strictObject({})`).
 * - `data-part:<name>` — el chat handler emite ese data part (agent-flows R4.2);
 *   se comprueba con una micro-corrida scripteada (probe hermético, sin red).
 */

let cachedToolSet: { config: FlexiCmsConfig; tools: AssistantToolSet } | null = null;
let cachedCapabilities: Record<string, boolean> | null = null;

export function evalToolSet(
	config: FlexiCmsConfig,
	scenario?: EvalScenario,
): AssistantToolSet {
	const cached =
		cachedToolSet && cachedToolSet.config === config ? cachedToolSet.tools : null;
	const base =
		cached ??
		(() => {
			const tools = createContentTools({
				config,
				options: { read: true, write: true, delete: true, collections: '*', globals: '*' },
			});
			cachedToolSet = { config, tools };
			return tools;
		})();
	const extra =
		typeof scenario?.tools === 'function'
			? scenario.tools(config)
			: scenario?.tools;
	return extra && Object.keys(extra).length > 0 ? { ...base, ...extra } : base;
}

function hasTool(config: FlexiCmsConfig, name: string, scenario?: EvalScenario): boolean {
	return name in evalToolSet(config, scenario);
}

function describeAcceptsScope(config: FlexiCmsConfig): boolean {
	const describe = evalToolSet(config).content_describe as
		| { inputSchema?: { safeParse: (input: unknown) => { success: boolean } } }
		| undefined;
	if (!describe?.inputSchema) return false;
	// agent-flows R1.1: scope por objeto (colección permitida) y rechazo mutuo.
	const scoped = describe.inputSchema.safeParse({ collection: 'posts' });
	return scoped.success;
}

/** Micro-corrida: un create aprobado; observa si el handler emite el data part. */
async function probeDataPart(name: string): Promise<boolean> {
	const script: ScriptedModelCall[] = [
		{
			toolCalls: [
				{ toolName: 'content_create', input: { collection: 'tags', data: { name: `probe-${name}` } } },
			],
		},
		{ text: 'Hecho.' },
	];
	const probeScenario = defineScenario({
		name: `probe-data-part-${name}`,
		description: 'Probe interno de capacidades del harness.',
		turns: ['Crea el tag de prueba'],
		approvals: 'approve',
		script,
	});
	const fixture = await createEvalFixture();
	try {
		const transcript = await driveScenario({
			scenario: probeScenario,
			model: scriptedModel(script),
			modelLabel: 'mock',
			fixture,
			level: 'deterministic',
		});
		return transcript.dataParts.some((part) => part.name === name);
	} finally {
		await fixture.dispose?.();
	}
}

/**
 * Resuelve (y cachea por corrida) las capacidades requeridas por los
 * escenarios registrados. Hermético: adapter memory + modelo mock, sin red ni
 * API key — puede ejecutarse en el nivel determinista del CI.
 */
export async function resolveCapabilities(
	config: FlexiCmsConfig,
	requirements: ScenarioRequirement[],
	scenario?: EvalScenario,
): Promise<Record<string, boolean>> {
	if (!cachedCapabilities) cachedCapabilities = {};
	const capabilities = cachedCapabilities;
	for (const requirement of requirements) {
		if (requirement in capabilities) continue;
		if (requirement.startsWith('tool:')) {
			capabilities[requirement] = hasTool(
				config,
				requirement.slice('tool:'.length),
				scenario,
			);
		} else if (requirement === 'describe-scope') {
			capabilities[requirement] = describeAcceptsScope(config);
		} else if (requirement.startsWith('data-part:')) {
			capabilities[requirement] = await probeDataPart(requirement.slice('data-part:'.length));
		} else {
			capabilities[requirement] = false;
		}
	}
	return capabilities;
}

/** Requisitos no cubiertos por el código actual (pendientes) para un escenario. */
export async function missingRequirements(
	config: FlexiCmsConfig,
	requirements: ScenarioRequirement[] | undefined,
	scenario?: EvalScenario,
): Promise<string[]> {
	if (!requirements || requirements.length === 0) return [];
	const capabilities = await resolveCapabilities(config, requirements, scenario);
	return requirements.filter((requirement) => !capabilities[requirement]);
}
