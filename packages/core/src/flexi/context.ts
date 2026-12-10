import type { Collection, Global } from './types';
import type { FlexiCms } from '../local-api/types';

/**
 * Contexto de operación compartido entre todos los hooks de una misma operación
 * (spec hooks/context R1–R2). Mutable y ampliable: `Record<string, unknown>` por
 * defecto; se puede tipar con genéricos o module augmentation cuando se publique
 * el nombre de paquete (`RequestContext` como en `docs/hooks/context.md`).
 */
export interface RequestContext {
	[key: string]: unknown;
}

export type HookContext = RequestContext;

/** Referencia a la instancia global de FlexiCMS (spec local-api L2): `req.flexicms`. */
export type FlexiCmsRef = FlexiCms;

export type OperationName = 'create' | 'read' | 'update' | 'delete' | 'duplicate';

/** Operaciones de auth de colección (docs/hooks/collections.md § Auth-enabled Hooks). */
export type AuthOperationName = 'login' | 'logout' | 'refresh-token' | 'me' | 'forgot-password';

/** Unión de operaciones donde puede correr un hook de colección. */
export type HookOperationName = OperationName | AuthOperationName;

/**
 * `req` expuesto a hooks (spec hooks/context R3): `req.context` y `args.context`
 * deben referirse al mismo objeto durante la operación. `flexicms` es la
 * nomenclatura canónica de FlexiCMS (nunca `payload`).
 */
export interface HookRequest {
	user?: Record<string, unknown> | null;
	flexicms?: FlexiCmsRef;
	context?: HookContext;
	collection?: Collection;
	global?: Global;
	/**
	 * ID de la transacción activa cuando el hook corre dentro de la ventana
	 * transaccional de la operación padre (transactions R2.2): pasar este
	 * `req` a operaciones anidadas (`req.flexicms.create({ req })`) comparte
	 * la transacción. Un hook async **no awaited** no debe propagarlo: el ID
	 * puede estar ya finalizado cuando la llamada async lo use (R2.4) y la
	 * operación anidada fallará con error explícito.
	 */
	transactionID?: string;
	/** Información de la operación actual cuando la capa de operaciones la exponga. */
	[key: string]: unknown;
}

/** Argumentos comunes a cualquier fase de hook (spec hooks/context, tasks Fase 1). */
export interface BaseOperationArgs {
	context?: HookContext;
	req?: HookRequest;
	operation?: HookOperationName;
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
	originalDoc?: Record<string, unknown>;
	previousDoc?: Record<string, unknown>;
	id?: string | number;
}

/**
 * Firma de hooks de colección/global (spec hooks/overview R2): aceptan una
 * función síncrona o asíncrona. Para fases transformadoras (beforeValidate,
 * beforeChange, afterRead, …) el valor devuelto alimenta el siguiente hook.
 */
export type HookFunction<Args extends BaseOperationArgs = BaseOperationArgs> = (
	args: Args,
) => unknown | Promise<unknown>;