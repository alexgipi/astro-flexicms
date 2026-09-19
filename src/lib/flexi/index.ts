import type { FlexiCmsConfig } from './types';
import { registerGlobalBlocks } from './blocks-registry';

export type {
	FieldType,
	CollectionField,
	Field,
	FieldBase,
	AdminField,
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
} from './types';

export function defineConfig(config: FlexiCmsConfig): FlexiCmsConfig {
	registerGlobalBlocks(config.blocks);
	return config;
}
