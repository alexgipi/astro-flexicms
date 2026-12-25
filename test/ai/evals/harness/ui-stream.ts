import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai';

/**
 * Lectura del UI message stream (AI SDK v7) que devuelve el chat handler: se
 * parsea el SSE (`data: {…}` / `data: [DONE]`, protocolo documentado del SDK)
 * y se reensambla el mensaje asistente con la maquinaria propia del SDK
 * (`readUIMessageStream`), reanudando desde el mensaje previo cuando la
 * respuesta es la continuación de una aprobación.
 */

export interface ParsedStream {
	chunks: UIMessageChunk[];
	message: UIMessage | undefined;
}

/** Parsea el cuerpo SSE de la respuesta en `UIMessageChunk`s. */
export function parseSseChunks(raw: string): UIMessageChunk[] {
	const chunks: UIMessageChunk[] = [];
	for (const block of raw.split('\n\n')) {
		for (const line of block.split('\n')) {
			if (!line.startsWith('data:')) continue;
			const payload = line.slice(5).trim();
			if (payload === '' || payload === '[DONE]') continue;
			try {
				chunks.push(JSON.parse(payload) as UIMessageChunk);
			} catch {
				// Línea no JSON (p. ej. keep-alive): se ignora.
			}
		}
	}
	return chunks;
}

function chunksToStream(chunks: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
	return new ReadableStream<UIMessageChunk>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(chunk);
			controller.close();
		},
	});
}

/**
 * Reensambla el mensaje asistente del stream. Con `base` (el mensaje asistente
 * previo con las aprobaciones respondidas) la respuesta continúa ese mismo
 * mensaje — el handler hace eco de su `messageId` en el chunk `start`.
 */
export async function readAssistantMessage(
	raw: string,
	base?: UIMessage,
): Promise<ParsedStream> {
	const chunks = parseSseChunks(raw);
	if (chunks.length === 0) return { chunks, message: base };
	let message = base;
	for await (const current of readUIMessageStream({
		stream: chunksToStream(chunks),
		...(base ? { message: base } : {}),
	})) {
		message = current;
	}
	return { chunks, message };
}
