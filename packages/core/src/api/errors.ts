const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** Mensajes canónicos de Payload (`packages/translations/languages/en`). */
export const ERROR_MESSAGES = {
	forbidden: 'You are not allowed to perform this action.',
	notFound: 'The requested resource was not found.',
	unknown: 'An unknown error occurred.',
} as const;

export interface ApiErrorItem {
	message: string;
	field?: string;
	name?: string;
	data?: Record<string, unknown>;
}

export interface ApiErrorBody {
	errors: ApiErrorItem[];
}

/** Normaliza a la envoltura de error de Payload `{ errors: [{ message }] }`. */
export function errorBody(errors: ApiErrorItem[] | string): ApiErrorBody {
	return { errors: typeof errors === 'string' ? [{ message: errors }] : errors };
}

/** Respuesta de error con la envoltura de Payload (parity total, `formatErrors`). */
export function errorResponse(errors: ApiErrorItem[] | string, status: number): Response {
	return new Response(JSON.stringify(errorBody(errors)), { status, headers: JSON_HEADERS });
}

/** Atajo para un único mensaje de error. */
export function jsonError(message: string, status: number): Response {
	return errorResponse(message, status);
}

/** 403 con el mensaje canónico de Payload (`Forbidden`). */
export function forbiddenResponse(message: string = ERROR_MESSAGES.forbidden): Response {
	return errorResponse(message, 403);
}

/** 404 con el mensaje canónico de Payload (`NotFound`). */
export function notFoundResponse(message: string = ERROR_MESSAGES.notFound): Response {
	return errorResponse(message, 404);
}

/**
 * Error de aplicación con status HTTP (docs/hooks/overview.md § Custom Error
 * Messages). Un hook puede `throw new APIError(...)` para denegar una operación:
 * la capa REST lo formatea como `{ errors: [{ message }] }` y corre `afterError`.
 */
export class APIError extends Error {
	status: number;

	constructor(message: string, status = 400) {
		super(message);
		this.name = 'APIError';
		this.status = status;
	}
}
