# Password hashing

FlexiCMS stores passwords in the single `password` field of an auth-enabled collection as a **self-describing hash** (algorithm, parameters, salt and digest in one string). The default is **bcrypt**; Argon2id and scrypt are available as opt-in policies.

## Defaults

| Algorithm | Default parameters | Stored format |
| --- | --- | --- |
| `bcrypt` (default) | `cost: 12` | `$2b$12$<salt+hash>` |
| `argon2id` | `memoryCost: 19456` (19 MiB), `timeCost: 2`, `parallelism: 1` | `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` |
| `scrypt` | `cost: 32768` (2^15), `blockSize: 8`, `parallelism: 1` | `scrypt$32768$8$1$<salt>$<hash>` |

The salt is generated per password and embedded in the hash. No separate `hash`/`salt` columns are used.

## Configuration

Set a global policy in `flexicms.config.ts`; any collection with `auth` can override it partially:

```ts
import { defineConfig } from "@flexicms/core/flexi";

export default defineConfig({
  // ...
  passwordHashing: {
    algorithm: "argon2id",
    argon2id: { memoryCost: 19456, timeCost: 2, parallelism: 1 },
  },
  collections: [
    {
      slug: "users",
      auth: {
        // Optional override: switches to scrypt for this collection.
        passwordHashing: {
          algorithm: "scrypt",
          scrypt: { cost: 32768, blockSize: 8, parallelism: 1 },
        },
      },
      fields: [],
    },
  ],
});
```

Omit `passwordHashing` entirely to keep bcrypt with cost 12.

Merge rules:

- `algorithm` falls back to the global value, then to `'bcrypt'`.
- Options of each algorithm are merged individually: a collection can override only `argon2id.timeCost` and inherit the rest of the global Argon2id parameters.
- An override can change `algorithm` without repeating the global options.

### Parameters and validation

- `bcrypt.cost`: integer `4–31`.
- `argon2id.memoryCost`: integer `1024–4194304` KiB (default 19456). `timeCost`: integer `1–1000`. `parallelism`: integer `1–64`.
- `scrypt.cost`: power of two `1024–1048576`. `blockSize`: integer `1–64`. `parallelism`: integer `1–64`. `maxmem`: bytes, must be at least `128 * cost * blockSize` (computed automatically if omitted).
- `passwordHashing.algorithm` must be `bcrypt`, `argon2id` or `scrypt`.

## Memory considerations for Argon2id and scrypt

Argon2id and scrypt are **memory-hard**: the configured memory (19 MiB for Argon2id defaults, ~32 MiB for scrypt defaults) is allocated **per concurrent hash** and released when hashing ends. Under concurrent logins or brute-force traffic, memory usage scales with concurrency. If your hosting has tight RAM limits, keep bcrypt (or tune Argon2id `memoryCost` / scrypt `cost` conservatively) and add request throttling at the edge.

## Upgrades and rehashing

Verification detects the stored format (`$2b$`, `$argon2id$`, `scrypt$`) regardless of the active policy, so changing `passwordHashing` never locks users out. On every successful login, if the stored hash does not match the current algorithm/parameters (for example legacy bcrypt cost 10 after upgrading the default to 12, or bcrypt after switching to Argon2id), FlexiCMS rehashes the password transparently and stores the new hash. Failed logins never rehash. New registrations, password changes and password resets hash with the active policy.
