# `@flexicms/email-resend`

Resend email adapter for FlexiCMS.

```sh
pnpm add @flexicms/email-resend
```

```ts
import { resendAdapter } from '@flexicms/email-resend';

export default defineConfig({
  email: resendAdapter({ apiKey: process.env.RESEND_API_KEY! }),
});
```

Documentation: https://flexicms.dev
