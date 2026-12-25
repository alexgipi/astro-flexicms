// Setup del proyecto `eval` (spec `specs/ai/evals/` R2.1): carga el `.env` de
// la raíz del workspace y el de `templates/basic` (donde vive
// `AI_GATEWAY_API_KEY` del asistente) sin sobrescribir variables ya presentes
// en el entorno. Sin
// claves, las suites live permanecen en skip (paridad CI).
import { fileURLToPath } from 'node:url';

for (const envFile of ['../.env', '../templates/basic/.env']) {
	try {
		process.loadEnvFile(fileURLToPath(new URL(envFile, import.meta.url)));
	} catch {
		// Sin ese .env — se continúa con el entorno existente.
	}
}
