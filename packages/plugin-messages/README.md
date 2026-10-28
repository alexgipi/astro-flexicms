# @flexicms/plugin-messages

Plugin demostrador de FlexiCMS que añade una colección `messages` con dos relaciones a `users` y un campo de contenido multilínea.

```ts
import { defineConfig } from './src/lib/flexi';
import { messagesPlugin } from '@flexicms/plugin-messages';

export default defineConfig({
  collections: [usersCollection],
  plugins: [messagesPlugin()],
});
```

La aplicación debe configurar previamente una colección de participantes (por defecto slug `users`). El plugin no crea ni modifica esa colección. Si falta, la validación normal de FlexiCMS informa que las relaciones apuntan a una colección inexistente.

El plugin acepta opciones para renombrar la colección creada y para apuntar a otra colección de participantes:

```ts
messagesPlugin({
  slugMap: { messages: "mensajes" },
  usersSlug: "staff",
})
```

La colección añadida contiene:

- `sender`: `relationship` a `users`.
- `receiver`: `relationship` a `users`.
- `content`: `textarea`.

El plugin solo demuestra la composición de la configuración mediante `defineConfig`; no implementa envío o lectura de mensajes, endpoints, hooks, access, migraciones ni funcionalidad Admin personalizada. Falla si ya hay una colección con slug `messages`.

Pruebas offline: `pnpm test:plugin-messages`.
