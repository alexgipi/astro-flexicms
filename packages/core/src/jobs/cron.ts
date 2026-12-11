import { Cron } from 'croner';

/**
 * Parser cron único de FlexiCMS (schedules/spec R2, decisión D4): soporta 5
 * campos estándar (min hora dom mes dow) y un 6º campo de **segundos**
 * opcional — p. ej. `'*'` con paso en segundos para expresiones de 6 campos
 * (ver `schedules.int.spec.ts` para el ejemplo canónico de cada-30-segundos).
 * La misma dependencia la consumen el scheduler, `autoRun` (`../queues/` F4)
 * y los flags `--cron` del CLI.
 */

/** Valida que una expresión cron sea parseable (5 o 6 campos). */
export function isCronParseable(expression: string): boolean {
	try {
		new Cron(expression);
		return true;
	} catch {
		return false;
	}
}

/**
 * Próxima ocurrencia de una expresión cron **desde** una fecha dada
 * (schedules/spec R3.3: `waitUntil` del job encolado = próxima ocurrencia,
 * nunca la vencida histórica). Devuelve `null` si la expresión no vuelve a
 * ocurrir (rango pasado cerrado, p. ej. dates absolutas).
 */
export function nextCronOccurrence(expression: string, from: Date = new Date()): Date | null {
	const cron = new Cron(expression);
	const next = cron.nextRun(from);
	return next instanceof Date ? next : null;
}

/**
 * ¿Hay una ocurrencia **vencida** desde `lastScheduled`? (schedules/spec R3.1)
 * Sin `lastScheduled` (primera invocación) siempre está vencido: el scheduler
 * arranca encolando la primera ocurrencia.
 */
export function isCronDue(expression: string, lastScheduled: Date | null, now: Date = new Date()): boolean {
	if (lastScheduled === null) return true;
	return nextCronOccurrence(expression, lastScheduled) !== null
		&& nextCronOccurrence(expression, lastScheduled)!.getTime() <= now.getTime();
}
