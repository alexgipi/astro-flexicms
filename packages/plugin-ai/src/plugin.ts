import type { FlexiCmsConfig, FlexiCmsPlugin, Endpoint } from '@flexicms/core/flexi/types';
import { normalizeRef } from '@flexicms/core/import-map/normalize';
import {
	AI_API_VERSION,
	ADMIN_NAVIGATE_TOOL_NAME,
	ADMIN_OPEN_PREVIEW_TOOL_NAME,
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	ADMIN_REFRESH_FORM_TOOL_NAME,
	ADMIN_RICHTEXT_PROPOSE_TOOL_NAME,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	getDefaultWidgetResponseInstructions,
	hasDefaultToolWidget,
	isReservedToolName,
	type AdminChatDescriptor,
	type AdminToolsOptions,
	type ContentToolsOptions,
	type LanguageModel,
} from '@flexicms/ai';
import {
	buildConfirmationInstructions,
	buildWidgetInstructions,
	compileFieldAiConfig,
	createAdminTools,
	createChatHandler,
	createContentTools,
	createFieldAiHandler,
	resolveAdminToolsOptions,
	resolveContentToolsOptions,
	sanitizeAdminChatContext,
	validateFieldAiShapesWithoutModel,
	withWidgetModelOutput,
	type AdminToolHostContext,
	type AssistantToolSet,
	type FieldAiOptions,
	type ToolWidgetModelConfigs,
	type ToolWidgetModelOutputMode,
} from '@flexicms/ai/server';

export type {
	AdminToolsOptions,
	ContentToolsOptions,
	FieldAiOptions,
} from '@flexicms/ai';

export interface AiToolWidgetOptions {
	/** Ruta al componente Svelte que pinta el resultado de la tool. */
	component?: string;
	/** Sustituye la instrucción por defecto para el mensaje final del modelo. */
	responseInstructions?: string;
	/**
	 * Representación que recibe el modelo en el chat con UI:
	 * `'full'` (default) o `'confirmation'`.
	 */
	modelOutput?: ToolWidgetModelOutputMode;
}

export type AiToolWidget = string | AiToolWidgetOptions | false;

export interface AiAdminAssistantOptions {
	model: LanguageModel;
	instructions?: string;
	tools?: AssistantToolSet;
	/** Tools de contenido de la Local API. Default: lectura activada. */
	contentTools?: false | ContentToolsOptions;
	/** Client tools de UI Admin. Default: todas activas cuando el host las soporta. */
	adminTools?: false | AdminToolsOptions;
	/** Widgets de UI por nombre de tool. */
	toolWidgets?: Record<string, AiToolWidget>;
	maxSteps?: number;
}

export interface AiPluginOptions {
	enabled?: boolean;
	assistants?: {
		admin?: AiAdminAssistantOptions;
		/** Superficie out-of-scope en V1; adminTools es error de configuración. */
		site?: Record<string, unknown>;
	};
	/** Acciones de IA en campos del Admin (spec ai/field-ai). */
	fieldAi?: false | FieldAiOptions;
}

export const ADMIN_CHAT_ENDPOINT = '/api/admin/ai/chat';
export const ADMIN_FIELD_AI_ENDPOINT = '/api/admin/ai/field';

interface NormalizedToolWidget {
	component?: string;
	responseInstructions?: string;
	modelOutput: ToolWidgetModelOutputMode;
	disabled: boolean;
}

function fail(message: string): never {
	throw new Error(`[flexicms:ai] ${message}`);
}

function normalizeComponentRef(
	toolName: string,
	raw: unknown,
): string {
	if (typeof raw !== 'string' || raw.trim() === '') {
		fail(`toolWidgets.${toolName}.component debe ser una ruta de componente no vacía`);
	}
	try {
		return normalizeRef(raw).key;
	} catch (error) {
		fail(`toolWidgets.${toolName}: ${(error as Error).message}`);
	}
}

