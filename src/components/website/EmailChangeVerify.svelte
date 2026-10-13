<script lang="ts">
    import { onMount } from "svelte";

    let { token }: { token: string } = $props();
    let status = $state<"loading" | "success" | "error">("loading");
    let errorMessage = $state("");

    onMount(async () => {
        try {
            const response = await fetch(
                `/api/users/confirm-email-change/${encodeURIComponent(token)}`,
                { method: "POST" },
            );
            if (response.ok) {
                status = "success";
                return;
            }

            const body: unknown = await response.json().catch(() => null);
            if (body && typeof body === "object") {
                const errors = (body as { errors?: unknown }).errors;
                if (Array.isArray(errors)) {
                    const first = errors[0] as { message?: unknown } | undefined;
                    if (typeof first?.message === "string") errorMessage = first.message;
                }
            }
            status = "error";
        } catch {
            errorMessage = "No se pudo conectar con el servidor.";
            status = "error";
        }
    });
</script>

<section class="verify-card" aria-labelledby="verify-title">
    <h1 id="verify-title">Confirma tu nuevo correo</h1>
    {#if status === "loading"}
        <p role="status">Estamos confirmando tu nueva dirección…</p>
    {:else if status === "success"}
        <p class="success" role="status">
            El correo de tu cuenta se ha actualizado. Por seguridad, inicia sesión de nuevo.
        </p>
        <a href="/auth/login">Iniciar sesión</a>
    {:else}
        <p class="error" role="alert">
            {errorMessage || "El enlace no es válido o ha caducado. Solicita uno nuevo desde tu perfil."}
        </p>
        <a href="/account/profile">Volver al perfil</a>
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
