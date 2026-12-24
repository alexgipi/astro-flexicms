<script lang="ts">
	import type { ChatToolPart } from '@flexicms/ai-ui';
	import type { WeatherResult } from '../weather';

	let { part }: { part: ChatToolPart } = $props();

	function parseWeatherOutput(output: unknown): WeatherResult[] | null {
		if (!Array.isArray(output)) return null;
		const items: WeatherResult[] = [];
		for (const entry of output) {
			if (!entry || typeof entry !== 'object') return null;
			const candidate = entry as Record<string, unknown>;
			if (
				typeof candidate.city !== 'string' ||
				typeof candidate.temperature !== 'number' ||
				typeof candidate.condition !== 'string'
			) {
				return null;
			}
			items.push({
				city: candidate.city,
				temperature: candidate.temperature,
				condition: candidate.condition,
			});
		}
		return items;
	}

	const items = $derived(parseWeatherOutput(part.output));

	function weatherIcon(condition: string): string {
		switch (condition.toLowerCase()) {
			case 'sunny':
			case 'clear':
				return '☀️';
			case 'partly-cloudy':
				return '⛅';
			case 'cloudy':
				return '☁️';
			case 'rain':
			case 'rainy':
				return '🌧️';
			case 'storm':
			case 'thunderstorm':
				return '⛈️';
			case 'snow':
			case 'snowy':
				return '🌨️';
			default:
				return '🌤️';
		}
	}
</script>

{#if items === null}
	<div class="weather-widget weather-widget--fallback">
		<pre>{typeof part.output === 'string' ? part.output : JSON.stringify(part.output, null, 2)}</pre>
	</div>
{:else if items.length === 0}
	<div class="weather-widget weather-widget--empty">Sin datos del tiempo</div>
{:else if items.length <= 2}
	<div class="weather-widget weather-cards" class:weather-cards--single={items.length === 1}>
		{#each items as item, index (`${item.city}-${index}`)}
			<article class="weather-card">
				<span class="weather-card__icon" aria-hidden="true">{weatherIcon(item.condition)}</span>
				<div class="weather-card__body">
					<div class="weather-card__city">{item.city}</div>
					<div class="weather-card__condition">{item.condition}</div>
				</div>
				<div class="weather-card__temp">{item.temperature}°</div>
			</article>
		{/each}
	</div>
{:else}
	<div class="weather-widget weather-widget__table-wrap">
		<table class="weather-table">
			<thead>
				<tr>
					<th>Ciudad</th>
					<th>Tiempo</th>
					<th>Temp.</th>
				</tr>
			</thead>
			<tbody>
				{#each items as item, index (`${item.city}-${index}`)}
					<tr>
						<td>{item.city}</td>
						<td><span aria-hidden="true">{weatherIcon(item.condition)}</span> {item.condition}</td>
						<td class="weather-table__temp">{item.temperature}°</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	.weather-widget {
		width: 100%;
		min-width: 0;
		color: var(--fc-chat-assistant-bubble-fg, #1f2328);
		font-size: 12px;
		line-height: 1.4;
	}

	.weather-cards {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	.weather-cards--single {
		grid-template-columns: minmax(0, 1fr);
	}

	.weather-card {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		padding: 10px 12px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 10px;
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
	}

	.weather-card__icon {
		flex: 0 0 auto;
		font-size: 22px;
		line-height: 1;
	}

	.weather-card__body {
		flex: 1 1 auto;
		min-width: 0;
	}

	.weather-card__city {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.weather-card__condition {
		color: var(--fc-chat-muted, #59636e);
		font-size: 11px;
	}

	.weather-card__temp {
		flex: 0 0 auto;
		font-size: 18px;
		font-weight: 600;
	}

	.weather-widget__table-wrap {
		overflow-x: auto;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 10px;
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
	}

	.weather-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 11px;
	}

	.weather-table th,
	.weather-table td {
		padding: 5px 8px;
		border-bottom: 1px solid var(--fc-chat-border, #ddd);
		text-align: start;
		white-space: nowrap;
	}

	.weather-table th {
		color: var(--fc-chat-muted, #59636e);
		font-size: 10px;
		font-weight: 600;
		text-transform: uppercase;
	}

	.weather-table tbody tr:last-child td {
		border-bottom: none;
	}

	.weather-table__temp {
		font-weight: 600;
		text-align: end;
	}

	.weather-widget--fallback,
	.weather-widget--empty {
		padding: 8px 10px;
		border: 1px solid var(--fc-chat-border, #ddd);
		border-radius: 10px;
		background: var(--fc-chat-assistant-bubble-bg, #f6f8fa);
		color: var(--fc-chat-muted, #59636e);
	}

	.weather-widget--fallback pre {
		margin: 0;
		overflow-x: auto;
		font-family: var(--fc-chat-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 11px;
	}
</style>
