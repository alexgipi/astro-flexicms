import type { Collection, FlexiCmsPlugin, Global, Endpoint, FlexiCmsRequest, TaskConfig } from '@flexicms/core/flexi/types';
import {
	AI_API_VERSION,
	AI_DEFAULTS,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	assertToolScopeCompatibility,
	isZodSchema,
	normalizeAiEndpoint,
	resolveAiLimits,
	validateToolDescription,
	validateToolName,
	validateToolScope,
	type AdminChatDescriptor,
	type AiAdminUiOptions,
	type AiAssistantLimits,
	type AiAssistantSurface,
	type AiConfiguredTool,
	type AiHistoryOptions,
	type LanguageModel,
} from '@flexicms/ai';
import {
	AI_CONVERSATIONS_TABLE,
	AI_MESSAGES_TABLE,
	AiHistoryError,
	aiHistoryCollections,
	appendAiHistoryTurn,
	createChatHandler,
	deleteAiConversation,
	deleteAiHistoryForUser,
	getAiConversationHistory,
	listAiConversations,
	loadAiConversationMessagesForChat,
	pruneAiHistory,
	type ChatHandler,
} from '@flexicms/ai/server';

export interface AiAdminAssistantOptions {
	model: LanguageModel;
	instructions?: string;
	tools?: AiConfiguredTool[];
	limits?: AiAssistantLimits;
	history?: AiHistoryOptions;
	ui?: AiAdminUiOptions;
}

export interface AiSiteAssistantOptions {
	model: LanguageModel;
	instructions?: string;
	tools?: AiConfiguredTool[];
	limits?: AiAssistantLimits;
	history?: AiHistoryOptions;
	/** Ruta bajo `/api` (default `/api/ai/chat`). */
	endpoint?: string;
}

export interface AiPluginOptions {
	enabled?: boolean;
	assistants?: {
		admin?: AiAdminAssistantOptions;
		site?: AiSiteAssistantOptions;
	};
}

export const ADMIN_CHAT_ENDPOINT = '/api/admin/ai/chat';
export const SITE_CHAT_ENDPOINT = '/api/ai/chat';
export const ADMIN_HISTORY_ENDPOINT = '/api/admin/ai/conversations';
export const SITE_HISTORY_ENDPOINT = '/api/ai/conversations';
export const AI_HISTORY_CLEANUP_TASK = 'flexicms_ai_history_cleanup';
export const AI_HISTORY_CLEANUP_CRON = '0 3 * * *';

function fail(message: string): never {
	throw new Error(`[flexicms:plugin-ai] ${message}`);
}

function withPluginPrefix(error: unknown): never {
	const message = error instanceof Error ? error.message : String(error);
	throw new Error(message.replace(/^\[flexicms:ai\]\s*/, '[flexicms:plugin-ai] '));
}

function validateAssistantCommon(name: string, assistant: unknown): void {
	if (!assistant || typeof assistant !== 'object' || Array.isArray(assistant)) {
		fail(`assistants.${name} debe ser un objeto`);
	}
	const config = assistant as Record<string, unknown>;
	if (config.model === undefined || config.model === null) {
		fail(`assistants.${name}.model es obligatorio`);
	}
	if (config.instructions !== undefined && typeof config.instructions !== 'string') {
		fail(`assistants.${name}.instructions debe ser string`);
	}
	try {
		resolveAiLimits(config.limits as AiAssistantLimits | undefined);
	} catch (error) {
		withPluginPrefix(error);
	}
	validateHistory(name, config.history);
	validateTools(name, config.tools as unknown);
}

function validateHistory(name: string, history: unknown): void {
	if (history === undefined) return;
	if (!history || typeof history !== 'object' || Array.isArray(history)) {
		fail(`assistants.${name}.history debe ser un objeto`);
	}
	const value = history as Record<string, unknown>;
	if (value.enabled !== undefined && typeof value.enabled !== 'boolean') {
		fail(`assistants.${name}.history.enabled debe ser boolean`);
	}
	if (value.retentionDays !== undefined) {
		if (
			typeof value.retentionDays !== 'number' ||
			!Number.isInteger(value.retentionDays) ||
			value.retentionDays <= 0
		) {
			fail(`assistants.${name}.history.retentionDays debe ser un entero positivo`);
		}
	}
	if (value.visibility !== undefined && value.visibility !== 'own') {
		fail(`assistants.${name}.history.visibility solo admite 'own'`);
	}
}

