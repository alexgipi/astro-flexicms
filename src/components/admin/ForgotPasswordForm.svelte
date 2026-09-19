<script lang="ts">
	let { collection }: { collection: string } = $props();
	let email = $state('');
	let sent = $state(false);
	let error = $state<string | null>(null);
	let busy = $state(false);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		busy = true;
		try {
			const res = await fetch(`/api/${collection}/forgot-password`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email }),
			});
			if (!res.ok) {
				error = 'No se pudo enviar la solicitud. Inténtalo de nuevo.';
				return;
			}
			sent = true;
		} catch {
			error = 'No se pudo conectar con el servidor.';
		} finally {
			busy = false;
		}
	}
</script>

{#if sent}
	<p class="admin-auth-success" role="status">
		Si el email está registrado, recibirás un enlace para restablecer tu contraseña.
	</p>
	<p class="admin-auth-link"><a href="/admin/login">Volver a iniciar sesión</a></p>
{:else}
	<form class="admin-auth-form" onsubmit={onSubmit}>
		<label class="admin-auth-field">
			<span>Email</span>
			<input type="email" name="email" autocomplete="username" required bind:value={email} />
		</label>
		{#if error}
			<p class="admin-auth-error" role="alert">{error}</p>
		{/if}
		<button class="admin-auth-submit" type="submit" disabled={busy}>
			{busy ? 'Enviando…' : 'Enviar enlace'}
		</button>
	</form>
	<p class="admin-auth-link"><a href="/admin/login">Volver a iniciar sesión</a></p>
{/if}