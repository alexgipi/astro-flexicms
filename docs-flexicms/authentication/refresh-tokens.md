# Refresh tokens

Refresh tokens keep headless clients signed in after their access token (JWT) expires. They are meant for clients that are not always running or cannot refresh before the token expires — mobile apps, CLIs, MCP clients and scripts. The Admin Panel does not need them (see [Why the Admin does not use them](#why-the-admin-does-not-use-them)).

FlexiCMS follows the Payload 4 model: one short-lived **access token** (JWT, `tokenExpiration`) plus one opaque, encrypted **refresh token** tied to a session. The refresh token is rotated on every exchange.

## Configuration

`auth.refreshTokens` is opt-in per auth collection (default `false`):

```ts
import { defineConfig } from "@flexicms/core/flexi";

export default defineConfig({
  // ...
  collections: [
    {
      slug: "users",
      auth: {
        tokenExpiration: 60 * 60, // access token lifetime (seconds)
        refreshTokens: {
          // Lifetime of a session without refreshes — i.e. how long its refresh
          // token can be used. Defaults to 30 days (2592000 seconds).
          expiration: 60 * 60 * 24 * 30,
        },
      },
      fields: [],
    },
  ],
});
```

- `refreshTokens: true` is equivalent to `{ expiration: 2592000 }` (30 days).
- `refreshTokens: { expiration }` accepts a positive integer in seconds.
- `refreshTokens` requires sessions (`useSessions` must not be `false`); otherwise config validation fails with `auth.refreshTokens requires useSessions`.
- The session lasts `refreshTokens.expiration` from the last refresh (sliding window). The JWT and the `flexicms-token` cookie still expire after `tokenExpiration`.
- Rotating `config.secret` invalidates every existing refresh token (sessions themselves are not deleted).

## Flow

1. **Login** with email/password (or username) returns the usual `token`, `exp` and `user`, plus `refreshToken` when `refreshTokens` is enabled:

```http
POST /api/users/login
Content-Type: application/json

{ "email": "user@example.com", "password": "secret" }
```

```json
{
  "message": "Auth Passed",
  "user": { "id": "...", "email": "user@example.com" },
  "token": "<jwt>",
  "exp": 1767225600,
  "refreshToken": "v1:..."
}
```

2. **Use the access token** as usual (`Authorization: JWT <token>` or the `flexicms-token` cookie).
3. **Refresh** by sending the refresh token in the body of `POST /api/{collection}/refresh-token`. This works even when the access token has expired or is missing — the refresh token itself authenticates the request:

```http
POST /api/users/refresh-token
Content-Type: application/json

{ "refreshToken": "v1:..." }
```

```json
{
  "message": "Token refresh successful",
  "refreshedToken": "<new jwt>",
  "exp": 1767229200,
  "refreshToken": "v1:<next>",
  "user": { "id": "...", "email": "user@example.com", "collection": "users" }
}
```

4. **Store the new `refreshToken`** and discard the old one. Refresh tokens are single-use and rotate on every successful refresh.

If the body does not contain a `refreshToken` string, the endpoint keeps its classic behavior: it requires a non-expired access token/cookie and returns `{ message, refreshedToken, exp, user }` with no `refreshToken`.

## Rotation, grace window and reuse detection

Each session stores a `refreshCount`. A token carries the count it was issued with:

- **Current token** (`refreshCount === session.refreshCount`): the session advances to `refreshCount + 1`, `refreshedAt` is updated and the session expiration is extended to `now + refreshTokens.expiration`. A new refresh token is returned.
- **Previous token within 30 seconds** (`refreshCount === session.refreshCount - 1` and less than 30 s since the last rotation): accepted as a concurrent/duplicate refresh. It returns a new access token and a refresh token with the current count, without advancing the counter or extending the session. This 30-second grace window is fixed and is not configurable.
- **Anything else** (older generation, or the previous token after the 30-second window): treated as token reuse. The session is **revoked** and the request returns `403 { "errors": [{ "message": "Token refresh failed" }] }`. Every refresh token for that session stops working and its access tokens stop authenticating.

Because rotation is mandatory, clients that may refresh concurrently should use single-flight logic (share the in-flight refresh promise and use the returned token for everyone) — the grace window covers accidental duplicates, not indefinite reuse.

On invalid tokens, expired sessions, trashed or unverified users, and reuse, the response is always a generic `403 Token refresh failed`; the server does not reveal why.

## Revocation

Refresh tokens die with their session:

- `POST /api/{collection}/logout` (and `?allSessions=true`) deletes the session(s).
- `reset-password` revokes all sessions for the user.
- Deleting or trashing the user invalidates the exchange.
- Expired sessions are removed and cannot be revived by a refresh token.

The refresh token is not persisted in the database; its validity depends on the session row and its `refreshCount`.

## Storage and transport

- Treat the refresh token as a password: store it in the OS keychain / secure storage in mobile and desktop apps, never in browser `localStorage` or `sessionStorage`. For browser apps prefer the HttpOnly `flexicms-token` cookie flow.
- The refresh token is opaque (`v1:` prefixed, AES-256-GCM encrypted with a key derived from `config.secret`). Do not try to parse it.
- It is only accepted in the JSON body of `refresh-token` (or through the Local API/helpers below). It is not a bearer credential: `Authorization: JWT <refreshToken>` and the `flexicms-token` cookie reject it. It is never returned by `/me` or CRUD and never set in a cookie.
- Do not send refresh tokens to logs or analytics.

## `removeTokenFromResponses`

`auth.removeTokenFromResponses: true` also removes `refreshToken` from HTTP login and refresh responses (the `flexicms-token` cookie is still set). A headless HTTP client that needs refresh tokens must therefore keep `removeTokenFromResponses` disabled. The Local API always exposes tokens (`flexicms.login` returns `refreshToken` and `flexicms.redeemRefreshToken` returns the next one), consistent with its server-side convention.

## Local API and plugins

```ts
const login = await flexicms.login({ collection: "users", email, password });
const next = await flexicms.redeemRefreshToken({
  collection: "users",
  refreshToken: login.refreshToken!,
});
```

- `flexicms.login(...)` includes `refreshToken` when `auth.refreshTokens` is enabled.
- `flexicms.redeemRefreshToken({ collection, refreshToken })` validates and rotates the token with the same rules as HTTP (including reuse revocation) and returns `{ collection, user, token, exp, refreshToken }` or `null`. It does not touch cookies or run collection `refresh` hooks; HTTP hooks live in the REST layer.
- `@flexicms/core` exports `createAuthToken` and `redeemRefreshToken` for plugins (for example MCP): a plugin can issue and exchange refresh tokens even when `auth.refreshTokens` is `false` on the collection, as long as sessions are enabled (`useSessions` is not `false`). Without sessions no refresh tokens are issued and redemption returns `null`.

## Why the Admin does not use them

The Admin Panel (`admin.autoRefresh`) always runs in a browser: it keeps the `flexicms-token` cookie fresh with the classic `POST /refresh-token` flow while the token is valid and the tab is open. It never receives or stores a refresh token in JavaScript. Recovering the Admin after a tab has been suspended longer than `tokenExpiration` is a separate future improvement and out of scope for now.