function validateTools(name: string, tools: unknown): void {
	if (tools === undefined) return;
	if (!Array.isArray(tools)) fail(`assistants.${name}.tools debe ser una lista`);
	const seen = new Set<string>();
	for (const tool of tools) {
		if (!tool || typeof tool !== 'object') {
			fail(`assistants.${name}.tools contiene una tool inválida`);
		}
		const candidate = tool as Record<string, unknown>;
		let toolName: string;
		let scope: AiAssistantSurface;
		try {
			toolName = validateToolName(candidate.name);
			validateToolDescription(candidate.description);
			if (!isZodSchema(candidate.input)) {
				fail(`La tool '${toolName}' debe incluir un schema Zod en input`);
			}
			scope = validateToolScope(candidate.scope);
			if (scope !== name) {
				assertToolScopeCompatibility({ name: toolName, scope }, name as AiAssistantSurface);
			}
		} catch (error) {
			withPluginPrefix(error);
		}
		if (seen.has(toolName)) fail(`Tool repetida en assistants.${name}: '${toolName}'`);
		if (toolName === ADMIN_SET_FORM_FIELDS_TOOL_NAME) {
			fail(`El nombre '${toolName}' está reservado para la tool built-in de FlexiCMS`);
		}
		if (candidate.kind !== 'client' && candidate.kind !== 'server') {
			fail(`La tool '${toolName}' debe definirse con defineTool o defineClientTool`);
		}
		if (candidate.kind === 'server' && typeof candidate.toSdkTool !== 'function') {
			fail(`La tool de servidor '${toolName}' debe definirse con defineTool`);
		}
		seen.add(toolName);
	}
}

function validateAdminUi(ui: unknown): void {
	if (ui === undefined) return;
	if (!ui || typeof ui !== 'object' || Array.isArray(ui)) {
		fail('assistants.admin.ui debe ser un objeto');
	}
	const value = ui as Record<string, unknown>;
	if (value.enabled !== undefined && typeof value.enabled !== 'boolean') {
		fail('assistants.admin.ui.enabled debe ser boolean');
	}
	if (
		value.suggestions !== undefined &&
		(!Array.isArray(value.suggestions) ||
			value.suggestions.some((item) => typeof item !== 'string'))
	) {
		fail('assistants.admin.ui.suggestions debe ser una lista de strings');
	}
}

function validateSiteEndpoint(endpoint: unknown): string {
	const raw = endpoint === undefined ? SITE_CHAT_ENDPOINT : endpoint;
	if (typeof raw !== 'string') fail('assistants.site.endpoint debe ser string');
	let normalized: string;
	try {
		normalized = normalizeAiEndpoint(raw, 'assistants.site.endpoint');
	} catch (error) {
		withPluginPrefix(error);
	}
	if (!normalized.startsWith('/api/')) {
		fail("assistants.site.endpoint debe empezar por '/api/'");
	}
	return normalized;
}

function validateOptions(options: AiPluginOptions): {
	admin?: AiAdminAssistantOptions;
	site?: AiSiteAssistantOptions;
	siteEndpoint?: string;
} {
	if (!options || typeof options !== 'object' || Array.isArray(options)) {
		fail('aiPlugin requiere un objeto de opciones');
	}
	if (options.enabled !== undefined && typeof options.enabled !== 'boolean') {
		fail('enabled debe ser boolean');
	}
	const assistants = options.assistants;
	if (assistants === undefined) {
		if (options.enabled === true) fail('enabled: true requiere al menos un asistente');
		return {};
	}
	if (!assistants || typeof assistants !== 'object' || Array.isArray(assistants)) {
		fail('assistants debe ser un objeto');
	}
	const admin = assistants.admin;
	const site = assistants.site;
	if (admin === undefined && site === undefined) {
		if (options.enabled === true) fail('enabled: true requiere al menos un asistente');
		return {};
	}
	if (admin !== undefined) {
		validateAssistantCommon('admin', admin);
		validateAdminUi(admin.ui);
	}
	if (site !== undefined) {
		validateAssistantCommon('site', site);
	}
	const siteEndpoint = site !== undefined ? validateSiteEndpoint(site.endpoint) : undefined;
	return { admin, site, siteEndpoint };
}

