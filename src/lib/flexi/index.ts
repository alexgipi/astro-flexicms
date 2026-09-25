import type { FlexiCmsConfig } from './types';
import { registerGlobalBlocks } from './blocks-registry';

export { getFlexicms } from '../local-api/instance';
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
	JoinFieldType,
	AdminField,
	FieldHookArgs,
	FieldHooks,
	Collection,
	CollectionAdmin,
	CollectionAuthConfig,
	AuthStrategy,
	AuthStrategyContext,
	AuthStrategyResult,
	CookieAuthConfig,
	VerifyAuthConfig,
	ForgotPasswordAuthConfig,
	LoginWithUsernameConfig,
	Global,
	FlexiCmsConfig,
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
} from '../db';

export { addDataAndFileToRequest, addLocalesToRequestFromData, headersWithCors } from '../api/custom-endpoints';

export function defineConfig(config: FlexiCmsConfig): FlexiCmsConfig {
	registerGlobalBlocks(config.blocks);
	return config;
}
