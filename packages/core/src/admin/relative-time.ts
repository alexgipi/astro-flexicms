/**
 * Formatea una fecha como tiempo relativo localizado ("5 days ago",
 * "hace 5 días"). Se comparte entre las vistas de documento de colección y
 * global para que el último guardado se muestre igual en ambas.
 */
export function formatRelativeTime(
	value: string | number | Date | null | undefined,
	language: string,
	now: Date | number = Date.now(),
): string {
	if (value === null || value === undefined || value === '') return '';
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return '';
	const nowMs = now instanceof Date ? now.getTime() : now;
	const diffSeconds = (date.getTime() - nowMs) / 1000;
	const absSeconds = Math.abs(diffSeconds);

	let unit: Intl.RelativeTimeFormatUnit = 'second';
	let amount = Math.round(diffSeconds);

	if (absSeconds >= 365 * 24 * 60 * 60) {
		unit = 'year';
		amount = Math.trunc(diffSeconds / (365 * 24 * 60 * 60));
	} else if (absSeconds >= 30 * 24 * 60 * 60) {
		unit = 'month';
		amount = Math.trunc(diffSeconds / (30 * 24 * 60 * 60));
	} else if (absSeconds >= 24 * 60 * 60) {
		unit = 'day';
		amount = Math.trunc(diffSeconds / (24 * 60 * 60));
	} else if (absSeconds >= 60 * 60) {
		unit = 'hour';
		amount = Math.trunc(diffSeconds / (60 * 60));
	} else if (absSeconds >= 60) {
		unit = 'minute';
		amount = Math.trunc(diffSeconds / 60);
	}

	try {
		return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(amount, unit);
	} catch {
		return date.toLocaleString(language);
	}
}