/**
 * Valida la forma de las opciones de `aiPlugin` con prefijo del paquete.
 * (R3.5) Lanza el primer error encontrado; útil para tests/DX.
 */
export function validateAiPluginOptions(options: AiPluginOptions): void {
	validateOptions(options);
}

function toConfigPath(publicEndpoint: string): string {
	// Los endpoints de `config.endpoints` viven bajo `/api`; `normalizeAiEndpoint`
	// valida la ruta pública completa.
	if (!publicEndpoint.startsWith('/api/')) fail(`endpoint inválido: ${publicEndpoint}`);
	return publicEndpoint.slice('/api'.length);
}

function routesOverlap(left: string, right: string): boolean {
	const leftParts = left.split('/').filter(Boolean);
	const rightParts = right.split('/').filter(Boolean);
	if (leftParts.length !== rightParts.length) return false;
	return leftParts.every(
		(part, index) => part.startsWith(':') || rightParts[index].startsWith(':') || part === rightParts[index],
	);
}

function assertNoEndpointCollisions(
	config: Parameters<FlexiCmsPlugin>[0],
	additions: Endpoint[],
): void {
	const existing: Array<{ method: string; path: string }> = (config.endpoints ?? []).map(
		({ method, path }) => ({ method, path }),
	);
	for (const collection of config.collections as Collection[]) {
		for (const endpoint of collection.endpoints ?? []) {
			existing.push({ method: endpoint.method, path: `/${collection.slug}${endpoint.path}` });
		}
	}
	for (const global of (config.globals ?? []) as Global[]) {
		for (const endpoint of global.endpoints ?? []) {
			existing.push({ method: endpoint.method, path: `/globals/${global.slug}${endpoint.path}` });
		}
	}
	const accepted = [...existing];
	for (const addition of additions) {
		const conflict = accepted.find(
			(candidate) => candidate.method === addition.method && routesOverlap(candidate.path, addition.path),
		);
		if (conflict) {
			fail(`Colisión de endpoint ${addition.method.toUpperCase()} ${addition.path}`);
		}
		accepted.push(addition);
	}
}

function historyJsonError(message: string, status: number): Response {
	return Response.json(
		{ errors: [{ message }] },
		{ status, headers: { 'Cache-Control': 'no-store' } },
	);
}

function isAllowedHistoryOrigin(req: FlexiCmsRequest): boolean {
	const origin = req.headers.get('origin');
	if (!origin) return true;
	try {
		if (origin === new URL(req.url).origin) return true;
	} catch {
		return false;
	}
	return Array.isArray(req.config?.cors) && req.config.cors.includes(origin);
}

function resolveHistoryDb(req: FlexiCmsRequest) {
	return req.flexicms.db;
}

function historyEndpoint(
	surface: AiAssistantSurface,
	action: 'list' | 'get' | 'delete',
): Endpoint['handler'] {
	return async (req: FlexiCmsRequest) => {
		const user = req.user ?? null;
		if (!user) return historyJsonError('Unauthorized', 401);
		const userId = String(user.id ?? '');
		if (!userId) return historyJsonError('Unauthorized', 401);
		const db = resolveHistoryDb(req);
		if (action === 'list') {
			const docs = await listAiConversations(db, {
				userId,
				assistant: surface,
				surface,
			});
			return Response.json(
				{ docs },
				{ headers: { 'Cache-Control': 'no-store' } },
			);
		}
		const conversationId = req.routeParams?.id;
		if (!conversationId) return historyJsonError('Not found', 404);
		if (action === 'delete') {
			if (!isAllowedHistoryOrigin(req)) return historyJsonError('Forbidden', 403);
			const deleted = await deleteAiConversation(db, {
				conversationId,
				userId,
				assistant: surface,
			});
			if (!deleted) return historyJsonError('Not found', 404);
			return Response.json(
				{ deleted: true },
				{ headers: { 'Cache-Control': 'no-store' } },
			);
		}
		try {
			const history = await getAiConversationHistory(db, {
				conversationId,
				userId,
				assistant: surface,
				surface,
			});
			return Response.json(history, {
				headers: { 'Cache-Control': 'no-store' },
			});
		} catch (error) {
			if (error instanceof AiHistoryError) {
				return historyJsonError(error.message, error.status);
			}
			return historyJsonError('Not found', 404);
		}
	};
}

