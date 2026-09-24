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
export function notFoundError(message = ERROR_MESSAGES.notFound): APIError {
	return new APIError(message, 404);
}

/**
 * Convierte errores lanzados por la Local API en respuestas REST
 * (spec local-api L35): los `ValidationError` se envuelven como
 * `{ errors: items }` con 400; el resto pasa por `handleRestError`
 * (APIError → su status, DB → su status, 500 por defecto).
 */
export async function handleLocalError(args: RestErrorArgs): Promise<Response> {
	if (args.error instanceof ValidationError) {
		return errorResponse(args.error.errors, args.error.status);
	}
	return handleRestError(args);
}