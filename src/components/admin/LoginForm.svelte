<script lang="ts">
	let { collection, redirect }: { collection: string; redirect: string } = $props();
	let email = $state('');
	let password = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = null;
		busy = true;
		try {
			const res = await fetch(`/api/${collection}/login`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email, password }),
			});
			if (res.ok) {
				window.location.assign(redirect);
				return;
			}
			error =
				res.status === 401
					? 'Credenciales inválidas.'
					: res.status === 403
						? 'Debes verificar tu email antes de iniciar sesión.'
						: res.status === 423
							? 'Cuenta bloqueada por demasiados intentos.'
							: 'No se pudo iniciar sesión. Inténtalo de nuevo.';
		} catch {
			error = 'No se pudo conectar con el servidor.';
		} finally {
			busy = false;
		}
	}
</script>

<form class="admin-auth-form" onsubmit={onSubmit}>
	<label class="admin-auth-field">
		<span>Email</span>
		<input type="email" name="email" autocomplete="username" required bind:value={email} />
	</label>
	<label class="admin-auth-field">
		<span>Contraseña</span>
		<input type="password" name="password" autocomplete="current-password" required bind:value={password} />
	</label>
	{#if error}
		<p class="admin-auth-error" role="alert">{error}</p>
	{/if}
	<button class="admin-auth-submit" type="submit" disabled={busy}>
		{busy ? 'Entrando…' : 'Entrar'}
	</button>
</form>

<p class="admin-auth-link">
	<a href="/admin/forgot-password">¿Olvidaste tu contraseña?</a>
</p>
