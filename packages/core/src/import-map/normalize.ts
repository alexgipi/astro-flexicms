// Normalización de referencias de componentes para el import map.
// Convención de clave: "path#Export" (default export => "#default").

export interface NormalizedComponentRef {
	/** Ruta canónica tal como se almacena en field.components (ej. "/src/x.svelte"). */
	key: string;
	/** Ruta del módulo a importar (relativa al proyecto). */
	modulePath: string;
	/** Nombre del export a usar (default => "default"). */
	exportName: string;
}

export function normalizeRef(raw: string): NormalizedComponentRef {
	const trimmed = raw.trim();
	if (trimmed === '') throw new Error('Referencia de componente vacía');

	// Soporte de exports nombrados: "path#Export" o "pkg/mod#Export"
	const hashIdx = trimmed.lastIndexOf('#');
	let modulePath = trimmed;
	let exportName = 'default';
	if (hashIdx > 0) {
		modulePath = trimmed.slice(0, hashIdx);
		exportName = trimmed.slice(hashIdx + 1) || 'default';
	}
	if (!modulePath) throw new Error(`Referencia de componente inválida: ${raw}`);

	// Normalizar paths locales: asegurar leading slash para rutas del proyecto.
	if (modulePath.endsWith('.svelte') && exportName !== 'default') {
		throw new Error(`Svelte components only support default export; remove '#${exportName}' from ${raw}`);
	}
	if (!modulePath.startsWith('.') && !modulePath.startsWith('/') && !modulePath.includes('node_modules')) {
		// Tratar como paquete: dejar tal cual.
	} else if (!modulePath.startsWith('/') && !modulePath.startsWith('.')) {
		modulePath = '/' + modulePath;
	}

	const key = exportName === 'default' ? modulePath : `${modulePath}#${exportName}`;
	return { key, modulePath, exportName };
}

export function aliasFor(ref: NormalizedComponentRef, index: number): string {
	// Alias determinista: base del nombre de archivo + índice.
	const base =
		ref.exportName !== 'default'
			? ref.exportName
			: (ref.modulePath.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'Component');
	const safe = base.replace(/[^a-zA-Z0-9_]/g, '_');
	return `${safe}_${index}`;
}