# @flexicms/astro

## 0.1.0-beta.7

### Patch Changes

- 3ab8810: Add configurable password hashing (`passwordHashing` global policy plus per-collection `auth.passwordHashing` override): bcrypt cost 12 by default, Argon2id and scrypt opt-in, transparent rehash on successful login, and validation of the hashing options. Add `admin.autoLogin` (middleware server-side sign-in, `prefillOnly` prefill on `/admin/login`, production warning, safe redirect handling) and `admin.autoRefresh` (silent background `refresh-token` refresh without page reload, `visibilitychange` pause/resume, bounded retry backoff and redirect to login only on 401/403), plus refresh-token session hardening (`extendSession` rejects missing/mismatched sessions). Adds the `auth.username` label to all translations.
- Updated dependencies [3ab8810]
- Updated dependencies [d61ebdf]
  - @flexicms/core@0.1.0-beta.7
  - @flexicms/translations@0.1.0-beta.7
  - @flexicms/ai@0.1.0-beta.7
  - @flexicms/db@0.1.0-beta.7
  - @flexicms/ai-ui@0.1.0-beta.7
  - @flexicms/json-tree-viewer@0.1.0-beta.7
  - @flexicms/live-preview@0.1.0-beta.7
  - @flexicms/richtext@0.1.0-beta.7

## 0.1.0-beta.6

### Patch Changes

- Updated dependencies [5703889]
  - @flexicms/core@0.1.0-beta.6
  - @flexicms/ai@0.1.0-beta.6
  - @flexicms/db@0.1.0-beta.6
  - @flexicms/ai-ui@0.1.0-beta.6
  - @flexicms/json-tree-viewer@0.1.0-beta.6
  - @flexicms/live-preview@0.1.0-beta.6
  - @flexicms/richtext@0.1.0-beta.6
  - @flexicms/translations@0.1.0-beta.6

## 0.1.0-beta.5

### Patch Changes

- @flexicms/ai@0.1.0-beta.5
  - @flexicms/ai-ui@0.1.0-beta.5
  - @flexicms/core@0.1.0-beta.5
  - @flexicms/db@0.1.0-beta.5
  - @flexicms/json-tree-viewer@0.1.0-beta.5
  - @flexicms/live-preview@0.1.0-beta.5
  - @flexicms/richtext@0.1.0-beta.5
  - @flexicms/translations@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- @flexicms/ai@0.1.0-beta.4
  - @flexicms/ai-ui@0.1.0-beta.4
  - @flexicms/core@0.1.0-beta.4
  - @flexicms/db@0.1.0-beta.4
  - @flexicms/json-tree-viewer@0.1.0-beta.4
  - @flexicms/live-preview@0.1.0-beta.4
  - @flexicms/richtext@0.1.0-beta.4
  - @flexicms/translations@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- @flexicms/ai@0.1.0-beta.3
  - @flexicms/ai-ui@0.1.0-beta.3
  - @flexicms/core@0.1.0-beta.3
  - @flexicms/db@0.1.0-beta.3
  - @flexicms/json-tree-viewer@0.1.0-beta.3
  - @flexicms/live-preview@0.1.0-beta.3
  - @flexicms/richtext@0.1.0-beta.3
  - @flexicms/translations@0.1.0-beta.3

## 0.1.0-beta.2

### Patch Changes

- @flexicms/ai@0.1.0-beta.2
  - @flexicms/ai-ui@0.1.0-beta.2
  - @flexicms/core@0.1.0-beta.2
  - @flexicms/db@0.1.0-beta.2
  - @flexicms/json-tree-viewer@0.1.0-beta.2
  - @flexicms/live-preview@0.1.0-beta.2
  - @flexicms/richtext@0.1.0-beta.2
  - @flexicms/translations@0.1.0-beta.2

## 0.1.0-beta.1

### Patch Changes

- @flexicms/ai@0.1.0-beta.1
  - @flexicms/ai-ui@0.1.0-beta.1
  - @flexicms/core@0.1.0-beta.1
  - @flexicms/db@0.1.0-beta.1
  - @flexicms/json-tree-viewer@0.1.0-beta.1
  - @flexicms/live-preview@0.1.0-beta.1
  - @flexicms/richtext@0.1.0-beta.1
  - @flexicms/translations@0.1.0-beta.1
