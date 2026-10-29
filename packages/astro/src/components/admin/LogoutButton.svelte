<script lang="ts">
	let { collection, label = 'Cerrar sesión' }: { collection: string; label?: string } = $props();
	let busy = $state(false);

	async function logout() {
		if (busy) return;
		busy = true;
		try {
			await fetch(`/api/${collection}/logout`, { method: 'POST' });
		} catch {
			// si falla la petición, redirigimos igualmente al login
		}
		window.location.assign('/admin/login');
	}
</script>

<button class="admin-logout" type="button" onclick={logout} disabled={busy}>
	{busy ? 'Saliendo…' : label}
</button>

<style>
	.admin-logout {
		padding: var(--admin-space-1) var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.admin-logout:hover:not(:disabled) {
		border-color: var(--admin-accent);
		color: var(--admin-accent);
	}

	.admin-logout:disabled {
		cursor: default;
		opacity: 0.6;
	}
</style>
