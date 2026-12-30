# @flexicms/core

## 0.1.0-beta.7

### Patch Changes

- 3ab8810: Add configurable password hashing (`passwordHashing` global policy plus per-collection `auth.passwordHashing` override): bcrypt cost 12 by default, Argon2id and scrypt opt-in, transparent rehash on successful login, and validation of the hashing options. Add `admin.autoLogin` (middleware server-side sign-in, `prefillOnly` prefill on `/admin/login`, production warning, safe redirect handling) and `admin.autoRefresh` (silent background `refresh-token` refresh without page reload, `visibilitychange` pause/resume, bounded retry backoff and redirect to login only on 401/403), plus refresh-token session hardening (`extendSession` rejects missing/mismatched sessions). Adds the `auth.username` label to all translations.
- d61ebdf: Add refresh tokens (`auth.refreshTokens`): opaque `v1:` AES-256-GCM refresh tokens tied to sessions with rotation, a 30-second grace window for concurrent refreshes, reuse detection with session revocation, `{ refreshToken }` support on `POST /api/{collection}/refresh-token` even with an expired access token, `refreshToken` on login/refresh responses (respecting `removeTokenFromResponses`), `refreshCount`/`refreshedAt` session columns added idempotently via `ensureColumns`, Local API `login` `refreshToken` plus `redeemRefreshToken`, and public `createAuthToken`/`redeemRefreshToken` helpers for plugins. Requires `useSessions`; behavior is unchanged when the option is disabled.
- @flexicms/db@0.1.0-beta.7
  - @flexicms/richtext@0.1.0-beta.7

## 0.1.0-beta.6

### Patch Changes

- 5703889: Type `relationTo` on `relationship` and `upload` fields with `CollectionSlug | CollectionSlug[]` (falling back to `string` when generated types are not available). `CollectionSlug`, `GeneratedCollections`, `GeneratedGlobals` and `GlobalSlug` move to `flexi/types.ts` and are re-exported from `local-api/types.ts`; `CollectionField` remains as a compatibility alias for generic code.
- @flexicms/db@0.1.0-beta.6
  - @flexicms/richtext@0.1.0-beta.6

## 0.1.0-beta.5

### Patch Changes

- @flexicms/db@0.1.0-beta.5
  - @flexicms/richtext@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- @flexicms/db@0.1.0-beta.4
  - @flexicms/richtext@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- @flexicms/db@0.1.0-beta.3
  - @flexicms/richtext@0.1.0-beta.3

## 0.1.0-beta.2

### Patch Changes

- @flexicms/db@0.1.0-beta.2
  - @flexicms/richtext@0.1.0-beta.2

## 0.1.0-beta.1

### Patch Changes

- @flexicms/db@0.1.0-beta.1
  - @flexicms/richtext@0.1.0-beta.1
