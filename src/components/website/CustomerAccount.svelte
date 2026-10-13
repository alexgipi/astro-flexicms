<script lang="ts">
    import { onDestroy } from "svelte";

    type Address = {
        label: string;
        addressLine1: string;
        addressLine2: string;
        city: string;
        postalCode: string;
        country: string;
    };

    type Customer = {
        id: string;
        name?: string | null;
        email?: string | null;
        phone?: string | null;
        addresses?: Array<Partial<Address>> | null;
        marketingOptIn?: boolean | null;
        pendingEmail?: string | null;
    };

    let {
        customer,
        section,
    }: { customer: Customer; section: "orders" | "profile" } = $props();
    let profile = $state({
        name: customer.name ?? "",
        email: customer.email ?? "",
        marketingOptIn: customer.marketingOptIn === true,
    });
    let addresses = $state<Address[]>(
        (customer.addresses ?? []).map((address) => ({
            label: address.label ?? "",
            addressLine1: address.addressLine1 ?? "",
            addressLine2: address.addressLine2 ?? "",
            city: address.city ?? "",
            postalCode: address.postalCode ?? "",
            country: address.country ?? "",
        })),
    );
    let pendingEmail = $state(customer.pendingEmail ?? "");
    let contactDraft = $state({ name: profile.name });
    let emailChangeDraft = $state("");
    let addressDraft = $state<Address>(emptyAddress());
    let editingContact = $state(false);
    let changingEmail = $state(false);
    let addingAddress = $state(false);
    let saving = $state(false);
    let requestingEmailChange = $state(false);
    let loggingOut = $state(false);
    let notice = $state<string | null>(null);
    let error = $state<string | null>(null);
    let noticeTimer: ReturnType<typeof setTimeout> | undefined;

    function emptyAddress(): Address {
        return {
            label: "",
            addressLine1: "",
            addressLine2: "",
            city: "",
            postalCode: "",
            country: "España",
        };
    }

    function errorMessage(body: unknown): string | null {
        if (!body || typeof body !== "object") return null;
        const result = body as { message?: unknown; errors?: unknown };
        if (typeof result.message === "string") return result.message;
        if (Array.isArray(result.errors)) {
            const first = result.errors[0] as { message?: unknown } | undefined;
            if (typeof first?.message === "string") return first.message;
        }
        return null;
    }

    function showNotice(message: string) {
        notice = message;
        if (noticeTimer) clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => {
            notice = null;
            noticeTimer = undefined;
        }, 2500);
    }

    onDestroy(() => {
        if (noticeTimer) clearTimeout(noticeTimer);
    });

    async function save(patch: Record<string, unknown>, success: string | null) {
        if (saving) return false;
        saving = true;
        error = null;
        notice = null;

        try {
            const response = await fetch(`/api/users/${encodeURIComponent(customer.id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(patch),
            });
            const body: unknown = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(
                    errorMessage(body) ?? "No se pudieron guardar los cambios.",
                );
            }
            if (success) showNotice(success);
            return true;
        } catch (cause) {
            error =
                cause instanceof Error
                    ? cause.message
                    : "No se pudo conectar con el servidor.";
            return false;
        } finally {
            saving = false;
        }
    }

    async function saveContact(event: SubmitEvent) {
        event.preventDefault();
        const next = { name: contactDraft.name.trim() };
        if (await save(next, "Tus datos de contacto se han actualizado.")) {
            profile.name = next.name;
            editingContact = false;
        }
    }

    async function requestEmailChange(event: SubmitEvent) {
        event.preventDefault();
        if (saving || requestingEmailChange) return;

        const requestedEmail = emailChangeDraft.trim().toLowerCase();
        if (requestedEmail === profile.email.trim().toLowerCase()) {
            error = "Ese ya es el correo de tu cuenta.";
            return;
        }

        requestingEmailChange = true;
        error = null;
        notice = null;
        try {
            const response = await fetch("/api/users/request-email-change", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: requestedEmail }),
            });
            const body: unknown = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(
                    errorMessage(body) ?? "No se pudo solicitar el cambio de correo.",
                );
            }

            pendingEmail = requestedEmail;
            emailChangeDraft = "";
            changingEmail = false;
            showNotice("Te enviamos un enlace para confirmar el nuevo correo.");
        } catch (cause) {
            error = cause instanceof Error
                ? cause.message
                : "No se pudo conectar con el servidor.";
        } finally {
            requestingEmailChange = false;
        }
    }

    async function addAddress(event: SubmitEvent) {
        event.preventDefault();
        const nextAddresses = [...addresses, { ...addressDraft }];
        if (await save({ addresses: nextAddresses }, "La dirección se ha guardado.")) {
            addresses = nextAddresses;
            addingAddress = false;
            addressDraft = emptyAddress();
        }
    }

    async function removeAddress(index: number) {
        const nextAddresses = addresses.filter((_, addressIndex) => addressIndex !== index);
        if (await save({ addresses: nextAddresses }, "La dirección se ha eliminado.")) {
            addresses = nextAddresses;
        }
    }

    async function updateMarketing(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const checked = input.checked;
        if (await save({ marketingOptIn: checked }, "Tus preferencias se han actualizado.")) {
            profile.marketingOptIn = checked;
        } else {
            input.checked = profile.marketingOptIn;
        }
    }

    async function logout(allSessions = false) {
        if (saving || loggingOut) return;
        loggingOut = true;
        error = null;
        try {
            const response = await fetch(
                `/api/users/logout${allSessions ? "?allSessions=true" : ""}`,
                { method: "POST" },
            );
            if (!response.ok) throw new Error("No se pudo cerrar la sesión.");
            window.location.assign("/");
        } catch (cause) {
            error = cause instanceof Error ? cause.message : "No se pudo cerrar la sesión.";
            loggingOut = false;
        }
    }
</script>

<main class="account-page">
    <div class="account-layout">
        <nav class="account-nav" aria-label="Secciones de mi cuenta">
            <a
                href="/account/orders"
                class:active={section === "orders"}
                aria-current={section === "orders" ? "page" : undefined}
            >
                Pedidos
            </a>
            <a
                href="/account/profile"
                class:active={section === "profile"}
                aria-current={section === "profile" ? "page" : undefined}
            >
                Perfil
            </a>
        </nav>

        {#if section === "orders"}
            <section class="account-content orders-panel" aria-labelledby="orders-title">
                <h1 id="orders-title">Pedidos</h1>
                <div class="empty-orders">
                    <span class="empty-orders__icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                            <path d="M3 7h18l-1.5 13h-15L3 7Z" />
                            <path d="M8 9V6a4 4 0 0 1 8 0v3" />
                        </svg>
                    </span>
                    <h2>Aún no tienes pedidos</h2>
                    <p>Cuando hagas una compra, podrás consultar aquí su estado y sus detalles.</p>
                    <a href="/">Volver a la tienda</a>
                </div>
            </section>
        {:else}
            <section class="account-content profile-panel" aria-label="Perfil">
                {#if notice}
                    <p class="feedback feedback--success" role="status">{notice}</p>
                {/if}
                {#if error}
                    <p class="feedback feedback--error" role="alert">{error}</p>
                {/if}

                <section class="profile-section" aria-labelledby="contact-title">
                    <div class="section-heading">
                        <h1 id="contact-title">Contacto</h1>
                        {#if !editingContact}
                            <button
                                class="outline-button"
                                type="button"
                                onclick={() => {
                                    contactDraft = { name: profile.name };
                                    editingContact = true;
                                    notice = null;
                                }}
                            >Editar</button>
                        {/if}
                    </div>

                    <div class="card contact-card">
                        {#if editingContact}
                            <form class="contact-edit-form" onsubmit={saveContact}>
                                <label>
                                    <span>Nombre</span>
                                    <input name="name" autocomplete="name" required bind:value={contactDraft.name} />
                                </label>
                                <div class="form-actions">
                                    <button class="outline-button" type="button" onclick={() => (editingContact = false)}>Cancelar</button>
                                    <button class="dark-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button>
                                </div>
                            </form>
                        {:else}
                            <div class="contact-row">
                                <span class="muted">Nombre</span>
                                <span class="contact-value">{profile.name || "Sin nombre"}</span>
                            </div>
                        {/if}

                        <div class="contact-row email-row">
                            <span class="muted">Correo electrónico</span>
                            <div class="contact-row__value">
                                <span class="contact-value">{profile.email || "Sin correo"}</span>
                                <button
                                    class="text-button email-change-trigger"
                                    type="button"
                                    disabled={requestingEmailChange}
                                    onclick={() => {
                                        emailChangeDraft = pendingEmail;
                                        changingEmail = !changingEmail;
                                        error = null;
                                        notice = null;
                                    }}
                                >
                                    {changingEmail ? "Cancelar" : "Cambiar correo"}
                                </button>
                            </div>
                        </div>

                        {#if pendingEmail}
                            <p class="pending-email" role="status">
                                Pendiente de confirmar: <strong>{pendingEmail}</strong>. El correo actual seguirá activo hasta que confirmes el nuevo.
                            </p>
                        {/if}

                        {#if changingEmail}
                            <form class="email-change-form" onsubmit={requestEmailChange}>
                                <p class="form-note">
                                    Enviaremos un enlace a la nueva dirección. Tu correo actual solo cambiará después de confirmarla.
                                </p>
                                <label>
                                    <span>Nuevo correo electrónico</span>
                                    <input
                                        type="email"
                                        name="pendingEmail"
                                        autocomplete="email"
                                        required
                                        bind:value={emailChangeDraft}
                                    />
                                </label>
                                <div class="form-actions">
                                    <button
                                        class="outline-button"
                                        type="button"
                                        disabled={requestingEmailChange}
                                        onclick={() => (changingEmail = false)}
                                    >Cancelar</button>
                                    <button class="dark-button" type="submit" disabled={requestingEmailChange || saving}>
                                        {requestingEmailChange ? "Enviando…" : "Enviar confirmación"}
                                    </button>
                                </div>
                            </form>
                        {/if}
                    </div>
                </section>

                <section class="profile-section" aria-labelledby="addresses-title">
                    <div class="section-heading">
                        <h2 id="addresses-title">Direcciones</h2>
                        {#if !addingAddress}
                            <button
                                class="outline-button"
                                type="button"
                                onclick={() => {
                                    addressDraft = emptyAddress();
                                    addingAddress = true;
                                    notice = null;
                                }}
                            >Agregar</button>
                        {/if}
                    </div>

                    {#if addresses.length === 0}
                        <div class="card empty-addresses">
                            <span class="address-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                                    <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
                                    <circle cx="12" cy="10" r="2.5" />
                                </svg>
                            </span>
                            <span class="muted">No se agregaron direcciones.</span>
                        </div>
                    {:else}
                        <div class="address-list">
                            {#each addresses as address, index (index)}
                                <article class="card saved-address">
                                    <div>
                                        {#if address.label}<strong>{address.label}</strong>{/if}
                                        <p>{address.addressLine1}{address.addressLine2 ? `, ${address.addressLine2}` : ""}</p>
                                        <p>{address.postalCode} {address.city}, {address.country}</p>
                                    </div>
                                    <button class="text-button" type="button" disabled={saving} onclick={() => removeAddress(index)}>Eliminar</button>
                                </article>
                            {/each}
                        </div>
                    {/if}

                    {#if addingAddress}
                        <form class="card edit-form address-form" onsubmit={addAddress}>
                            <label>
                                <span>Etiqueta (opcional)</span>
                                <input name="label" placeholder="Casa, trabajo…" bind:value={addressDraft.label} />
                            </label>
                            <label>
                                <span>Dirección</span>
                                <input name="addressLine1" autocomplete="address-line1" required bind:value={addressDraft.addressLine1} />
                            </label>
                            <label>
                                <span>Piso, puerta, etc. (opcional)</span>
                                <input name="addressLine2" autocomplete="address-line2" bind:value={addressDraft.addressLine2} />
                            </label>
                            <div class="form-grid">
                                <label>
                                    <span>Ciudad</span>
                                    <input name="city" autocomplete="address-level2" required bind:value={addressDraft.city} />
                                </label>
                                <label>
                                    <span>Código postal</span>
                                    <input name="postalCode" autocomplete="postal-code" required bind:value={addressDraft.postalCode} />
                                </label>
                            </div>
                            <label>
                                <span>País</span>
                                <input name="country" autocomplete="country-name" required bind:value={addressDraft.country} />
                            </label>
                            <div class="form-actions">
                                <button class="outline-button" type="button" onclick={() => (addingAddress = false)}>Cancelar</button>
                                <button class="dark-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Guardar dirección"}</button>
                            </div>
                        </form>
                    {/if}
                </section>

                <section class="profile-section marketing-section" aria-labelledby="marketing-title">
                    <h2 id="marketing-title">Preferencias de marketing</h2>
                    <label class="card marketing-toggle">
                        <span class="marketing-label">
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                                <rect x="3" y="5" width="18" height="14" rx="2" />
                                <path d="m4 7 8 6 8-6" />
                            </svg>
                            Correo electrónico
                        </span>
                        <input
                            type="checkbox"
                            role="switch"
                            aria-label="Recibir comunicaciones de marketing por correo electrónico"
                            checked={profile.marketingOptIn}
                            disabled={saving}
                            onchange={updateMarketing}
                        />
                    </label>
                </section>

                <div class="logout-row">
                    <button class="outline-button logout-button" type="button" onclick={() => logout()}>
                        Cerrar sesión
                    </button>
                    <button class="text-button" type="button" onclick={() => logout(true)}>
                        Cerrar sesión en todos los dispositivos
                    </button>
                </div>
            </section>
        {/if}
    </div>
</main>

<style>
    .account-page {
        min-height: 68vh;
        padding: 2.5rem 1.5rem 6rem;
        background: #f7f7f7;
        color: #171717;
    }

    .account-layout {
        display: grid;
        grid-template-columns: minmax(150px, 0.55fr) minmax(0, 2fr);
        gap: clamp(2rem, 7vw, 6rem);
        width: min(100%, 1120px);
        margin: 0 auto;
    }

    .account-nav {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.35rem;
        padding-top: 0.1rem;
    }

    .account-nav a {
        padding: 0.2rem 0;
        color: #737373;
        font-family: inherit;
        font-size: 1.2rem;
        text-align: left;
        text-decoration: none;
    }

    .account-nav a.active {
        color: #171717;
        font-weight: 600;
    }

    .account-content {
        width: 100%;
        max-width: 660px;
    }

    .profile-section + .profile-section {
        margin-top: 2rem;
    }

    .section-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        margin-bottom: 1rem;
    }

    h1,
    h2 {
        margin: 0;
        font-size: 1rem;
        font-weight: 600;
    }

    .card {
        border: 1px solid #e5e5e5;
        border-radius: 17px;
        background: #fff;
        box-shadow: 0 5px 14px rgb(0 0 0 / 5%);
    }

    .contact-card {
        display: grid;
        gap: 0.9rem;
        padding: 1rem;
    }

    .contact-row {
        display: grid;
        grid-template-columns: minmax(130px, 0.8fr) minmax(0, 1.2fr);
        align-items: center;
        gap: 1rem;
        min-height: 34px;
    }

    .contact-row__value {
        display: flex;
        min-width: 0;
        align-items: center;
        justify-content: flex-end;
        gap: 0.8rem;
        flex-wrap: wrap;
    }

    .muted {
        color: #777;
        font-size: 0.9rem;
    }

    .contact-value {
        overflow-wrap: anywhere;
        font-size: 0.9rem;
        text-align: right;
    }

    .email-change-trigger {
        flex: 0 0 auto;
        padding: 0.25rem 0;
    }

    .pending-email {
        margin: 0;
        color: #686868;
        font-size: 0.88rem;
        line-height: 1.5;
    }

    .contact-edit-form,
    .email-change-form {
        display: grid;
        gap: 1rem;
    }

    .contact-edit-form {
        padding-bottom: 0.9rem;
        border-bottom: 1px solid #ededed;
    }

    .contact-edit-form label,
    .email-change-form label {
        display: grid;
        gap: 0.4rem;
        color: #454545;
        font-size: 0.85rem;
    }

    .contact-edit-form input,
    .email-change-form input {
        width: 100%;
        min-height: 42px;
        padding: 0.6rem 0.7rem;
        border: 1px solid #d8d8d8;
        border-radius: 9px;
        background: #fff;
        color: #171717;
        font: inherit;
    }

    .contact-edit-form input:focus-visible,
    .email-change-form input:focus-visible {
        outline: 2px solid #333;
        outline-offset: 1px;
    }

    .email-change-form {
        padding-top: 0.9rem;
        border-top: 1px solid #ededed;
    }

    .form-note {
        margin: 0;
        color: #686868;
        font-size: 0.88rem;
        line-height: 1.5;
    }

    .outline-button,
    .dark-button {
        min-height: 40px;
        padding: 0.55rem 0.85rem;
        border: 1px solid #d6d6d6;
        border-radius: 12px;
        background: transparent;
        color: #171717;
        cursor: pointer;
        font: inherit;
        font-size: 0.86rem;
        white-space: nowrap;
    }

    .dark-button {
        border-color: #171717;
        background: #171717;
        color: #fff;
    }

    .outline-button:disabled,
    .dark-button:disabled,
    .text-button:disabled {
        cursor: wait;
        opacity: 0.6;
    }

    .empty-addresses {
        display: flex;
        align-items: center;
        gap: 1.25rem;
        min-height: 74px;
        padding: 1rem;
    }

    .address-icon,
    .empty-orders__icon {
        display: grid;
        flex: 0 0 42px;
        width: 42px;
        height: 42px;
        place-items: center;
        border-radius: 13px;
        background: #f5f5f5;
        color: #222;
    }

    .address-icon svg {
        width: 18px;
        height: 18px;
    }

    .address-list {
        display: grid;
        gap: 0.75rem;
    }

    .saved-address {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 1rem;
        font-size: 0.9rem;
    }

    .saved-address p {
        margin: 0.2rem 0 0;
        color: #686868;
    }

    .text-button {
        padding: 0.3rem;
        border: 0;
        background: transparent;
        color: #5e5e5e;
        cursor: pointer;
        font: inherit;
        font-size: 0.82rem;
        text-decoration: underline;
    }

    .edit-form {
        display: grid;
        gap: 1rem;
        padding: 1rem;
    }

    .edit-form label {
        display: grid;
        gap: 0.4rem;
        color: #454545;
        font-size: 0.85rem;
    }

    .edit-form input {
        width: 100%;
        min-height: 42px;
        padding: 0.6rem 0.7rem;
        border: 1px solid #d8d8d8;
        border-radius: 9px;
        background: #fff;
        color: #171717;
        font: inherit;
    }

    .edit-form input:focus-visible {
        outline: 2px solid #333;
        outline-offset: 1px;
    }

    .form-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.8rem;
    }

    .form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 0.6rem;
    }

    .marketing-section h2 {
        margin-bottom: 1rem;
    }

    .marketing-toggle {
        display: flex;
        min-height: 58px;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.8rem 1rem;
        font-size: 0.9rem;
    }

    .marketing-label {
        display: flex;
        align-items: center;
        gap: 0.7rem;
    }

    .marketing-label svg {
        width: 18px;
        height: 18px;
        color: #555;
    }

    .marketing-toggle input {
        appearance: none;
        width: 40px;
        height: 23px;
        flex: 0 0 40px;
        margin: 0;
        border: 1px solid #d4d4d4;
        border-radius: 999px;
        background: #eee;
        cursor: pointer;
        transition: background 150ms ease;
    }

    .marketing-toggle input::before {
        display: block;
        width: 17px;
        height: 17px;
        margin: 2px;
        border-radius: 50%;
        background: #777;
        content: "";
        transition: transform 150ms ease, background 150ms ease;
    }

    .marketing-toggle input:checked {
        border-color: #222;
        background: #222;
    }

    .marketing-toggle input:checked::before {
        transform: translateX(17px);
        background: #fff;
    }

    .marketing-toggle input:focus-visible {
        outline: 2px solid #333;
        outline-offset: 2px;
    }

    .logout-row {
        display: flex;
        align-items: center;
        gap: 1rem;
        margin-top: 2rem;
        font-size: 0.88rem;
    }

    .logout-button {
        min-height: 46px;
        padding-inline: 1rem;
    }

    .feedback {
        position: fixed;
        right: 1rem;
        bottom: 1rem;
        z-index: 100;
        max-width: min(25rem, calc(100vw - 2rem));
        margin: 0;
        padding: 0.75rem 1rem;
        border: 1px solid #e5e5e5;
        border-radius: 12px;
        background: #fff;
        box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
        font-size: 0.9rem;
        line-height: 1.45;
    }

    .feedback--success {
        color: #216e39;
    }

    .feedback--error {
        color: #b42318;
    }

    .orders-panel h1 {
        margin: 0 0 1.25rem;
    }

    .empty-orders {
        display: grid;
        justify-items: center;
        padding: 3rem 1.5rem;
        border: 1px solid #e5e5e5;
        border-radius: 17px;
        background: #fff;
        text-align: center;
    }

    .empty-orders__icon {
        width: 52px;
        height: 52px;
        margin-bottom: 1rem;
    }

    .empty-orders__icon svg {
        width: 23px;
        height: 23px;
    }

    .empty-orders h2 {
        font-size: 1.1rem;
    }

    .empty-orders p {
        max-width: 360px;
        margin: 0.5rem 0 1rem;
        color: #737373;
        line-height: 1.5;
    }

    .empty-orders a {
        color: #171717;
        font-size: 0.9rem;
        font-weight: 600;
    }

    @media (max-width: 700px) {
        .account-page {
            padding: 1.5rem 1rem 4rem;
        }

        .account-layout {
            grid-template-columns: 1fr;
            gap: 1.5rem;
        }

        .account-nav {
            flex-direction: row;
            gap: 1.5rem;
            border-bottom: 1px solid #e3e3e3;
        }

        .account-nav a {
            padding: 0.25rem 0 0.8rem;
        }

        .profile-section + .profile-section {
            margin-top: 1.6rem;
        }
    }

    @media (max-width: 440px) {
        .contact-row {
            grid-template-columns: 1fr;
            gap: 0.25rem;
        }

        .contact-row__value {
            justify-content: space-between;
        }

        .contact-value {
            text-align: left;
        }

        .form-grid {
            grid-template-columns: 1fr;
        }

        .logout-row {
            align-items: flex-start;
            flex-direction: column;
            gap: 0.6rem;
        }
    }
</style>
