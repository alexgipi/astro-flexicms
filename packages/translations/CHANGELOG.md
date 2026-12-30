# @flexicms/translations

## 0.1.0-beta.7

### Patch Changes

- 3ab8810: Add configurable password hashing (`passwordHashing` global policy plus per-collection `auth.passwordHashing` override): bcrypt cost 12 by default, Argon2id and scrypt opt-in, transparent rehash on successful login, and validation of the hashing options. Add `admin.autoLogin` (middleware server-side sign-in, `prefillOnly` prefill on `/admin/login`, production warning, safe redirect handling) and `admin.autoRefresh` (silent background `refresh-token` refresh without page reload, `visibilitychange` pause/resume, bounded retry backoff and redirect to login only on 401/403), plus refresh-token session hardening (`extendSession` rejects missing/mismatched sessions). Adds the `auth.username` label to all translations.

## 0.1.0-beta.6

No changes in this release.

## 0.1.0-beta.5

No changes in this release.

## 0.1.0-beta.4

No changes in this release.

## 0.1.0-beta.3

No changes in this release.

## 0.1.0-beta.2

No changes in this release.

## 0.1.0-beta.1

No changes in this release.
