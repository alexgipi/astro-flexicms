import type { FlexiCmsConfig, FlexiCmsConfigInput, FlexiCmsPluginConfig } from './types';
import { registerGlobalBlocks } from './blocks-registry';

export { generateKeyBetween, generateNKeysBetween, getJoinOrderFieldName, ORDERABLE_DIGITS } from '../orderable';

export { getFlexicms } from '../local-api/instance';
export { getDefaultCollectionLabels, resolveConfiguredLabel, resolveCollectionLabels } from './labels';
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
	CollectionLabels,
	JoinFieldType,
	AdminField,
	FieldHookArgs,
	FieldHooks,
	Collection,
	CollectionVersions,
	CollectionVersionsOptions,
	CollectionAdmin,
	CollectionAdminPagination,
	AdminNavigationOptions,
	CollectionAuthConfig,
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
	FlexiCmsConfig,
	FlexiCmsConfigInput,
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

export function defineConfig(config: FlexiCmsConfigInput): FlexiCmsConfig {
	if (!Object.prototype.hasOwnProperty.call(config, 'plugins')) {
		registerGlobalBlocks(config.blocks);
		return config;
	}

	const { plugins = [], ...baseConfig } = config;
	const effectiveConfig = plugins.reduce<FlexiCmsPluginConfig>(
		(accumulated, plugin) => plugin(accumulated),
		baseConfig,
	);

	// Registrar únicamente después de una composición completa: un plugin que falle
	// no debe dejar un registro global de bloques procedente de una config parcial.
	registerGlobalBlocks(effectiveConfig.blocks);
	return effectiveConfig;
}