function normalizeToolWidget(
	toolName: string,
	raw: unknown,
	defaultWidgetAvailable: boolean,
): NormalizedToolWidget {
	if (raw === false) {
		return { modelOutput: 'full', disabled: true };
	}
	if (typeof raw === 'string') {
		return {
			component: normalizeComponentRef(toolName, raw),
			modelOutput: 'full',
			disabled: false,
		};
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		fail(
			`toolWidgets.${toolName} debe ser una ruta de componente, { component?, responseInstructions?, modelOutput? } o false`,
		);
	}
	const options = raw as Record<string, unknown>;
	if ('instructions' in options) {
		fail(
			`toolWidgets.${toolName}.instructions está obsoleto; usa responseInstructions (instrucción para la respuesta final del modelo)`,
		);
	}
	for (const key of Object.keys(options)) {
		if (key !== 'component' && key !== 'responseInstructions' && key !== 'modelOutput') {
			fail(`toolWidgets.${toolName} contiene una opción desconocida: ${key}`);
		}
	}
	let component: string | undefined;
	if (options.component !== undefined) {
		component = normalizeComponentRef(toolName, options.component);
	} else if (!defaultWidgetAvailable) {
		fail(
			`toolWidgets.${toolName}.component es obligatorio para tools sin widget por defecto`,
		);
	}
	if (
		options.responseInstructions !== undefined &&
		typeof options.responseInstructions !== 'string'
	) {
		fail(`toolWidgets.${toolName}.responseInstructions debe ser un string`);
	}
	if (
		options.modelOutput !== undefined &&
		options.modelOutput !== 'full' &&
		options.modelOutput !== 'confirmation'
	) {
		fail(`toolWidgets.${toolName}.modelOutput debe ser 'full' o 'confirmation'`);
	}
	const responseInstructions =
		typeof options.responseInstructions === 'string' &&
		options.responseInstructions.trim() !== ''
			? options.responseInstructions.trim()
			: undefined;
	return {
		...(component ? { component } : {}),
		...(responseInstructions ? { responseInstructions } : {}),
		modelOutput: (options.modelOutput as ToolWidgetModelOutputMode | undefined) ?? 'full',
		disabled: false,
	};
}

function enabledAdminToolNames(options: AdminToolsOptions | null): string[] {
	if (!options) return [];
	const names: string[] = [];
	if (options.readFormFields) names.push(ADMIN_READ_FORM_FIELDS_TOOL_NAME);
	if (options.setFormFields) names.push(ADMIN_SET_FORM_FIELDS_TOOL_NAME);
	if (options.readViewContext) names.push(ADMIN_READ_VIEW_CONTEXT_TOOL_NAME);
	if (options.navigate) names.push(ADMIN_NAVIGATE_TOOL_NAME);
	if (options.openPreview) names.push(ADMIN_OPEN_PREVIEW_TOOL_NAME);
	if (options.refreshForm) names.push(ADMIN_REFRESH_FORM_TOOL_NAME);
	if (options.proposeRichText) names.push(ADMIN_RICHTEXT_PROPOSE_TOOL_NAME);
	return names;
}

interface EffectiveWidget {
	component?: string;
	responseInstructions?: string;
	modelOutput: ToolWidgetModelOutputMode;
	disabled: boolean;
	isDefaultWidget: boolean;
}