function historyEndpointsFor(surface: AiAssistantSurface): Endpoint[] {
	const base = surface === 'admin' ? ADMIN_HISTORY_ENDPOINT : SITE_HISTORY_ENDPOINT;
	return [
		{
			path: toConfigPath(base),
			method: 'get',
			handler: historyEndpoint(surface, 'list'),
			custom: { plugin: 'ai', surface, history: 'list' },
		},
		{
			path: `${toConfigPath(base)}/:id`,
			method: 'get',
			handler: historyEndpoint(surface, 'get'),
			custom: { plugin: 'ai', surface, history: 'get' },
		},
		{
			path: `${toConfigPath(base)}/:id`,
			method: 'delete',
			handler: historyEndpoint(surface, 'delete'),
			custom: { plugin: 'ai', surface, history: 'delete' },
		},
	];
}

function buildAssistantHandler(args: {
	surface: AiAssistantSurface;
	assistant: AiAdminAssistantOptions | AiSiteAssistantOptions;
	historyEnabled: boolean;
}): ChatHandler {
	const { surface, assistant, historyEnabled } = args;
	const history = assistant.history;
	return createChatHandler({
		surface,
		model: assistant.model,
		instructions: assistant.instructions,
		tools: assistant.tools,
		limits: assistant.limits,
		history,
		...(historyEnabled
			? {
					loadHistory: async ({ req, user, conversationId }) => {
						const userId = String(user.id ?? '');
						if (!userId) throw new AiHistoryError('Unauthorized', 403);
						return loadAiConversationMessagesForChat(req.flexicms.db, {
							conversationId,
							userId,
							assistant: surface,
						});
					},
					onEnd: async (event) => {
						if (event.isAborted || event.isCancelled) return;
						const conversationId = event.conversationId;
						if (!conversationId) return;
						const userId = String(event.user.id ?? '');
						if (!userId) return;
						const responseParts = (event.responseMessage as { parts?: unknown })?.parts;
						if (!Array.isArray(responseParts) || responseParts.length === 0) return;
						const turnMessages = [
							...event.newMessages.map((message) => ({
								role: message.role,
								parts: message.parts,
							})),
							{ role: event.responseMessage.role, parts: event.responseMessage.parts },
						];
						if (turnMessages.length === 0) return;
						await appendAiHistoryTurn(event.req.flexicms.db, {
							conversationId,
							assistant: surface,
							surface,
							userId,
							...(event.context ? { context: { ...event.context } } : {}),
							messages: turnMessages,
						});
					},
				}
			: {}),
	});
}

/**
 * Plugin de configuración opt-in (R2.3/R3): valida opciones, escribe el
 * descriptor serializable `admin.chat` y registra los endpoints de chat.
 * No incluye componentes Svelte.
 */
