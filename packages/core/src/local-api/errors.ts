import { APIError, ERROR_MESSAGES, errorResponse } from '../api/errors';
import { handleRestError, type RestErrorArgs } from '../api/after-error';

export { APIError };
export { ERROR_MESSAGES };

export interface LocalValidationErrorItem {
	field: string;
	message: string;
}

/**
 * Error de validación de create/update (spec local-api L35): lleva los errores
 * por campo `[{ field, message }]`. La capa REST los envuelve como
 * `{ errors: items }` con status 400 (`handleLocalError`).
 */
export class ValidationError extends APIError {
	errors: LocalValidationErrorItem[];

	constructor(errors: LocalValidationErrorItem[], message = 'Validation error') {
		super(message, 400);
		this.name = 'ValidationError';
		this.errors = errors;
	}
}

/** Error 403 con el mensaje canónico de REST (`ERROR_MESSAGES.forbidden`). */
export function forbiddenError(message = ERROR_MESSAGES.forbidden): APIError {
	return new APIError(message, 403);
}

/** Error 404 con el mensaje canónico de REST (`ERROR_MESSAGES.notFound`). */
export function notFoundError(message: string = ERROR_MESSAGES.notFound): APIError {
	return new APIError(message, 404);
}

/**
 * Convierte errores lanzados por la Local API en respuestas REST
 * (spec local-api L35): los `ValidationError` se envuelven como
 * `{ errors: items }` con 400; el resto pasa por `handleRestError`
 * (APIError → su status, DB → su status, 500 por defecto).
 */
export async function handleLocalError(args: RestErrorArgs): Promise<Response> {
	if (isValidationErrorInstance(args.error)) {
		const validationError = args.error as ValidationError & APIError;
		return errorResponse(validationError.errors, validationError.status);
	}
	return handleRestError(args);
}

/**
 * Vite SSR puede evaluar el paquete en dos grafos distintos (hooks declarados en
 * la config vs. capa REST de los endpoints): `instanceof` no cruza esa frontera
 * y degradaría la `ValidationError` de un hook a un 500 genérico sin los
 * mensajes por campo. Se identifica por marca (`name`) + shape (`errors`).
 */
function isValidationErrorInstance(error: unknown): boolean {
	if (error instanceof ValidationError) return true;
	return error instanceof Error
		&& error.name === 'ValidationError'
		&& Array.isArray((error as { errors?: unknown[] }).errors);
}