---
'@flexicms/core': patch
---

Add refresh tokens (`auth.refreshTokens`): opaque `v1:` AES-256-GCM refresh tokens tied to sessions with rotation, a 30-second grace window for concurrent refreshes, reuse detection with session revocation, `{ refreshToken }` support on `POST /api/{collection}/refresh-token` even with an expired access token, `refreshToken` on login/refresh responses (respecting `removeTokenFromResponses`), `refreshCount`/`refreshedAt` session columns added idempotently via `ensureColumns`, Local API `login` `refreshToken` plus `redeemRefreshToken`, and public `createAuthToken`/`redeemRefreshToken` helpers for plugins. Requires `useSessions`; behavior is unchanged when the option is disabled.
