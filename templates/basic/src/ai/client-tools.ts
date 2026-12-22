import { z } from 'zod';
import { defineClientTool } from '@flexicms/ai';

/**
 * Ejemplo de client tool isomorphic (R4.4/F6): el servidor la anuncia al
 * modelo y el handler del navegador aplica el cambio visual. La misma
 * definición puede registrar handlers distintos por host/superficie.
 */
export const setThemeColorsTool = defineClientTool({
	name: 'set_theme_colors',
	description: 'Set the visual primary accent color of the current page (CSS custom property --site-primary).',
	input: z.object({
		primary: z.string().min(1).describe('CSS color value, e.g. "#2c67c5"'),
	}),
	scope: 'site',
});
