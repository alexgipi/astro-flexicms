import { tool } from 'ai';
import { z } from 'zod';

export interface WeatherResult {
	city: string;
	temperature: number;
	condition: string;
}

/** Tool de ejemplo: devuelve valores fijos hasta conectar un proveedor real. */
export const weatherTool = tool({
	description:
		'Get the current weather for one or more cities. When the user asks about multiple cities, call this tool exactly once with ALL of them in cities; never split the cities across multiple calls.',
	inputSchema: z.object({
		cities: z
			.array(z.string().min(1))
			.min(1)
			.describe('All requested city names. Can contain any number of cities.'),
	}),
	execute: async ({ cities }): Promise<WeatherResult[]> =>
		cities.map((city) => ({
			city,
			temperature: 21,
			condition: 'sunny',
		})),
});
