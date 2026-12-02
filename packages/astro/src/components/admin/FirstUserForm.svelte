<script lang="ts">
    import { setContext } from "svelte";
    import { provideTranslation } from "../../svelte-i18n.svelte";
    import type { AdminI18nClientConfig } from "../../i18n";
    import {
        collectErrors,
        effectiveFields,
        evalFieldCondition,
        formatDraftValue,
        serializeDraftValue,
        validateFieldMeta,
        validationFieldErrorsFromResponse,
        type DraftFmt,
    } from "@flexicms/core/admin/field-form";
    import { isSerializedFieldFunction, rehydrateFieldFunction } from "@flexicms/core/flexi/field-functions";
    import { isFieldDisabled, isFieldRenderable } from "@flexicms/core/admin/field-access";
    import type { FormFieldMeta } from "@flexicms/core/admin/form-meta";
    import FieldRenderer from "./FieldRenderer.svelte";

    /**
     * first-user-setup R3: form dinámico del alta inicial. Renderiza los campos
     * de la colección de usuario con los mismos componentes del form de
     * documento (`FieldRenderer`), añade el Confirm Password solo-form y envía
     * al endpoint acotado `/api/admin/create-first-user`. Aspecto
     * forgot-password: `AuthLayout` sin logo, solo cabecera (i18n) y form.
     */
    let {
        fields,
        i18n,
        verifyEnabled = false,
        redirect = "/admin",
    }: {
        fields: FormFieldMeta[];
        i18n: AdminI18nClientConfig;
        verifyEnabled?: boolean;
        redirect?: string;
    } = $props();

    const { t } = provideTranslation(i18n);

    // Contextos mínimos para los custom fields (paridad con DocForm).
    setContext("flexicms:ownerCollection", () => "");
    setContext("flexicms:ownerGlobal", () => "");
    setContext("flexicms:openFormDrawer", () => {});
    setContext("flexicms:updateDraftPath", (path: string, value: unknown) => {
        draft[path] = value;
    });
    setContext("flexicms:initialData", () => null);
    setContext("flexicms:flushDraft", () => {});

    function stringifyDefault(def: unknown): string {
        if (def === null || def === undefined) return "";
        if (typeof def === "string") return def;
        try {
            return JSON.stringify(def, null, 2);
        } catch {
            return String(def);
        }
    }

    function resolveDefaultValue(def: unknown): string {
        const value = isSerializedFieldFunction(def)
            ? (rehydrateFieldFunction<() => unknown>(def)?.() ?? null)
            : def;
        return stringifyDefault(value);
    }

    const fmt: DraftFmt = {
        stringify: stringifyDefault,
        resolveDefault: resolveDefaultValue,
    };

    function initDraft(): Record<string, unknown> {
        const d: Record<string, unknown> = {};
        for (const f of effectiveFields(fields)) {
            d[f.name] = formatDraftValue(f, undefined, "create", fmt, true);
        }
        return d;
    }

    let draft = $state<Record<string, unknown>>(initDraft());
    let confirm = $state("");
    let fieldErrors = $state<Record<string, string>>({});
    let error = $state<string | null>(null);
    let busy = $state(false);
    let verifyPending = $state(false);

    function renderable(f: FormFieldMeta): boolean {
        return isFieldRenderable(f, "create");
    }

    function visibleInForm(f: FormFieldMeta): boolean {
        return renderable(f) && evalFieldCondition(f, draft, draft, "create", f.name);
    }

    const passwordField = $derived(fields.find((f) => f.kind === "password"));

    /** Validación en vivo por path (custom serializada + default). */
    function liveValidate(path: string, f: FormFieldMeta, newValue: unknown): string | undefined {
        return validateFieldMeta(
            f,
            newValue,
            path,
            { mode: "create", root: draft, event: "onChange" },
            draft,
        );
    }

    function toBody(): Record<string, unknown> {
        const body: Record<string, unknown> = {};
        for (const f of effectiveFields(fields)) {
            if (!renderable(f)) continue;
            const raw = draft[f.name];
            if (f.kind === "password") {
                body[f.name] = String(raw ?? "");
                continue;
            }
            body[f.name] = serializeDraftValue(f, raw);
        }
        return body;
    }

    function messageFrom(data: unknown): string | null {
        if (data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).errors)) {
            const first = (data as { errors: { message?: string }[] }).errors[0];
            if (first && typeof first.message === "string") return first.message;
        }
        return null;
    }

    const loginHref = $derived.by(() => {
        if (!redirect || !redirect.startsWith("/") || redirect.startsWith("//") || redirect === "/admin") {
            return "/admin/login";
        }
        return `/admin/login?redirect=${encodeURIComponent(redirect)}`;
    });

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (busy) return;
        error = null;
        const toValidate = effectiveFields(fields).filter(renderable);
        fieldErrors = collectErrors(toValidate, draft, { mode: "create", event: "submit" });
        // R3.2: Confirm Password solo-form con validación de coincidencia.
        if (passwordField) {
            if (String(draft[passwordField.name] ?? "") === "") {
                fieldErrors[passwordField.name] = t("auth.enterPassword");
            } else if (String(draft[passwordField.name] ?? "") !== confirm) {
                fieldErrors[passwordField.name] = t("auth.passwordMismatch");
            }
        }
        if (Object.keys(fieldErrors).length > 0) return;

        busy = true;
        try {
            const res = await fetch("/api/admin/create-first-user", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(toBody()),
            });
            if (res.ok) {
                const data = (await res.json().catch(() => ({}))) as { verifyRequired?: boolean };
                // R3.5: con `auth.verify` no se inicia sesión; se informa de la
                // verificación pendiente. Sin verificación, se va al login normal.
                if (verifyEnabled || data.verifyRequired === true) {
                    verifyPending = true;
                } else {
                    window.location.assign(loginHref);
                }
                return;
            }
            if (res.status === 403 || res.status === 404) {
                // R4.3: el bootstrap ya se completó; se vuelve al flujo normal.
                window.location.assign("/admin/login");
                return;
            }
            const data = await res.json().catch(() => null);
            fieldErrors = validationFieldErrorsFromResponse(data);
            error = messageFrom(data) ?? t("auth.createFirstUserFailed");
        } catch {
            error = t("auth.createFirstUserFailed");
        } finally {
            busy = false;
        }
    }
