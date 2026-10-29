<script lang="ts">
	let { collection, token }: { collection: string; token: string } = $props();
	let password = $state('');
	let confirm = $state('');
	let error = $state<string | null>(null);
	let invalid = $state(false);
	let busy = $state(false);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		if (password === '') {
			error = 'Introduce una contraseña.';
			return;
		}
		if (password !== confirm) {
			error = 'Las contraseñas no coinciden.';
			return;
		}
		busy = true;
		try {
			const res = await fetch(`/api/${collection}/reset-password`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ token, password }),
			});
			if (res.ok) {
				window.location.assign('/admin');
				return;
			}
			if (res.status === 400) {
				invalid = true;
				error = 'El enlace de restablecimiento no es válido o ha expirado.';
			} else {
				error = 'No se pudo restablecer la contraseña. Inténtalo de nuevo.';
			}
		} catch {
			error = 'No se pudo conectar con el servidor.';
		} finally {
			busy = false;
		}
	}
</script>

{#if invalid}
	<p class="admin-auth-error" role="alert">{error}</p>
	<p class="admin-auth-link"><a href="/admin/forgot-password">Solicitar un nuevo enlace</a></p>
{:else}
	<form class="admin-auth-form" onsubmit={onSubmit}>
		<label class="admin-auth-field">
			<span>Nueva contraseña</span>
			<input type="password" name="password" autocomplete="new-password" required bind:value={password} />
		</label>
		<label class="admin-auth-field">
			<span>Confirmar contraseña</span>
			<input type="password" name="confirm" autocomplete="new-password" required bind:value={confirm} />
		</label>
		{#if error}
			<p class="admin-auth-error" role="alert">{error}</p>
		{/if}
		<button class="admin-auth-submit" type="submit" disabled={busy}>
			{busy ? 'Guardando…' : 'Restablecer contraseña'}
		</button>
	</form>
	<p class="admin-auth-link"><a href="/admin/login">Volver a iniciar sesión</a></p>
{/if}