export function aiPlugin(options: AiPluginOptions = {}): FlexiCmsPlugin {
	return (config) => {
		if (options?.enabled === false) return config;
		const validated = validateOptions(options);
		const { admin, site, siteEndpoint } = validated;
		if (!admin && !site) return config;

		const additions: Endpoint[] = [];
		const adminHistoryEnabled = admin?.history?.enabled === true;
		const siteHistoryEnabled = site?.history?.enabled === true;
		const historyEnabled = adminHistoryEnabled || siteHistoryEnabled;

		if (admin) {
			additions.push({
				path: toConfigPath(ADMIN_CHAT_ENDPOINT),
				method: 'post',
				handler: buildAssistantHandler({
					surface: 'admin',
					assistant: admin,
					historyEnabled: adminHistoryEnabled,
				}),
				custom: { plugin: 'ai', surface: 'admin' },
			});
			if (adminHistoryEnabled) additions.push(...historyEndpointsFor('admin'));
		}

		if (site && siteEndpoint) {
			additions.push({
				path: toConfigPath(siteEndpoint),
				method: 'post',
				handler: buildAssistantHandler({
					surface: 'site',
					assistant: site,
					historyEnabled: siteHistoryEnabled,
				}),
				custom: { plugin: 'ai', surface: 'site' },
			});
			if (siteHistoryEnabled) additions.push(...historyEndpointsFor('site'));
		}

		assertNoEndpointCollisions(config, additions);

		let collections = config.collections;
		let jobs = config.jobs;
		if (historyEnabled) {
			const internalSlugs = new Set([AI_CONVERSATIONS_TABLE, AI_MESSAGES_TABLE]);
			const collision = config.collections.find((collection) => internalSlugs.has(collection.slug));
			if (collision) {
				fail(`La colección '${collision.slug}' está reservada para el historial de IA`);
			}
			collections = [...config.collections, ...aiHistoryCollections()];

			const existingJobs = config.jobs ?? {};
			const existingTasks = existingJobs.tasks ?? [];
			if (existingTasks.some((task) => task.slug === AI_HISTORY_CLEANUP_TASK)) {
				fail(`El task '${AI_HISTORY_CLEANUP_TASK}' está reservado por plugin-ai`);
			}
			const retentionByAssistant: Record<string, number> = {};
			if (adminHistoryEnabled) {
				retentionByAssistant.admin =
					admin?.history?.retentionDays ?? AI_DEFAULTS.historyRetentionDays;
			}
			if (siteHistoryEnabled) {
				retentionByAssistant.site =
					site?.history?.retentionDays ?? AI_DEFAULTS.historyRetentionDays;
			}
			const cleanupTask: TaskConfig = {
				slug: AI_HISTORY_CLEANUP_TASK,
				label: 'Prune AI chat history',
				handler: async ({ req }) => {
					const db = req.flexicms?.db ?? config.db;
					const result = await pruneAiHistory(db, {
						retentionByAssistant,
					});
					return { output: result };
				},
				schedule: [{ cron: AI_HISTORY_CLEANUP_CRON, queue: 'default' }],
			};
			jobs = { ...existingJobs, tasks: [...existingTasks, cleanupTask] };

			// R9.6: al eliminar el usuario admin se borran sus conversaciones.
			const adminUserSlug = config.admin?.user;
			if (adminUserSlug) {
				collections = collections.map((collection) => {
					if (collection.slug !== adminUserSlug) return collection;
					const existingHooks = collection.hooks?.afterDelete ?? [];
					const afterDelete = async (args: { id?: unknown }) => {
						if (args.id === undefined || args.id === null) return;
						await deleteAiHistoryForUser(config.db, {
							userId: String(args.id),
						});
					};
					return {
						...collection,
						hooks: {
							...collection.hooks,
							afterDelete: [...existingHooks, afterDelete as never],
						},
					};
				});
			}
		}

		const adminUiEnabled = admin !== undefined && admin.ui?.enabled !== false;
		const descriptor: AdminChatDescriptor | undefined = adminUiEnabled
			? {
					apiVersion: AI_API_VERSION,
					endpoint: ADMIN_CHAT_ENDPOINT,
					...(admin.ui?.suggestions && admin.ui.suggestions.length > 0
						? { suggestions: admin.ui.suggestions }
						: {}),
				}
			: undefined;

		return {
			...config,
			...(collections !== config.collections ? { collections } : {}),
			...(jobs !== config.jobs ? { jobs } : {}),
			admin: descriptor
				? { ...(config.admin ?? {}), chat: descriptor }
				: config.admin,
			endpoints: [...(config.endpoints ?? []), ...additions],
		};
	};
}

