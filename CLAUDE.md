## FlexiCMS

FlexiCMS es un nuevo Headless CMS construido sobre Astro. Está inspirado en Payload CMS, cuya documentación se provee como referencia en `docs/`.

### Relación con Payload CMS

La documentación de Payload CMS en `docs/` sirve como **inspiración de funcionalidades**, no como implementación literal. Se debe ser lo más fiel posible a la sintaxis y configuración de Payload, pero existen diferencias clave:

- FlexiCMS usa `defineConfig` en `flexicms.config.ts`, mientras Payload usa `buildConfig`
- Las funcionalidades documentadas en `docs/` (campos, hooks, queries, etc.) deben guiarse por los mismos conceptos que Payload, pero la implementación debe adaptarse a FlexiCMS
- Si encuentras referencias directas a Payload en `docs/`, no tomarlas al pie de la letra — úsalas como guía conceptual
- La Local API ya está implementada (`getFlexicms()`, `req.flexicms` y operaciones CRUD); no asumir su ausencia. Consultar `specs/local-api/spec.md` para el contrato y sus pendientes. En particular, `file`/`filePath` para uploads sigue pendiente y se especifica en `specs/upload/spec.md`.

**Nomenclatura**: la instancia/contexto global de FlexiCMS se llama **`flexicms`**, nunca `payload` (aunque Payload la use así). En código y docs: `req.flexicms` (desde hooks/access), `getFlexicms()` (importable en cualquier lugar), `flexicms.find/sendEmail/…`. Los nombres de opciones (p.ej. `overrideAccess`) sí pueden seguir el parity con Payload. `docs/` usa terminología Payload como referencia; no propagarla como nomenclatura de FlexiCMS.

**Regla general**: Usa la doc de Payload como inspiración para funcionalidades, pero verifica siempre que el código implementado sea consistente con la arquitectura de FlexiCMS (Astro, TypeScript, etc.).

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Package Manager

Always use `pnpm` to install dependencies:

```
pnpm add <package>
pnpm add -D <package>
```

Never use `npm` or `yarn`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)
