# Auto-login and auto-refresh

Both options live under `admin` in `flexicms.config.ts`, because they shape the admin session, but their contract belongs to authentication (`specs/authentication/` §9).

```ts
import { defineConfig } from "@flexicms/core/flexi";

export default defineConfig({
  // ...
  admin: {
    autoRefresh: true,
    autoLogin:
      process.env.NODE_ENV === "development"
        ? {
            email: "dev@example.com",
            password: "dev-password",
            prefillOnly: true,
          }
        : false,
  },
});
```

## Auto-login

> **Warning:** keep `autoLogin` behind an environment check such as `process.env.NODE_ENV === "development"` so it is disabled in production. FlexiCMS emits a one-time warning if `autoLogin` is enabled while `NODE_ENV === "production"`.

`admin.autoLogin` accepts `false` (default) or an object:

| Option | Description |
| --- | --- |
| `email` | Email of the user to sign in as. Required unless `username` is provided. |
| `username` | Username of the user to sign in as (for collections with `loginWithUsername`). Required unless `email` is provided. |
| `password` | Password of the user. Required when `prefillOnly` is not `true`. |
| `prefillOnly` | When `true`, the credentials are only prefilled in `/admin/login`; the user still has to click **Login**. |

### Full mode (`prefillOnly` disabled)

When no admin session exists, the admin middleware signs in on the server with the configured credentials, sets the `flexicms-token` HttpOnly cookie (with the collection's `auth.cookies` attributes) and redirects to the requested page (or to the sanitized `?redirect=` target when requesting `/admin/login`). The password is never sent to the browser.

The automatic sign-in is skipped for `/admin/logout`, `/admin/forgot-password`, `/admin/reset/*`, `/admin/verify/*`, `/admin/create-first-user` and `/admin/unauthorized`. If the credentials are invalid, the request falls through to the normal login page without looping.

### Prefill-only mode (`prefillOnly: true`)

`/admin/login` passes `email`/`username` and `password` to the login form as initial values. Nothing is submitted automatically: the user reviews the form and clicks **Login**. `password` is optional in this mode.

Validation in `defineConfig` rejects objects without `email` or `username`, non-boolean `prefillOnly`, and a missing/empty `password` when `prefillOnly` is not `true`.

## Auto-refresh

With `admin.autoRefresh: true` (default `false`), authenticated admin pages mount a small client component that keeps the session alive while the browser tab stays open:

1. It computes the next refresh from the token's `exp` claim (exposed by the middleware as `locals.exp`), refreshing `min(60 s, 10% of tokenExpiration)` before expiration (minimum 1 s).
2. It sends a silent same-origin `POST /api/{adminCollection}/refresh-token` with `fetch`. The `Set-Cookie` response updates the `flexicms-token` cookie.
3. **The page is not reloaded and navigation does not change**: unsaved forms and editor state remain intact. If `auth.removeTokenFromResponses` hides `exp` in the response, the next expiration is derived from `tokenExpiration`.
4. When the tab is hidden the timer pauses; when it becomes visible again the component refreshes immediately if the margin has passed, or redirects to login if the token already expired.
5. Network errors and non-auth HTTP failures retry with bounded exponential backoff (5 s up to 300 s).
6. A `401` or `403` means the session is no longer valid (for example logged out elsewhere, user deleted or session revoked): only then the browser navigates to `/admin/login?redirect=<current path>`.

Server-side hardening: with `useSessions` enabled, `refresh-token` checks that the session still exists and belongs to the token user before extending it. If it was revoked or missing, the endpoint responds `401` without issuing a token or cookie.

Auto-refresh only runs on authenticated Admin layouts; login, reset and forgot-password pages are not affected.
