<script lang="ts">
    type Mode = "login" | "register";

    let { mode }: { mode: Mode } = $props();
    let name = $state("");
    let email = $state("");
    let password = $state("");
    let confirmPassword = $state("");
    let error = $state<string | null>(null);
    let notice = $state<string | null>(null);
    let busy = $state(false);

    const isRegister = $derived(mode === "register");

    function responseMessage(value: unknown): string | null {
        if (!value || typeof value !== "object") return null;
        const body = value as { message?: unknown; errors?: unknown };
        if (typeof body.message === "string") return body.message;
        if (Array.isArray(body.errors)) {
            const first = body.errors[0] as { message?: unknown } | undefined;
            if (typeof first?.message === "string") return first.message;
        }
        return null;
    }

    function safeRedirect(): string {
        const target = new URLSearchParams(window.location.search).get("redirect");
        if (!target || !target.startsWith("/") || target.startsWith("//")) {
            return "/account/profile";
        }

        try {
            const destination = new URL(target, window.location.origin);
            return destination.origin === window.location.origin
                ? `${destination.pathname}${destination.search}${destination.hash}`
                : "/account/profile";
        } catch {
            return "/account/profile";
        }
    }

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (busy) return;
        error = null;
        notice = null;

        if (isRegister && password !== confirmPassword) {
            error = "Las contraseñas no coinciden.";
            return;
        }

        busy = true;
        try {
            if (isRegister) {
                const createResponse = await fetch("/api/users", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        name: name.trim(),
                        email: email.trim(),
                        password,
                        // La colección users requiere username al validar; auth lo
                        // reemplaza en el servidor por uno derivado del email.
                        username: `signup-${crypto.randomUUID()}`,
                    }),
                });

                if (!createResponse.ok) {
                    const body: unknown = await createResponse.json().catch(() => null);
                    error =
                        responseMessage(body) ??
                        "No se pudo crear la cuenta. Comprueba tus datos e inténtalo de nuevo.";
                    return;
                }

                notice =
                    "Te hemos enviado un correo para verificar tu cuenta. Confirma tu dirección antes de iniciar sesión.";
                password = "";
                confirmPassword = "";
                return;
            }

            const loginResponse = await fetch("/api/users/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: email.trim(), password }),
            });

            if (!loginResponse.ok) {
                const body: unknown = await loginResponse.json().catch(() => null);
                error = loginResponse.status === 403
                    ? "Confirma tu correo electrónico antes de iniciar sesión."
                    : responseMessage(body) ??
                      (loginResponse.status === 401
                          ? "El correo o la contraseña no son correctos."
                          : "No se pudo iniciar sesión. Inténtalo de nuevo.");
                return;
            }

            window.location.assign(safeRedirect());
        } catch {
            error = "No se pudo conectar con el servidor. Inténtalo de nuevo.";
        } finally {
            busy = false;
        }
    }
</script>

<section class="customer-auth" aria-labelledby="auth-title">
    <a class="customer-auth__back" href="/">Volver a la tienda</a>
    <h1 id="auth-title">{isRegister ? "Crear cuenta" : "Iniciar sesión"}</h1>
    <p class="customer-auth__intro">
        {isRegister
            ? "Crea una cuenta para consultar tus pedidos y guardar tus datos."
            : "Accede a tu cuenta para consultar tus pedidos y tu perfil."}
    </p>

    {#if notice}
        <p class="customer-auth__notice" role="status">
            {notice} <a href="/auth/login">Iniciar sesión</a>
        </p>
    {:else}
        <form onsubmit={onSubmit}>
            {#if isRegister}
                <label>
                    <span>Nombre</span>
                    <input
                        type="text"
                        name="name"
                        autocomplete="name"
                        required
                        bind:value={name}
                    />
                </label>
            {/if}

            <label>
                <span>Correo electrónico</span>
                <input
                    type="email"
                    name="email"
                    autocomplete="email"
                    required
                    bind:value={email}
                />
            </label>

            <label>
                <span>Contraseña</span>
                <input
                    type="password"
                    name="password"
                    autocomplete={isRegister ? "new-password" : "current-password"}
                    minlength={isRegister ? 8 : undefined}
                    required
                    bind:value={password}
                />
            </label>

            {#if isRegister}
                <label>
                    <span>Repite la contraseña</span>
                    <input
                        type="password"
                        name="confirmPassword"
                        autocomplete="new-password"
                        minlength="8"
                        required
                        bind:value={confirmPassword}
                    />
                </label>
            {/if}

            {#if error}
                <p class="customer-auth__error" role="alert">{error}</p>
            {/if}

            <button type="submit" disabled={busy}>
                {busy
                    ? "Un momento…"
                    : isRegister
                      ? "Crear cuenta"
                      : "Entrar"}
            </button>
        </form>
    {/if}

    <p class="customer-auth__switch">
        {#if isRegister}
            ¿Ya tienes una cuenta? <a href="/auth/login">Inicia sesión</a>
        {:else}
            ¿Todavía no tienes cuenta? <a href="/auth/register">Regístrate</a>
        {/if}
    </p>
</section>

<style>
    .customer-auth {
        width: min(100%, 430px);
        padding: 2.25rem;
        border: 1px solid #e7e5e4;
        border-radius: 18px;
        background: #fff;
        box-shadow: 0 8px 28px rgb(0 0 0 / 5%);
    }

    .customer-auth__back {
        color: #686868;
        font-size: 0.875rem;
        text-decoration: none;
    }

    h1 {
        margin: 1.5rem 0 0.5rem;
        color: #171717;
        font-size: 1.75rem;
        font-weight: 500;
    }

    .customer-auth__intro {
        margin: 0 0 1.5rem;
        color: #737373;
        line-height: 1.5;
    }

    form {
        display: grid;
        gap: 1rem;
    }

    label {
        display: grid;
        gap: 0.45rem;
        color: #303030;
        font-size: 0.9rem;
    }

    input {
        width: 100%;
        min-height: 46px;
        padding: 0.7rem 0.8rem;
        border: 1px solid #d7d7d7;
        border-radius: 9px;
        background: #fff;
        color: #171717;
        font: inherit;
    }

    input:focus-visible {
        outline: 2px solid #262626;
        outline-offset: 2px;
    }

    button {
        min-height: 48px;
        margin-top: 0.25rem;
        border: 1px solid #171717;
        border-radius: 9px;
        background: #171717;
        color: #fff;
        cursor: pointer;
        font: inherit;
        font-weight: 600;
    }

    button:disabled {
        cursor: wait;
        opacity: 0.65;
    }

    .customer-auth__error {
        margin: 0;
        color: #b42318;
        font-size: 0.9rem;
    }

    .customer-auth__notice {
        margin: 1rem 0 0;
        color: #216e39;
        line-height: 1.6;
    }

    .customer-auth__notice a {
        color: #171717;
        font-weight: 600;
    }

    .customer-auth__switch {
        margin: 1.4rem 0 0;
        color: #626262;
        font-size: 0.9rem;
        text-align: center;
    }

    .customer-auth__switch a {
        color: #171717;
        font-weight: 600;
    }

    @media (max-width: 480px) {
        .customer-auth {
            padding: 1.5rem;
        }
    }
</style>