function buildEffectiveWidgets(args: {
	projectTools: AssistantToolSet | undefined;
	contentToolNames: string[];
	adminToolNames: string[];
	rawWidgets: Record<string, AiToolWidget> | undefined;
}): {
	widgets: Record<string, EffectiveWidget>;
	serverWidgets: Record<string, { responseInstructions?: string; modelOutput: ToolWidgetModelOutputMode }>;
	instructions: string[];
	descriptorWidgets: Record<string, string>;
	disabledToolWidgets: string[];
} {
	const { projectTools, contentToolNames, adminToolNames, rawWidgets } = args;
	const knownTools = new Set<string>([
		...(projectTools ? Object.keys(projectTools) : []),
		...contentToolNames,
		...adminToolNames,
	]);
	const defaultWidgetNames = new Set(
		[...contentToolNames, ...adminToolNames].filter((name) => hasDefaultToolWidget(name)),
	);

	const overrides = new Map<string, NormalizedToolWidget>();
	if (rawWidgets !== undefined) {
		if (!rawWidgets || typeof rawWidgets !== 'object' || Array.isArray(rawWidgets)) {
			fail('toolWidgets debe ser un objeto por nombre de tool');
		}
		for (const [toolName, widget] of Object.entries(rawWidgets)) {
			if (toolName.trim() === '') fail('toolWidgets contiene un nombre de tool vacío');
			if (!knownTools.has(toolName)) {
				if (toolName.startsWith('content_') || toolName.startsWith('admin_')) {
					fail(
						`toolWidgets.${toolName}: la tool built-in no está habilitada en la configuración`,
					);
				}
				fail(
					`toolWidgets.${toolName} no corresponde a ninguna tool configurada en tools ni built-in habilitada`,
				);
			}
			overrides.set(
				toolName,
				normalizeToolWidget(toolName, widget, defaultWidgetNames.has(toolName)),
			);
		}
	}

	const widgets: Record<string, EffectiveWidget> = {};
	const serverWidgets: Record<string, { responseInstructions?: string; modelOutput: ToolWidgetModelOutputMode }> = {};
	const instructions: string[] = [];
	const descriptorWidgets: Record<string, string> = {};
	const disabledToolWidgets: string[] = [];

	const registerTool = (toolName: string, hasDefault: boolean) => {
		const override = overrides.get(toolName);
		if (override?.disabled) {
			widgets[toolName] = { modelOutput: 'full', disabled: true, isDefaultWidget: false };
			disabledToolWidgets.push(toolName);
			return;
		}
		if (!hasDefault && !override) return;
		const defaultInstruction = hasDefault
			? getDefaultWidgetResponseInstructions(toolName)
			: undefined;
		const responseInstructions = override?.responseInstructions ?? defaultInstruction;
		const modelOutput = override?.modelOutput ?? 'full';
		widgets[toolName] = {
			...(override?.component ? { component: override.component } : {}),
			...(responseInstructions ? { responseInstructions } : {}),
			modelOutput,
			disabled: false,
			isDefaultWidget: hasDefault && !override?.component,
		};
		serverWidgets[toolName] = {
			...(responseInstructions ? { responseInstructions } : {}),
			modelOutput,
		};
		if (override?.component) descriptorWidgets[toolName] = override.component;
		if (modelOutput === 'confirmation') {
			// En confirmación el modelo no recibe datos: la regla dura va al
			// final para prevalecer sobre instrucciones custom que pidan datos.
			instructions.push(buildWidgetInstructions(toolName, responseInstructions));
			instructions.push(buildConfirmationInstructions(toolName));
		} else {
			instructions.push(buildWidgetInstructions(toolName, responseInstructions));
		}
	};

	for (const name of contentToolNames) registerTool(name, hasDefaultToolWidget(name));
	for (const name of adminToolNames) registerTool(name, hasDefaultToolWidget(name));
	if (projectTools) {
		for (const name of Object.keys(projectTools)) registerTool(name, false);
	}
	for (const [name, override] of overrides) {
		if (!knownTools.has(name)) continue;
		if (disabledToolWidgets.includes(name)) continue;
		if (contentToolNames.includes(name) || adminToolNames.includes(name)) continue;
		// project tool already registered; if it had no override (impossible in this loop) skip
		void override;
	}
	return { widgets, serverWidgets, instructions, descriptorWidgets, disabledToolWidgets };
}

