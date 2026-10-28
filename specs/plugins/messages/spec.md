# Spec Plugin Messages — FlexiCMS

- **Ámbito:** plugin demostrador que comprueba que el sistema de plugins añade una colección y sus campos a la configuración efectiva de FlexiCMS.
- **Última actualización:** 2026-10-01
- **Estado:** implementada y verificada; transformación en `packages/plugin-messages/src/plugin.ts`, pruebas en `packages/plugin-messages/src/plugin.test.ts` y evidencia de ejecución en `tasks.md` (Fases 1–2).
- **Depende de:** [`../spec.md`](../spec.md), [`../../fields/relationship/spec.md`](../../fields/relationship/spec.md) y [`../../fields/text/spec.md`](../../fields/text/spec.md).

## Contexto y objetivo

Este plugin es una prueba pequeña del contrato existente de plugins de configuración. Debe añadir `messages` y permitir verificar que la colección y sus campos aparecen en la configuración efectiva devuelta por `defineConfig`.

El objetivo se limita a probar el registro declarativo de una colección y campos. No amplía la infraestructura de plugins ni implementa comportamiento de mensajería.

## API propuesta

```ts
import { messagesPlugin } from '@flexicms/plugin-messages'

export default defineConfig({
  collections: [usersCollection],
  plugins: [messagesPlugin()],
})
```

La aplicación debe configurar una colección con slug `users`; el plugin no la crea ni la modifica.

## Requisitos

### MP1 — Plugin de configuración

- **MP1.1** El paquete `@flexicms/plugin-messages` exporta `messagesPlugin()`, que devuelve un `FlexiCmsPlugin` compatible con el contrato existente.
- **MP1.2** Al aplicarse, el plugin añade una colección con `slug` configurable mediante `slugMap.messages` (por defecto `'messages'`) y `label: 'Messages'`.
- **MP1.3** El plugin conserva las colecciones y propiedades preexistentes y no muta la configuración de entrada.
- **MP1.4** Si ya existe una colección con el slug efectivo, el plugin falla explícitamente; no reemplaza ni duplica esa colección.
- **MP1.5** El plugin acepta `usersSlug` (y alias `slugMap.users`) para definir la colección existente de participantes de `sender`/`receiver`; por defecto `'users'`.

### MP2 — Campos de Messages

La colección añadida contiene los campos siguientes:

```ts
fields: [
  { name: 'sender', type: 'relationship', relationTo: 'users' },
  { name: 'receiver', type: 'relationship', relationTo: 'users' },
  { name: 'content', type: 'textarea' },
]
```

- **MP2.1** `sender` y `receiver` son relaciones simples a la colección de participantes configurada (`usersSlug`/`slugMap.users`, por defecto `users`); no se configura `hasMany`.
- **MP2.2** `content` es un campo `textarea`.
- **MP2.3** La colección `users` debe existir en la configuración final. El plugin no la añade ni la modifica; la validación normal de FlexiCMS debe informar si falta el destino de una relación.

### MP3 — Alcance y verificación

- **MP3.1** Las pruebas verifican el resultado de componer `messagesPlugin()` mediante `defineConfig`: presencia de `messages` y configuración exacta de sus campos.
- **MP3.2** Las pruebas verifican la preservación de la configuración de entrada y el error explícito ante un slug `messages` preexistente.
- **MP3.3** La prueba verifica configuración efectiva; no afirma que el plugin cree tablas, ejecute migraciones o instale un registro runtime independiente.
- **MP3.4** El plugin no añade endpoints, hooks, reglas de acceso, lógica de envío/lectura de mensajes ni componentes personalizados del Admin.

## Definition of Done

- [x] `@flexicms/plugin-messages` exporta `messagesPlugin(options?)` usando el contrato de plugins existente.
- [x] La colección se compone con `sender`, `receiver` y `content`, permitiendo renombrar su slug mediante `slugMap.messages`.
- [x] Las pruebas verifican composición a través de `defineConfig`, preservación de la entrada, conflicto de slug efectivo y configuración de participantes.
- [x] La colección de participantes queda como prerrequisito externo y la validación normal detecta su ausencia.
- [x] Typecheck, `pnpm test:plugin-messages`, `pnpm test` y `pnpm build` pasan.

## Fuera de alcance

- Crear o modificar la colección `users`.
- Enviar, recibir, listar o autorizar mensajes; endpoints, hooks y reglas de acceso.
- Migraciones o configuración directa de adapters de base de datos.
- Funcionalidad Admin personalizada o cambios al sistema de plugins.
