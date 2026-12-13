import type { DocumentLock, DocumentLockState } from '@flexicms/core/locks';

export interface LockSessionOptions {
	/** `/api/admin/locks/{slug}/{id}` o `/api/admin/locks/globals/{slug}`. */
	endpoint: string;
	initial: DocumentLockState | null;
	/** Duración del lock en segundos (heartbeat a la mitad, acotado 5–60 s). */
	durationSeconds: number;
	onAcquired: (lock: DocumentLock | null) => void;
	onLost: () => void;
	onError?: (error: Error) => void;
}

export interface LockSession {
	stop(): void;
	release(): void;
}

/** 423 es el status del lock de documento en la Local API y en los endpoints (R4.2/R5.1). */
export function isLockConflict(status: number): boolean {
	return status === 423;
}

function errorMessage(data: unknown, status: number): string {
	if (data && typeof data === 'object') {
		const body = data as Record<string, unknown>;
		if (typeof body.error === 'string') return body.error;
		const errors = body.errors;
		if (Array.isArray(errors) && errors[0] && typeof errors[0] === 'object') {
			const message = (errors[0] as Record<string, unknown>).message;
			if (typeof message === 'string') return message;
		}
	}
	return `HTTP ${status}`;
}

/**
 * Ciclo de la isla de edición (spec R3.1–R3.3, R5): adquiere/renueva con
 * heartbeat y libera al salir con `fetch(..., { keepalive: true })`. Un 423
 * en el heartbeat significa que otro usuario hizo Take Over → `onLost`.
 */
export function startLockSession(options: LockSessionOptions): LockSession {
	let stopped = false;
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	const intervalMs = Math.max(5000, Math.min(options.durationSeconds * 500, 60000));

	const request = async (takeOver: boolean): Promise<boolean> => {
		try {
			const res = await fetch(options.endpoint, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ takeOver }),
			});
			if (!res.ok) {
				if (isLockConflict(res.status)) options.onLost();
				else options.onError?.(new Error(errorMessage(await res.json().catch(() => null), res.status)));
				return false;
			}
			const data = await res.json().catch(() => ({})) as { lock?: DocumentLock | null };
			options.onAcquired(data.lock ?? null);
			return true;
		} catch (error) {
			options.onError?.(error instanceof Error ? error : new Error(String(error)));
			return false;
		}
	};

	const initial = options.initial;
	if (initial?.enabled && !initial.lock) void request(false);
	else if (initial?.enabled && initial.lock && initial.ownedByMe) options.onAcquired(initial.lock);

	if (initial?.enabled) {
		heartbeat = setInterval(() => {
			if (!stopped) void request(false);
		}, intervalMs);
	}

	const release = () => {
		if (stopped) return;
		stopped = true;
		if (heartbeat !== undefined) clearInterval(heartbeat);
		// `navigator.sendBeacon` no permite DELETE; `keepalive` es el equivalente.
		void fetch(options.endpoint, { method: 'DELETE', keepalive: true }).catch(() => undefined);
	};

	return {
		stop: () => {
			stopped = true;
			if (heartbeat !== undefined) clearInterval(heartbeat);
		},
		release,
	};
}

export async function takeOverLock(endpoint: string): Promise<{ ok: boolean; conflict: boolean }> {
	try {
		const res = await fetch(endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ takeOver: true }),
		});
		return { ok: res.ok, conflict: isLockConflict(res.status) };
	} catch {
		return { ok: false, conflict: false };
	}
}
