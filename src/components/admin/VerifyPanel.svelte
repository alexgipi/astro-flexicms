<script lang="ts">
	import { onMount } from 'svelte';

	let { collection, token }: { collection: string; token: string } = $props();
	let status = $state<'loading' | 'success' | 'error'>('loading');

	onMount(async () => {
		try {
			const res = await fetch(`/api/${collection}/verify/${encodeURIComponent(token)}`, {
				method: 'POST',
			});
			status = res.ok ? 'success' : 'error';
		} catch {
			status = 'error';
		}
	});
</script>

{#if status === 'loading'}
	<p class="admin-auth-note" role="status">Verificando tu email…</p>
{:else if status === 'success'}
	<p class="admin-auth-success" role="status">Email verificado correctamente.</p>
	<p class="admin-auth-link"><a href="/admin/login">Iniciar sesión</a></p>
{:else}
	<p class="admin-auth-error" role="alert">
		No se pudo verificar el email. El enlace puede no ser válido o haber expirado.
	</p>
	<p class="admin-auth-link"><a href="/admin/login">Volver a iniciar sesión</a></p>
{/if}