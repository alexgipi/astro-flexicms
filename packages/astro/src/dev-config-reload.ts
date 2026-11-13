import path from 'node:path';

interface ModuleGraph {
	getModulesByFile(file: string): Set<unknown> | undefined;
	invalidateModule(module: unknown): void;
}

interface DevServer {
	watcher: {
		on(event: 'change', callback: (file: string) => void): void;
	};
	ssrLoadModule(id: string): Promise<unknown>;
	environments?: { ssr?: { moduleGraph: ModuleGraph } };
	moduleGraph?: ModuleGraph;
	config?: { logger?: { error(message: string): void; info(message: string): void } };
}

export async function watchFlexicmsConfig(
	server: DevServer,
	configPath: string,
	onConfig: (config: any) => void | Promise<void>,
): Promise<void> {
	let timer: NodeJS.Timeout | null = null;
	let revision = 0;

	const reload = async (expectedRevision: number, changedFile = configPath) => {
		try {
			// Use Vite's stable module URL after invalidating the changed source.
			const mod: any = await server.ssrLoadModule(configPath);
			if (expectedRevision !== revision) return;
			await onConfig(mod?.default ?? mod);
			server.config?.logger?.info(`[flexicms] Configuración aplicada tras cargar ${changedFile}`);
		} catch (error) {
			const detail = error instanceof Error ? error.stack ?? error.message : String(error);
			server.config?.logger?.error(`[flexicms] Error al recargar ${configPath}: ${detail}`);
		}
	};

	server.watcher.on('change', (file: string) => {
		const normalized = file.replace(/\\/g, '/');
		if (normalized.includes('/node_modules/')) return;
		if (normalized.endsWith('importMap.js')) return;
		if (!/\.(ts|tsx|js|jsx|mjs|astro)$/.test(normalized)) return;

		// The config is re-evaluated outside the normal HMR request path. Explicitly
		// invalidate the changed SSR module so imported collections aren't stale.
		const graph = server.environments?.ssr?.moduleGraph ?? server.moduleGraph;
		const changedFile = path.resolve(file).replace(/\\/g, '/');
		for (const module of graph?.getModulesByFile(changedFile) ?? []) {
			graph?.invalidateModule(module);
		}

		if (timer) clearTimeout(timer);
		const currentRevision = ++revision;
		timer = setTimeout(() => { void reload(currentRevision, file); }, 200);
	});

	// Initialize the SSR runtime before Astro starts serving requests.
	await reload(revision);
}
