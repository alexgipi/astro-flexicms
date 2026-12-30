import type { FlexiCmsConfig, FlexiCmsConfigInput, FlexiCmsPluginConfig } from './types';
import { missingAdapterMethods } from '@flexicms/db/capabilities';
import { registerGlobalBlocks } from './blocks-registry';

export { generateKeyBetween, generateNKeysBetween, getJoinOrderFieldName, ORDERABLE_DIGITS } from '../orderable';

export { getFlexicms } from '../local-api/instance';
export { resolvePreviewHref, resolvePreviewUrl } from './preview';
export type { PreviewUrlResult, ResolvePreviewUrlArgs } from './preview';
export { resolveLivePreviewUrl } from './live-preview';
export type { LivePreviewUrlResult, ResolveLivePreviewUrlArgs } from './live-preview';
export type {
	LivePreviewBreakpoint,
	LivePreviewConfig,
	LivePreviewEntityConfig,
	LivePreviewUrlFunction,
	LivePreviewUrlOptions,
} from './types';
export {
	defaultFieldSingular,
	formatFieldLabel,
	getDefaultCollectionLabels,
	resolveConfiguredLabel,
	resolveFieldLabel,
	resolveCollectionLabels,
} from './labels';
export type { ResolveFieldLabelArgs } from './labels';
export type { FlexiCms } from '../local-api/types';

export type {
	RequestContext,
	HookContext,
	HookRequest,
	FlexiCmsRef,
	OperationName,
	AuthOperationName,
	HookOperationName,
	BaseOperationArgs,
	HookFunction,
} from './context';
export type {
	FieldType,
	CollectionField,
	Field,
	FieldBase,
	ConfiguredLabel,
	FieldLabelFunction,
	CollectionLabels,
	JoinFieldType,
	AdminField,
	AdminConfig,
	AdminAutoLoginConfig,
	FieldHookArgs,
	FieldHooks,
	Collection,
	CollectionVersions,
	CollectionVersionsOptions,
	LockDocumentsConfig,
	CollectionAdmin,
	CollectionAdminPagination,
	AdminNavigationOptions,
	PreviewFunction,
	PreviewOptions,
	CollectionAuthConfig,
	PasswordHashingAlgorithm,
	PasswordHashingConfig,
	BcryptPasswordHashingOptions,
	Argon2idPasswordHashingOptions,
	ScryptPasswordHashingOptions,
	AuthStrategy,
	AuthStrategyContext,
	AuthStrategyResult,
	CookieAuthConfig,
	VerifyAuthConfig,
	ForgotPasswordAuthConfig,
	LoginWithUsernameConfig,
	Global,
	GlobalVersions,
	GlobalVersionsOptions,
	VersionsAutosaveOptions,
	VersionsDraftsOptions,
	LocalizationConfig,
	LocaleConfig,
	LocaleInput,
	FlexiCmsConfig,
	FlexiCmsConfigInput,
	TypeScriptConfig,
	TypeScriptJsonSchema,
	TypeScriptSchemaMutator,
	GeneratedTypes,
	GeneratedTypesConfig,
	GeneratedCollections,
	GeneratedGlobals,
	CollectionSlug,
	GlobalSlug,
	JobsConfig,
	TaskConfig,
	TaskHandler,
	TaskHandlerArgs,
	WorkflowConfig,
	WorkflowHandler,
	WorkflowHandlerArgs,
	TaskInvoker,
	TaskInvokers,
	InlineTaskInvoker,
	TaskInvokerRegistry,
	DefaultJobsCollection,
	ScheduleConfig,
	ConcurrencyConfig,
	TaskConcurrencyConfig,
	JobCancelledError,
	FlexiCmsPlugin,
	FlexiCmsPluginConfig,
	UIFieldLink,
	EmailAdapter,
	EmailMessage,
	EmailAttachment,
	ImageSizeFit,
	UploadConfig,
	UploadFileInput,
	UploadGlobalLimits,
	UploadReadResult,
	UploadStorageAdapter,
	DatabaseAdapter,
	ListOptions,
	Operator,
	PopulateType,
	SelectType,
	Where,
	AccessReturn,
	AccessRequest,
	AccessArgs,
	AccessFunction,
	CollectionAccess,
	GlobalAccess,
	FieldAccess,
	Block,
	BlockConfig,
	BlockAdminOptions,
	FilterOptionsFunction,
	AfterErrorHookArgs,
	AfterErrorHook,
	RootHooks,
	CollectionHookArgs,
	CollectionAuthHookArgs,
	CollectionHooks,
	GlobalHookArgs,
	GlobalHooks,
	CustomEndpointMethod,
	Endpoint,
	FlexiCmsRequest,
} from './types';

export type {
	GeoPoint,
	GeoCenter,
	GeoJsonGeometry,
	GeoJsonPoint,
	GeoJsonLineString,
	GeoJsonPolygon,
	NearOperand,
	NearSort,
	GeoBounds,
	GeoCandidate,
} from '@flexicms/db';

export { addDataAndFileToRequest, addLocalesToRequestFromData, headersWithCors } from '../api/custom-endpoints';

export { defineTask, defineWorkflow } from '../jobs/define';
export type {
	FieldsToTS,
	FieldValue,
	TaskInputFrom,
	TaskOutputFrom,
} from '../jobs/schema-types';
export type { JobDoc, JobLogEntry, QueueJobOptions } from '../jobs/types';

/**
 * adapter-interface R1.1/R3.1: sin los métodos obligatorios el adapter no es
 * conforme y el registro falla con error explícito.
 */
function assertConformingAdapter(config: FlexiCmsConfigInput | FlexiCmsPluginConfig): void {
	const missing = missingAdapterMethods(config.db);
	if (missing.length > 0) {
		throw new Error(
			`db: adaptador no conforme al contrato DatabaseAdapter (specs/database/adapter-interface/ R1.1) — faltan métodos obligatorios: ${missing.join(', ')}`,
		);
	}
}

export function defineConfig(config: FlexiCmsConfigInput): FlexiCmsConfig {
	if (!Object.prototype.hasOwnProperty.call(config, 'plugins')) {
		assertConformingAdapter(config);
		registerGlobalBlocks(config.blocks);
		return config;
	}

	const { plugins = [], ...baseConfig } = config;
	const effectiveConfig = plugins.reduce<FlexiCmsPluginConfig>(
		(accumulated, plugin) => plugin(accumulated),
		baseConfig,
	);

	// La validación va tras la composición completa: un plugin puede
	// sustituir el adapter.
	assertConformingAdapter(effectiveConfig);

	// Registrar únicamente después de una composición completa: un plugin que falle
	// no debe dejar un registro global de bloques procedente de una config parcial.
	registerGlobalBlocks(effectiveConfig.blocks);
	return effectiveConfig;
}