export function aiPlugin(options: AiPluginOptions = {}): FlexiCmsPlugin {
	return (config: FlexiCmsConfig) => {
		if (options.enabled === false) return config;
		const admin = options.assistants?.admin;
		const site = options.assistants?.site;
		if (site && site.adminTools !== undefined) {
			fail('assistants.site no admite adminTools (solo superficie Admin)');
		}
		// R8.1: sin assistant Admin configurado la IA en campos queda inactiva,
		// pero se valida la forma de la config para no romper el build.
		if (!admin) {
			validateFieldAiShapesWithoutModel(config, options.fieldAi);
			return config;
		}

		// field-ai R1.8/R2.4: valida `fieldAi` y los `ai` de campo y compila el
		// descriptor saneado por campo (lo adjunta a cada objeto de campo).
		const fieldAiRegistry = compileFieldAiConfig({
			config,
			...(options.fieldAi !== undefined ? { fieldAi: options.fieldAi } : {}),
			assistantModel: admin.model,
		});

		const projectTools = admin.tools;
		if (projectTools) {
			for (const name of Object.keys(projectTools)) {
				if (isReservedToolName(name)) {
					fail(
						`El nombre de tool '${name}' está reservado para tools built-in de FlexiCMS (content_* / admin_*)`,
					);
				}
			}
		}

		const adminToolsOptions = resolveAdminToolsOptions(admin.adminTools);
		const adminToolNames = enabledAdminToolNames(adminToolsOptions);

		const contentToolsSet = createContentTools({
			config,
			options: admin.contentTools,
		});
		const contentToolNames = Object.keys(contentToolsSet);

		const effective = buildEffectiveWidgets({
			projectTools,
			contentToolNames,
			adminToolNames,
			rawWidgets: admin.toolWidgets,
		});

		const composedTools: AssistantToolSet = {
			...contentToolsSet,
			...(projectTools ?? {}),
		};
		const wrappedTools = withWidgetModelOutput(
			composedTools,
			effective.serverWidgets as ToolWidgetModelConfigs,
		);

		const widgetInstructions =
			effective.instructions.length > 0 ? effective.instructions.join('\n\n') : undefined;
		const instructions = [admin.instructions, widgetInstructions]
			.filter((part): part is string => typeof part === 'string' && part.trim() !== '')
			.join('\n\n');

		const {
			toolWidgets: _toolWidgets,
			tools: _tools,
			instructions: _instructions,
			contentTools: _contentTools,
			adminTools: _adminTools,
			...chatOptions
		} = admin;

		const resolvedContentOptions = resolveContentToolsOptions(admin.contentTools, config);
		const contentFlowInstructions = Boolean(
			resolvedContentOptions && resolvedContentOptions.flowInstructions && contentToolNames.length > 0,
		);

		const endpoint: Endpoint = {
			path: '/admin/ai/chat',
			method: 'post',
			handler: createChatHandler({
				...chatOptions,
				contentFlowInstructions,
				...(Object.keys(composedTools).length > 0 || wrappedTools
					? { tools: wrappedTools ?? composedTools }
					: {}),
				...(instructions ? { instructions } : {}),
				...(adminToolsOptions
					? {
							getTools: ({ body, context }) => {
								const adminContext: AdminToolHostContext =
									context ??
									sanitizeAdminChatContext((body as { context?: unknown }).context);
								return createAdminTools({
									options: admin.adminTools ?? {},
									context: adminContext,
								});
							},
						}
					: {}),
			}),
		};

		const hasCustomWidgets = Object.keys(effective.descriptorWidgets).length > 0;
		const descriptor: AdminChatDescriptor = {
			apiVersion: AI_API_VERSION,
			endpoint: ADMIN_CHAT_ENDPOINT,
			...(hasCustomWidgets ? { toolWidgets: effective.descriptorWidgets } : {}),
			...(effective.disabledToolWidgets.length > 0
				? { disabledToolWidgets: effective.disabledToolWidgets }
				: {}),
			...(adminToolsOptions
				? { capabilities: { clientTools: true, adminContext: true } }
				: {}),
		};

		const endpoints: Endpoint[] = [...(config.endpoints ?? []), endpoint];
		if (fieldAiRegistry && fieldAiRegistry.allFields.length > 0) {
			endpoints.push({
				path: '/admin/ai/field',
				method: 'post',
				handler: createFieldAiHandler({
					config,
					registry: fieldAiRegistry,
				}),
			});
		}
		return {
			...config,
			admin: {
				...(config.admin ?? {}),
				chat: descriptor,
			},
			endpoints,
		};
	};
}
