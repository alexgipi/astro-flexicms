declare global {
	namespace App {
		interface Locals {
			/** Usuario autenticado resuelto por el middleware (C5). */
			user?: Record<string, unknown> | null;
			/** Estrategia con la que se autenticó: `local-jwt`, `api-key` o nombre custom (C6). */
			strategy?: string | null;
			/** `sid` de la sesión activa cuando la autenticación fue vía JWT (G1). */
			sid?: string | null;
		}
	}
}

export {};
/// <reference types="astro/client" />