</script>

{#if verifyPending}
    <form class="admin-auth-form">
        <div class="form-header">
            <h1>{t("auth.createFirstUserTitle")}</h1>
            <p>{t("auth.verifyEmail")}</p>
        </div>
        <p class="admin-auth-link">
            <a href="/admin/login">{t("admin.backToLogin")}</a>
        </p>
    </form>
{:else}
    <form class="admin-auth-form" onsubmit={onSubmit}>
        <div class="form-header">
            <h1>{t("auth.createFirstUserTitle")}</h1>
            <p>{t("auth.createFirstUserDescription")}</p>
        </div>

        <div class="form__fields">
            {#each fields as f, i (f.name || `first-user-field-${i}`)}
                {#if visibleInForm(f)}
                    <FieldRenderer
                        field={f}
                        path={f.name}
                        value={draft[f.name]}
                        data={draft}
                        sibling={draft}
                        errors={fieldErrors}
                        mode="create"
                        disabled={isFieldDisabled(f, "create") || busy}
                        oninput={(path, value) => {
                            draft[path] = value;
                        }}
                        {liveValidate}
                    />
                    {#if f.kind === "password"}
                        <label class="admin-auth-field">
                            <span>{t("auth.confirmPassword")}<span class="required">*</span></span>
                            <input
                                type="password"
                                name="confirm"
                                autocomplete="new-password"
                                required
                                bind:value={confirm}
                            />
                        </label>
                    {/if}
                {/if}
            {/each}
        </div>

        {#if error}
            <p class="admin-auth-error" role="alert">{error}</p>
        {/if}

        <div class="form__submit">
            <button
                class="btn btn--icon-style-without-border btn--size-large btn--withoutPopup btn--primary"
                type="submit"
                disabled={busy}
            >
                {busy ? t("auth.sending") : t("admin.create")}
            </button>
        </div>
    </form>
{/if}

<style>
    .form__fields {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: calc(var(--base) * 0.75);
    }
</style>
