// Shared setup for integration tests. Keep this file minimal and add
// helpers under __helpers/ instead of global mutable state.

// Carga el `.env` de la raíz del workspace si existe (sin override de las
// variables ya presentes en el entorno). Habilita las corridas live de los
// int specs condicionales (`DATABASE_URL`, `MONGO_URI`); sin archivo, los
// specs siguen en skip (paridad CI).
import { fileURLToPath } from 'node:url';

try {
	process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {
	// Sin .env — las suites condicionales permanecen en skip.
}
