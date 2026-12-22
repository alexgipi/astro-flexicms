/** Referencia adjunta al mensaje como chip (el host mantiene la lista). */
export interface ChatReference {
	id: string;
	label: string;
}

/** Elemento del picker de menciones `@` del composer (R13.3). */
export interface ChatMentionItem {
	id: string;
	label: string;
	hint?: string;
}

/** Origen de menciones: el host filtra y devuelve los elementos para `query`. */
export type ChatMentionSource = (query: string) => ChatMentionItem[];

export interface MentionTrigger {
	/** Índice del `@` dentro del texto del composer. */
	start: number;
	/** Longitud total del texto (el trigger siempre está al final). */
	end: number;
	query: string;
}

/**
 * Detecta un trigger `@` al inicio del texto o tras un espacio, siempre al
 * final (R13.3): `@` o `hola @desc` abren el picker con la consulta `desc`.
 */
export function detectMentionTrigger(text: string): MentionTrigger | null {
	if (typeof text !== 'string' || text.length === 0) return null;
	const match = /(^|\s)@([^\s@]*)$/.exec(text);
	if (!match) return null;
	return {
		start: text.length - match[0].length + (match[1]?.length ?? 0),
		end: text.length,
		query: match[2] ?? '',
	};
}

/** Quita el trigger `@query` final del texto al seleccionar una mención. */
export function stripMentionTrigger(text: string): string {
	const trigger = detectMentionTrigger(text);
	if (!trigger) return text;
	return `${text.slice(0, trigger.start)}${text.slice(trigger.end)}`.replace(/[ \t]+$/u, '');
}
