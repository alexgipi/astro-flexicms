declare global {
	namespace App {
		interface Locals {
			/** Usuario autenticado resuelto por el middleware (C5). */
			user?: Record<string, unknown> | null;
			/** Estrategia con la que se autenticó: `local-jwt`, `api-key` o nombre custom (C6). */
			strategy?: string | null;
			/** `sid` de la sesión activa cuando la autenticación fue vía JWT (G1). */
			sid?: string | null;
			/** `exp` (segundos Unix) de las claims del JWT activo (spec authentication I1–I3). */
			exp?: number | null;
		}
	}
}

export {};