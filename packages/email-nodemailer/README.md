# `@flexicms/email-nodemailer`

Nodemailer email adapter for FlexiCMS.

```sh
pnpm add @flexicms/email-nodemailer
```

```ts
import { nodemailerAdapter } from '@flexicms/email-nodemailer';

export default defineConfig({
  email: nodemailerAdapter({ /* SMTP transport options */ }),
});
```

Documentation: https://flexicms.dev
