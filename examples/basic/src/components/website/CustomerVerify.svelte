<script lang="ts">
    import { onMount } from "svelte";

    let { token }: { token: string } = $props();
    let status = $state<"loading" | "success" | "error">("loading");

    onMount(async () => {
        try {
            const response = await fetch(
                `/api/users/verify/${encodeURIComponent(token)}`,
                { method: "POST" },
            );
            status = response.ok ? "success" : "error";
        } catch {
            status = "error";
        }
    });
</script>

<section class="verify-card" aria-labelledby="verify-title">
    <h1 id="verify-title">Verifica tu correo</h1>
    {#if status === "loading"}
        <p role="status">Estamos verificando tu dirección de correo…</p>
    {:else if status === "success"}
        <p class="success" role="status">Tu cuenta ya está activa. Ya puedes iniciar sesión.</p>
        <a href="/auth/login">Iniciar sesión</a>
    {:else}
        <p class="error" role="alert">
            No se pudo verificar el correo. El enlace puede no ser válido o haber expirado.
        </p>
        <a href="/auth/register">Volver al registro</a>
    {/if}
</section>

<style>
    .verify-card {
        width: min(100%, 430px);
        padding: 2.25rem;
        border: 1px solid #e7e5e4;
        border-radius: 18px;
        background: #fff;
        box-shadow: 0 8px 28px rgb(0 0 0 / 5%);
        text-align: center;
    }

    h1 {
        margin: 0 0 0.8rem;
        color: #171717;
        font-size: 1.5rem;
        font-weight: 500;
    }

    p {
        margin: 0 0 1rem;
        color: #686868;
        line-height: 1.6;
    }

    .success {
        color: #216e39;
    }

    .error {
        color: #b42318;
    }

    a {
        color: #171717;
        font-weight: 600;
    }
</style>
