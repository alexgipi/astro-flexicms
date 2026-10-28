/**
 * R34 — Method override para GET.
 *
 * Permite ejecutar una lectura (`find`, `findByID`, `findGlobal`) con un `POST`
 * cuando el query string es demasiado largo para la URL. Es el equivalente de
 * `X-Payload-HTTP-Method-Override` de Payload, con la cabecera propia de
 * FlexiCMS: `X-Flexicms-HTTP-Method-Override: GET`.
 *
 * Contrato (parity con `docs/rest-api/overview.mdx`):
 * - `application/x-www-form-urlencoded` (o sin body): los parámetros del body
 *   se leen como query string y se aplican sobre el handler `GET`.
 * - `application/json`: solo `findByID` (`POST /api/{col}/{id}`), que lee las
 *   opciones del body bajo la propiedad `data`.
 */

export const METHOD_OVERRIDE_HEADER = 'X-Flexicms-HTTP-Method-Override';

/** ¿La petición pide un `GET` mediante method override? */
export const wantsGetOverride = (request: Request): boolean =>
	(request.headers.get(METHOD_OVERRIDE_HEADER) ?? '').trim().toUpperCase() === 'GET';

const contentType = (request: Request): string =>
	(request.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim();

export const isJsonBody = (request: Request): boolean => contentType(request) === 'application/json';

export const isFormBody = (request: Request): boolean => contentType(request) === 'application/x-www-form-urlencoded';

/**
 * Query string efectiva de la lectura: lo que ya viene en la URL más los
 * parámetros del body form-urlencoded. El body se lee como texto plano, así que
 * el `Request` original sigue intacto para los hooks (`req`).
 */
export async function overrideSearchParams(request: Request, url: URL): Promise<URLSearchParams> {
	const search = new URLSearchParams(url.search);
	if (isFormBody(request)) {
		const raw = await request.text();
		if (raw.trim() !== '') {
			for (const [key, value] of new URLSearchParams(raw)) search.append(key, value);
		}
	}
	return search;
}

/**
 * Opciones de lectura de un body JSON con method override: se leen bajo `data`
 * (como en Payload). Un body que no sea un objeto JSON con `data` devuelve
 * `undefined` para que la ruta decida el error.
 */
export async function overrideJsonOptions(
	request: Request,
): Promise<Record<string, unknown> | 'invalid'> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return 'invalid';
	}
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'invalid';
	const data = (body as { data?: unknown }).data;
	if (data === undefined) return {};
	if (typeof data !== 'object' || data === null || Array.isArray(data)) return 'invalid';
	return data as Record<string, unknown>;
}
