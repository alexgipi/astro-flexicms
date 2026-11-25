<script lang="ts">
    import { provideTranslation } from "../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../i18n";
    let {
        collection,
        i18n,
    }: { collection: string; i18n: AdminI18nClientConfig } = $props();
    const { t } = provideTranslation(i18n);
    let email = $state("");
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
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email }),
            });
            if (!res.ok) {
                error = t("auth.forgotRequestFailed");
                return;
            }
            sent = true;
        } catch {
            error = "No se pudo conectar con el servidor.";
        } finally {
            busy = false;
        }
    }
</script>

{#if sent}
    <form class="admin-auth-form" onsubmit={onSubmit}>
        <div class="form-header">
            <h1>Email Sent</h1>
            <!-- <p>{t("auth.forgotSuccess")}</p> -->
            <p>
                If the email address is associated with an account, you will
                receive instructions to reset your password shortly. Please
                check your spam or junk mail folder if you don't see the email
                in your inbox.
            </p>
        </div>
        <div class="forgot-password__actions">
            <button
                class="btn btn--icon-style-without-border btn--size-large btn--withoutPopup btn--primary"
                type="submit"
            >
                Resend
            </button>
            <p class="admin-auth-link">
                <a href="/admin/login">{t("admin.backToLogin")}</a>
            </p>
        </div>
    </form>
{:else}
    <form class="admin-auth-form" onsubmit={onSubmit}>
        <div class="form-header">
            <h1>Forgot Password</h1>
            <p>
                Please enter your email below. You will receive an email message
                with instructions on how to reset your password.
            </p>
        </div>

        <label class="admin-auth-field">
            <span>{t("auth.email")}<span class="required">*</span></span>
            <input
                type="email"
                name="email"
                autocomplete="username"
                required
                bind:value={email}
            />
        </label>

        {#if error}
            <p class="admin-auth-error" role="alert">{error}</p>
        {/if}

        <div class="form__submit">
            <button class="btn btn--icon-style-without-border btn--size-large btn--withoutPopup btn--primary" type="submit" disabled={busy}>
                {busy ? t("auth.sending") : t("auth.sendLink")}
            </button>
        </div>
    </form>
    <p class="admin-auth-link">
        <a href="/admin/login">{t("admin.backToLogin")}</a>
    </p>
{/if}

<style>
    .forgot-password__actions {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: calc(var(--base) * .25);

        .btn {
            margin-block-start: 0;
            width: auto;
        }
    }
</style>
