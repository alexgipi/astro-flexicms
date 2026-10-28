# Spike: Astro integration for FlexiCMS

## Specs

S1. Create packages/astro with an Astro integration that injects one API route.
S2. The integration is registered in astro.config.mjs of the root project.
S3. `astro dev` serves the injected route returning JSON.
S4. `astro build` succeeds.

## Tasks

- T1: Scaffold packages/astro (package.json, tsconfig, src/index.ts)
- T2: Implement integration with injectRoute for /api/flexicms/health
- T3: Register integration in astro.config.mjs
- T4: Verify dev + build

## Log

L1: User request: explore Astro integration approach to make FlexiCMS transparent like Payload.
