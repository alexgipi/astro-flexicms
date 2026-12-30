import type { PackageJson } from './transform';

/**
 * S4 — serialización conservando el formato del `package.json` original:
 * indentación detectada, EOL (LF/CRLF) y newline final.
 */

export interface PackageJsonFormat {
	/** Indentación detectada (número de espacios o `'\t'`). */
	indent: number | '\t';
	/** `'\r\n'` si el original usaba CRLF; `'\n'` en caso contrario. */
	eol: '\n' | '\r\n';
	/** El original terminaba con newline. */
	trailingNewline: boolean;
}

/** Formato por defecto cuando el original no aporta pistas (2 espacios, LF). */
export const DEFAULT_FORMAT: PackageJsonFormat = { indent: 2, eol: '\n', trailingNewline: true };

/**
 * Detecta el formato del fichero a partir de su texto: el EOL por la primera
 * secuencia que aparece, el newline final por el cierre del fichero y la
 * indentación por la primera línea indentada con una clave (`"clave":`).
 */
export function detectFormat(raw: string): PackageJsonFormat {
	const format: PackageJsonFormat = { ...DEFAULT_FORMAT };
	const crlfIndex = raw.indexOf('\r\n');
	const lfIndex = raw.indexOf('\n');
	if (crlfIndex !== -1 && (lfIndex === -1 || crlfIndex < lfIndex)) format.eol = '\r\n';
	format.trailingNewline = /\r?\n$/.test(raw);
	const indentMatch = /^[ \t]+(?="[^"]+"\s*:)/m.exec(raw);
	if (indentMatch) {
		const indent = indentMatch[0] as string;
		format.indent = indent.includes('\t') ? '\t' : indent.length;
	}
	return format;
}

/**
 * Serializa el `package.json` con el formato dado. `JSON.stringify` no emite
 * saltos de línea dentro de los valores (los escapa), por lo que la
 * conversión a CRLF del texto emitido es segura.
 */
export function serializePackageJson(pkg: PackageJson, format: PackageJsonFormat): string {
	let text = JSON.stringify(pkg, null, format.indent);
	if (format.eol === '\r\n') text = text.replaceAll('\n', '\r\n');
	return text + (format.trailingNewline ? format.eol : '');
}
