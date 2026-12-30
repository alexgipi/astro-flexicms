/**
 * Consulta de dist-tags del registry npm (D2) con fetcher inyectable para
 * tests. Solo se consulta `@flexicms/core` (lockstep: todos los paquetes
 * comparten versión y dist-tag).
 */

/** Fetcher de dist-tags inyectable (tests). */
export type DistTagsFetcher = (packageName: string) => Promise<Record<string, string>>;

/** Fetcher real contra el registry npm público. */
export const npmDistTagsFetcher: DistTagsFetcher = async (packageName) => {
	const url = `https://registry.npmjs.org/-/package/${packageName.replace('/', '%2f')}/dist-tags`;
	let response: Response;
	try {
		response = await fetch(url, {
			headers: { accept: 'application/json' },
			signal: AbortSignal.timeout(15_000),
		});
	} catch (error) {
		throw new Error(
			`No se pudo consultar el registry npm (${url}): ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	if (!response.ok) {
		throw new Error(`El registry npm respondió ${response.status} para ${packageName}`);
	}
	return (await response.json()) as Record<string, string>;
};

/**
 * D2 — resuelve la versión concreta de un canal (`beta`, `latest` o custom)
 * vía los dist-tags de `@flexicms/core`. La versión resultante debe tener
 * entrada en el manifiesto de compatibilidad (M4, validado por el llamador).
 */
export async function resolveChannelVersion(
	channel: string,
	fetchDistTags: DistTagsFetcher,
): Promise<string> {
	const tags = await fetchDistTags('@flexicms/core');
	const version = tags[channel];
	if (!version) {
		const available = Object.keys(tags).join(', ');
		throw new Error(
			`El dist-tag "${channel}" no existe en @flexicms/core (disponibles: ${available.length > 0 ? available : 'ninguno'})`,
		);
	}
	return version;
}
